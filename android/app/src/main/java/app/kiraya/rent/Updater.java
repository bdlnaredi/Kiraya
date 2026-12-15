package app.kiraya.rent;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app updates. The app build publishes Kiraya.apk and version.json to the "Kiraya Android app" GitHub release.
 * Kiraya checks version.json (once a day, or when asked), downloads the new APK and opens Android's installer.
 * Updates install over the old app only when signed with the same key (the KEYSTORE secrets).
 */
final class Updater {
    private Updater() {}
    static final String BASE = "https://github.com/bdlnaredi/Kiraya/releases/latest/download/";
    private static boolean busy = false;

    /** Quiet daily check when the app opens. */
    static void autoCheck(Activity a) {
        SharedPreferences p = a.getSharedPreferences(PushService.PREFS, Activity.MODE_PRIVATE);
        long last = p.getLong("update_checked", 0);
        if (System.currentTimeMillis() - last < 12L * 3600 * 1000) return;
        p.edit().putLong("update_checked", System.currentTimeMillis()).apply();
        check(a, false);
    }

    /** manual = the person tapped "Check for updates": also say when there is nothing new. */
    static void check(Activity a, boolean manual) {
        if (busy) return;
        busy = true;
        new Thread(() -> {
            try {
                JSONObject v = new JSONObject(new String(get(BASE + "version.json"), "UTF-8"));
                int code = v.optInt("versionCode", 0);
                String name = v.optString("versionName", "");
                String notes = v.optString("notes", "");
                a.runOnUiThread(() -> {
                    busy = false;
                    if (a.isFinishing()) return;
                    if (code > BuildConfig.VERSION_CODE) {
                        new AlertDialog.Builder(a)
                                .setTitle("Update available")
                                .setMessage("Kiraya " + name + " is ready (you have " + BuildConfig.VERSION_NAME + ")." + (notes.isEmpty() ? "" : "\n\n" + notes))
                                .setPositiveButton("Update now", (d, w) -> download(a, name))
                                .setNegativeButton("Later", null)
                                .show();
                    } else if (manual) {
                        Toast.makeText(a, "Kiraya is up to date (" + BuildConfig.VERSION_NAME + ")", Toast.LENGTH_SHORT).show();
                    }
                });
            } catch (Exception e) {
                a.runOnUiThread(() -> {
                    busy = false;
                    if (manual) Toast.makeText(a, "Couldn't check for updates. Check your internet.", Toast.LENGTH_SHORT).show();
                });
            }
        }).start();
    }

    private static void download(Activity a, String name) {
        AlertDialog progress = new AlertDialog.Builder(a).setTitle("Downloading Kiraya " + name).setMessage("Starting…").setCancelable(false).show();
        new Thread(() -> {
            try {
                File out = new File(FilesProvider.dir(a), "Kiraya-update.apk");
                HttpURLConnection c = open(BASE + "Kiraya.apk");
                long total = c.getContentLengthLong();
                try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[65536];
                    long done = 0; int n; long lastUi = 0;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n); done += n;
                        if (System.currentTimeMillis() - lastUi > 300) {
                            lastUi = System.currentTimeMillis();
                            final String msg = total > 0 ? (done * 100 / total) + "% of " + (total / 1048576) + " MB" : (done / 1048576) + " MB";
                            a.runOnUiThread(() -> progress.setMessage(msg));
                        }
                    }
                } finally { c.disconnect(); }
                a.runOnUiThread(() -> { progress.dismiss(); install(a, out); });
            } catch (Exception e) {
                a.runOnUiThread(() -> { progress.dismiss(); Toast.makeText(a, "Download failed. Try again later.", Toast.LENGTH_LONG).show(); });
            }
        }).start();
    }

    static void install(Activity a, File apk) {
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(a, "Allow Kiraya to install updates, then tap Update again", Toast.LENGTH_LONG).show();
            a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
            return;
        }
        Uri uri = FilesProvider.uriFor(apk);
        Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try { a.startActivity(i); } catch (Exception e) { Toast.makeText(a, "Couldn't open the installer", Toast.LENGTH_LONG).show(); }
    }

    private static HttpURLConnection open(String url) throws Exception {
        // Follow GitHub's redirects to its download servers (all https)
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000); c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", "Kiraya-Android");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) { url = new URL(new URL(url), c.getHeaderField("Location")).toString(); c.disconnect(); continue; }
            if (code != 200) { c.disconnect(); throw new Exception("HTTP " + code); }
            return c;
        }
        throw new Exception("Too many redirects");
    }

    private static byte[] get(String url) throws Exception {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n;
            while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            return bo.toByteArray();
        } finally { c.disconnect(); }
    }
}
