package app.kiraya.rent;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Kiraya Android app: opens the Kiraya server that was built into the app.
 * The server address is never displayed: no address bar, our own error page instead of
 * WebView's (which would show the address), no link previews on long-press, no address in
 * dialogs, and files (bills, receipts, exports) are downloaded inside the app and handed to
 * other apps as local files.
 */
public class MainActivity extends Activity {
    private static final int PICK_PHOTO = 7;

    private WebView web;
    private String base = "";
    private String host = "";
    private ValueCallback<Uri[]> fileCallback;
    private File cameraFile;
    private boolean offline = false;
    private boolean clearHistoryOnLoad = false;

    // App lock (fingerprint / face / phone PIN)
    private static final long LOCK_AFTER_MS = 30_000;   // locks again when the app was away longer than this
    private View lockView;
    private boolean locked = false;
    private boolean asking = false;
    private boolean autoAsk = false;                    // show the prompt once by itself after locking
    private boolean leftForOtherApp = false;            // camera, file picker, share: don't lock on return
    private long stoppedAt = 0;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        base = Hidden.server();
        Uri b = Uri.parse(base);
        host = b.getHost() == null ? "" : b.getHost();
        if (host.isEmpty()) {
            TextView t = new TextView(this);
            t.setText("This copy of Kiraya was built without a server.\nPlease install the official app.");
            t.setGravity(Gravity.CENTER);
            t.setPadding(48, 48, 48, 48);
            setContentView(t);
            return;
        }

        WebView.setWebContentsDebuggingEnabled(false);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#f4f2ee"));
        int bar = getSharedPreferences("kiraya", MODE_PRIVATE).getInt("bar_color", 0);
        if (bar != 0) getWindow().setStatusBarColor(bar);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        lockView = buildLockView();
        root.addView(lockView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (AppLock.enabled(this)) lock(); else lockView.setVisibility(View.GONE);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportMultipleWindows(false);           // target=_blank opens here, so we can intercept it
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " KirayaApp/" + BuildConfig.VERSION_NAME);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "KirayaApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, disposition, mime, length) -> download(url));

        // Long-pressing a link or image would show its address: block that, keep text selection in inputs.
        web.setOnLongClickListener(v -> {
            int t = web.getHitTestResult().getType();
            return t == WebView.HitTestResult.SRC_ANCHOR_TYPE
                    || t == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
                    || t == WebView.HitTestResult.IMAGE_TYPE;
        });
        web.setLongClickable(true);

        String open = getIntent() != null ? getIntent().getStringExtra("open") : null;
        if (open != null && !open.isEmpty()) web.loadUrl(base + "/?open=" + Uri.encode(open));
        else if (saved == null || web.restoreState(saved) == null) web.loadUrl(base + "/");

        setupPush();
        Updater.autoCheck(this);
    }

    /** Push notifications: ask permission (Android 13+), get this phone's token. Quietly skipped if Firebase isn't set up. */
    private void setupPush() {
        PushService.createChannels(this);
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 11);
        }
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null) PushService.saveToken(this, task.getResult());
            });
        } catch (Exception ignored) { /* no google-services.json in this build */ }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String open = intent.getStringExtra("open");
        if (open != null && web != null) {
            String js = "window.kirayaOpen && window.kirayaOpen(" + org.json.JSONObject.quote(open) + ")";
            if (offline) web.loadUrl(base + "/?open=" + Uri.encode(open)); else web.evaluateJavascript(js, null);
        }
    }

    private boolean isOurs(Uri u) {
        return u != null && "https".equalsIgnoreCase(u.getScheme()) && host.equalsIgnoreCase(u.getHost());
    }

    private static boolean isFile(String path) {
        return path != null && (path.matches("/api/(bills|payments)/\\d+/pdf")
                || path.matches("/api/profile/(tenant|staff)/\\d+/pdf")
                || path.matches("/api/units/\\d+/brochure\\.pdf")
                || (path.startsWith("/uploads/") && path.toLowerCase().endsWith(".pdf"))
                || path.startsWith("/api/export/") || path.equals("/api/backup"));
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (isOurs(u)) {
                if (isFile(u.getPath())) { download(u.toString()); return true; }
                return false;
            }
            openOutside(u);
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (clearHistoryOnLoad && !offline) { view.clearHistory(); clearHistoryOnLoad = false; }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame()) showOffline();
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse resp) {
            // Proxy / tunnel error pages (502, 530 …) print the site address — replace them.
            if (req.isForMainFrame() && resp.getStatusCode() >= 500) showOffline();
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            showOffline();
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            // "Take photo" buttons (capture) open the camera straight away
            if (params.isCaptureEnabled()) {
                try {
                    cameraFile = new File(FilesProvider.dir(MainActivity.this), "camera-" + System.currentTimeMillis() + ".jpg");
                    Intent cam = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                    Uri out = FilesProvider.uriFor(cameraFile);
                    cam.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, out);
                    cam.setClipData(ClipData.newRawUri("photo", out));
                    cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(cam, PICK_PHOTO);
                    return true;
                } catch (Exception e) {
                    cameraFile = null; // no camera app: fall back to the normal picker below
                }
            }
            boolean pdf = false;
            for (String t : params.getAcceptTypes()) if (t != null && t.contains("pdf")) pdf = true;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            if (pdf) {
                pick.setType("*/*");
                pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "application/pdf" });
            } else pick.setType("image/*");
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            Intent chooser = Intent.createChooser(pick, pdf ? "Choose a photo or PDF" : "Choose a photo");
            // Offer the camera too (photo is written into the app's own private folder)
            try {
                cameraFile = new File(FilesProvider.dir(MainActivity.this), "camera-" + System.currentTimeMillis() + ".jpg");
                Intent cam = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                Uri out = FilesProvider.uriFor(cameraFile);
                cam.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, out);
                cam.setClipData(ClipData.newRawUri("photo", out));
                cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (cam.resolveActivity(getPackageManager()) != null) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { cam });
            } catch (Exception ignored) { cameraFile = null; }
            try {
                startActivityForResult(chooser, PICK_PHOTO);
            } catch (ActivityNotFoundException e) {
                fileCallback.onReceiveValue(null);
                fileCallback = null;
                toast("No app found to pick a photo");
            }
            return true;
        }

        // Default dialogs are titled with the page address — use plain ones.
        @Override
        public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setMessage(message)
                    .setPositiveButton("OK", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel()).show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setMessage(message)
                    .setPositiveButton("OK", (d, w) -> result.confirm())
                    .setNegativeButton("Cancel", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel()).show();
            return true;
        }
    }

    private View buildLockView() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(Color.parseColor("#0f5f4b"));
        l.setClickable(true);                       // nothing behind it can be touched
        TextView icon = new TextView(this);
        icon.setText("\uD83D\uDD12");
        icon.setTextSize(54);
        icon.setGravity(Gravity.CENTER);
        TextView t = new TextView(this);
        t.setText("Kiraya is locked");
        t.setTextColor(Color.WHITE);
        t.setTextSize(20);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 24, 0, 40);
        Button b = new Button(this);
        b.setText("Unlock");
        b.setOnClickListener(v -> askUnlock());
        l.addView(icon);
        l.addView(t);
        l.addView(b);
        return l;
    }

    private void lock() {
        locked = true;
        autoAsk = true;
        lockView.setVisibility(View.VISIBLE);
        web.setVisibility(View.INVISIBLE);
    }

    private void askUnlock() {
        if (asking || !locked) return;
        autoAsk = false;
        asking = true;
        AppLock.ask(this, "Unlock Kiraya", (ok, err) -> {
            asking = false;
            if (ok) {
                locked = false;
                lockView.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
            }
        });
    }

    @Override
    public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
        if (requestCode != AppLock.REQ) leftForOtherApp = true;
        super.startActivityForResult(intent, requestCode, options);
    }

    @Override
    public void startActivity(Intent intent, Bundle options) {
        leftForOtherApp = true;
        super.startActivity(intent, options);
    }

    @Override
    protected void onStop() {
        super.onStop();
        stoppedAt = SystemClock.elapsedRealtime();
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (web == null || lockView == null) return;
        long limit = leftForOtherApp ? 5 * 60_000 : LOCK_AFTER_MS;   // camera / WhatsApp trips get longer
        boolean away = stoppedAt > 0 && SystemClock.elapsedRealtime() - stoppedAt > limit;
        if (AppLock.enabled(this) && !locked && !asking && away) lock();
        leftForOtherApp = false;
    }

    /** Called from the web pages (offline page: retry; Kiraya pages: push token). */
    private class Bridge {
        /** The owner's brand colour (Settings → Branding) for the phone's status bar. */
        @JavascriptInterface
        public void setBarColor(String hex) {
            try {
                int c = Color.parseColor(hex);
                getSharedPreferences("kiraya", MODE_PRIVATE).edit().putInt("bar_color", c).apply();
                runOnUiThread(() -> getWindow().setStatusBarColor(c));
            } catch (Exception ignored) {
                // not a colour
            }
        }

        @JavascriptInterface
        public boolean lockAvailable() {
            return AppLock.available(MainActivity.this);
        }

        @JavascriptInterface
        public boolean lockEnabled() {
            return AppLock.enabled(MainActivity.this);
        }

        /** Turning the lock on or off needs the fingerprint first, so nobody else can change it. */
        @JavascriptInterface
        public void setLock(boolean on) {
            runOnUiThread(() -> {
                asking = true;
                AppLock.ask(MainActivity.this, on ? "Turn on app lock" : "Turn off app lock", (ok, err) -> {
                    asking = false;
                    if (ok) AppLock.setEnabled(MainActivity.this, on);
                    boolean now = AppLock.enabled(MainActivity.this);
                    String msg = ok ? (on ? "App lock is on" : "App lock is off") : "!" + (err == null ? "Not changed" : err);
                    web.evaluateJavascript("window.kirayaLockResult && window.kirayaLockResult(" + now + "," + org.json.JSONObject.quote(msg) + ")", null);
                });
            });
        }

        @JavascriptInterface
        public String appVersion() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public void checkUpdate() {
            runOnUiThread(() -> Updater.check(MainActivity.this, true));
        }

        @JavascriptInterface
        public String pushToken() {
            return PushService.token(MainActivity.this);
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> {
                offline = false;
                clearHistoryOnLoad = true;
                web.loadUrl(base + "/");
            });
        }
    }

    private void showOffline() {
        if (offline) return;
        offline = true;
        String html;
        try (InputStream in = getAssets().open("offline.html")) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            html = bo.toString("UTF-8");
        } catch (Exception e) {
            html = "<p>Can't reach Kiraya. <button onclick='KirayaApp.retry()'>Try again</button></p>";
        }
        web.stopLoading();
        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    /** WhatsApp, SMS, phone calls, UPI apps and any other outside link. */
    private void openOutside(Uri u) {
        String sc = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
        Intent i;
        switch (sc) {
            case "tel": i = new Intent(Intent.ACTION_DIAL, u); break;
            case "upi": i = Intent.createChooser(new Intent(Intent.ACTION_VIEW, u), "Pay with"); break;
            case "sms": case "smsto": case "mailto": case "https": case "http": case "whatsapp":
                i = new Intent(Intent.ACTION_VIEW, u); break;
            default: return; // ignore javascript:, file:, intent: etc.
        }
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            toast("upi".equals(sc) ? "No UPI app found" : "No app found to open this");
        }
    }

    /** Downloads a bill / receipt / export inside the app, then opens or shares it as a file. */
    private void download(String url) {
        toast("Opening…");
        final String ua = web.getSettings().getUserAgentString();
        final String cookie = CookieManager.getInstance().getCookie(url);
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(60000);
                if (cookie != null) c.setRequestProperty("Cookie", cookie);
                c.setRequestProperty("User-Agent", ua);
                int code = c.getResponseCode();
                if (code != 200) {
                    String msg = "Could not open the file";
                    InputStream es = c.getErrorStream();
                    if (es != null) {
                        String body = new String(readAll(es), StandardCharsets.UTF_8);
                        Matcher m = Pattern.compile("\"error\"\\s*:\\s*\"([^\"]+)\"").matcher(body);
                        if (m.find()) msg = m.group(1);
                    }
                    final String fm = msg;
                    runOnUiThread(() -> toast(fm));
                    return;
                }
                String name = fileName(c.getHeaderField("Content-Disposition"), Uri.parse(url).getPath());
                File out = new File(FilesProvider.dir(this), name);
                try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                }
                runOnUiThread(() -> hand(out));
            } catch (Exception e) {
                runOnUiThread(() -> toast("Could not open the file. Check your internet."));
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toByteArray();
    }

    private static String fileName(String disposition, String path) {
        String name = null;
        if (disposition != null) {
            Matcher m = Pattern.compile("filename=\"?([^\";]+)\"?").matcher(disposition);
            if (m.find()) name = m.group(1);
        }
        if (name == null) {
            if (path != null && path.endsWith("/pdf")) name = "Kiraya.pdf";
            else if (path != null && path.startsWith("/api/export/")) name = "kiraya-" + path.substring(12) + ".csv";
            else name = "kiraya-file";
        }
        return name.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    private void hand(File f) {
        Uri uri = FilesProvider.uriFor(f);
        String type = FilesProvider.typeFor(f.getName());
        Intent i;
        if ("application/pdf".equals(type)) {
            i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, type);
        } else {
            i = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri);
        }
        i.setClipData(ClipData.newRawUri(f.getName(), uri));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(i, "application/pdf".equals(type) ? "Open with" : "Save or share " + f.getName()));
        } catch (ActivityNotFoundException e) {
            // No PDF viewer: offer to share instead (WhatsApp, Drive …)
            Intent s = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri);
            s.setClipData(ClipData.newRawUri(f.getName(), uri));
            s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try { startActivity(Intent.createChooser(s, "Share " + f.getName())); }
            catch (ActivityNotFoundException e2) { toast("No app found to open this file"); }
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == AppLock.REQ) { AppLock.onResult(result); return; }
        if (request == PICK_PHOTO && fileCallback != null) {
            Uri[] r = null;
            if (result == RESULT_OK) {
                if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                    r = new Uri[data.getClipData().getItemCount()];
                    for (int i = 0; i < r.length; i++) r[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data != null && data.getData() != null) r = new Uri[] { data.getData() };
                else if (cameraFile != null && cameraFile.exists() && cameraFile.length() > 0) r = new Uri[] { FilesProvider.uriFor(cameraFile) };
            }
            cameraFile = null;
            fileCallback.onReceiveValue(r);
            fileCallback = null;
            return;
        }
        super.onActivityResult(request, result, data);
    }

    @Override
    public void onBackPressed() {
        if (web != null && !offline && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null && !offline) web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        if (locked && !asking && autoAsk) askUnlock();
    }

    private void toast(String m) {
        Toast.makeText(this, m, Toast.LENGTH_SHORT).show();
    }
}
