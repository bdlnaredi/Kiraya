package app.kiraya.rent;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/** Shows Kiraya push notifications. Messages carry only a title, text and which screen to open — never the server address. */
public class PushService extends FirebaseMessagingService {
    static final String PREFS = "kiraya";

    static void saveToken(Context c, String token) {
        c.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("push_token", token).apply();
    }

    static String token(Context c) {
        return c.getSharedPreferences(PREFS, MODE_PRIVATE).getString("push_token", "");
    }

    static void createChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel general = new NotificationChannel("general", "Updates", NotificationManager.IMPORTANCE_DEFAULT);
        general.setDescription("Bills, payments, notices, repairs, bookings");
        NotificationChannel gate = new NotificationChannel("gate", "Gate & visitors", NotificationManager.IMPORTANCE_HIGH);
        gate.setDescription("Someone is at the gate, guard updates, urgent repairs");
        gate.enableVibration(true);
        NotificationChannel sos = new NotificationChannel("sos", "SOS emergencies", NotificationManager.IMPORTANCE_HIGH);
        sos.setDescription("Emergency alarms from tenants and staff");
        sos.enableVibration(true);
        sos.setVibrationPattern(new long[] { 0, 600, 300, 600, 300, 600, 300, 600 });
        sos.enableLights(true);
        sos.setLightColor(Color.RED);
        sos.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        sos.setBypassDnd(true);
        nm.createNotificationChannel(general);
        nm.createNotificationChannel(gate);
        nm.createNotificationChannel(sos);
    }

    @Override
    public void onNewToken(String token) {
        saveToken(this, token);
    }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String title = d.containsKey("title") ? d.get("title") : (msg.getNotification() != null ? msg.getNotification().getTitle() : "Kiraya");
        String body = d.containsKey("body") ? d.get("body") : (msg.getNotification() != null ? msg.getNotification().getBody() : "");
        String channel = d.containsKey("channel") ? d.get("channel") : "general";
        if (!"gate".equals(channel) && !"sos".equals(channel)) channel = "general";
        String path = d.containsKey("path") ? d.get("path") : "";
        String tag = d.containsKey("tag") ? d.get("tag") : "";

        createChannels(this);
        Intent open = new Intent(this, MainActivity.class).putExtra("open", path == null ? "" : path)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int id = (int) (System.currentTimeMillis() & 0x7fffffff);
        PendingIntent pi = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, channel) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat)
                .setColor(Color.parseColor("sos".equals(channel) ? "#c62828" : "#0f5c4d"))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT < 26) b.setPriority("general".equals(channel) ? Notification.PRIORITY_DEFAULT : Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        if ("sos".equals(channel)) b.setCategory(Notification.CATEGORY_ALARM).setFullScreenIntent(pi, true);

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (tag != null && !tag.isEmpty()) nm.notify(tag, 1, b.build()); else nm.notify(id, b.build());
    }
}
