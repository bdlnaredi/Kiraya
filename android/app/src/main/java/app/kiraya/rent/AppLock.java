package app.kiraya.rent;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;

/**
 * App lock: asks for fingerprint / face, or the phone's own PIN, pattern or password.
 * Uses Android's own prompt, so no fingerprint data ever reaches Kiraya.
 */
final class AppLock {
    static final int REQ = 41;
    interface Done { void result(boolean ok, String error); }
    private static Done pending;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("kiraya", Context.MODE_PRIVATE); }
    static boolean enabled(Context c) { return prefs(c).getBoolean("app_lock", false) && available(c); }
    static void setEnabled(Context c, boolean on) { prefs(c).edit().putBoolean("app_lock", on).apply(); }

    /** The phone must have a screen lock (PIN, pattern, password); fingerprints need one too. */
    static boolean available(Context c) {
        KeyguardManager km = (KeyguardManager) c.getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isDeviceSecure();
    }

    @SuppressWarnings("deprecation")
    static void ask(Activity a, String title, Done done) {
        if (Build.VERSION.SDK_INT >= 29) {
            BiometricPrompt.Builder b = new BiometricPrompt.Builder(a)
                    .setTitle(title)
                    .setSubtitle("Fingerprint, face or phone screen lock");
            if (Build.VERSION.SDK_INT >= 30) {
                b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK
                        | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            } else {
                b.setDeviceCredentialAllowed(true);
            }
            try {
                b.build().authenticate(new CancellationSignal(), a.getMainExecutor(),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                                done.result(true, null);
                            }

                            @Override
                            public void onAuthenticationError(int code, CharSequence msg) {
                                done.result(false, msg == null ? "Not unlocked" : msg.toString());
                            }
                        });
                return;
            } catch (RuntimeException e) {
                // fall through to the screen-lock screen
            }
        }
        // Android 7 - 9: the phone's own lock screen check (most phones offer fingerprint there too)
        KeyguardManager km = (KeyguardManager) a.getSystemService(Context.KEYGUARD_SERVICE);
        Intent i = km == null ? null : km.createConfirmDeviceCredentialIntent(title, "Fingerprint or phone screen lock");
        if (i == null) { done.result(true, null); return; }
        pending = done;
        a.startActivityForResult(i, REQ);
    }

    /** From MainActivity.onActivityResult. */
    static void onResult(int result) {
        Done d = pending;
        pending = null;
        if (d != null) d.result(result == Activity.RESULT_OK, result == Activity.RESULT_OK ? null : "Not unlocked");
    }
}
