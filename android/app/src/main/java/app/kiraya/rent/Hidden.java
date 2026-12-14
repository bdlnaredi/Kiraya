package app.kiraya.rent;

import java.nio.charset.StandardCharsets;

/** Unscrambles the server address that was baked in at build time. It is never shown on screen. */
final class Hidden {
    private Hidden() {}

    static String server() {
        String h = BuildConfig.S;
        if (h == null || h.isEmpty()) return "";
        byte[] key = "k1r4y4-r3nt-m4n4g3r".getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[h.length() / 2];
        for (int i = 0; i < out.length; i++) {
            int v = Integer.parseInt(h.substring(i * 2, i * 2 + 2), 16);
            out[i] = (byte) (v ^ key[(i * 7 + 3) % key.length]);
        }
        String s = new String(out, StandardCharsets.UTF_8).trim();
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        if (!s.startsWith("http")) s = "https://" + s;
        return s;
    }
}
