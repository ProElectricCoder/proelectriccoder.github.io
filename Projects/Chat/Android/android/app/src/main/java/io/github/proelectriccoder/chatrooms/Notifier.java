package io.github.proelectriccoder.chatrooms;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;

/** Builds the system notifications for pushes: messages grouped per chat, and an incoming-call alert that can take over the lock screen. */
final class Notifier {
    static final String CH_MESSAGES = "messages", CH_CALLS = "calls_v1";
    static final String EXTRA_ROOM = "open_room", EXTRA_KIND = "open_kind";
    static final String ACTION_DISMISSED = "io.github.proelectriccoder.chatrooms.DISMISSED", ACTION_DECLINE = "io.github.proelectriccoder.chatrooms.DECLINE";
    private static final long CALL_RING_MS = 45_000;
    private Notifier() {}

    private static int idFor(String prefix, String room) { return (prefix + room).hashCode(); }

    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel m = new NotificationChannel(CH_MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH);
        m.setDescription("New messages in your chats");
        nm.createNotificationChannel(m);
        NotificationChannel call = new NotificationChannel(CH_CALLS, "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
        call.setDescription("Rings when someone calls you");
        Uri ring = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        call.setSound(ring, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIC).build());
        call.enableVibration(true);
        call.setVibrationPattern(new long[] {0, 700, 500, 700, 500, 700});
        call.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(call);
    }

    private static PendingIntent open(Context c, String room, String kind, int code) {
        Intent i = new Intent(c, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(EXTRA_ROOM, room).putExtra(EXTRA_KIND, kind);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent broadcast(Context c, String action, String room, int code) {
        Intent i = new Intent(c, NotificationActionReceiver.class).setAction(action).putExtra(EXTRA_ROOM, room);
        return PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean allowed(Context c) { return NotificationManagerCompat.from(c).areNotificationsEnabled(); }

    /** d: { room, name, from, text } as sent by the web app. */
    static void showMessage(Context c, JSONObject d) {
        if (!allowed(c)) return;
        ensureChannels(c);
        String room = d.optString("room", ""), from = d.optString("from", ""), name = d.optString("name", "");
        String title = !name.isEmpty() ? name : (!from.isEmpty() ? from : "ChatRooms");
        String text = d.optString("text", "New message");
        String line = (!from.isEmpty() && !from.equals(title)) ? from + ": " + text : text;
        int unread = PushStore.bumpUnread(c, room);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_chat)
            .setContentTitle(title)
            .setContentText(line)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(unread > 1 ? line + "\n" + unread + " new messages" : line))
            .setNumber(unread)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setContentIntent(open(c, room, "msg", idFor("o", room)))
            .setDeleteIntent(broadcast(c, ACTION_DISMISSED, room, idFor("d", room)));
        try { NotificationManagerCompat.from(c).notify(idFor("m", room), b.build()); } catch (SecurityException ignored) { /* permission revoked meanwhile */ }
    }

    /** d: { room, from }. Rings with a full-screen alert where the system allows it, otherwise a heads-up notification. */
    static void showCall(Context c, JSONObject d) {
        if (!allowed(c)) return;
        ensureChannels(c);
        String room = d.optString("room", ""), from = d.optString("from", d.optString("name", "Someone"));
        PendingIntent answer = open(c, room, "call", idFor("ca", room));
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_CALLS)
            .setSmallIcon(R.drawable.ic_stat_chat)
            .setContentTitle("Incoming call")
            .setContentText(from + " is calling you on ChatRooms")
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(CALL_RING_MS)
            .setContentIntent(answer)
            .setFullScreenIntent(answer, true)
            .addAction(0, "Decline", broadcast(c, ACTION_DECLINE, room, idFor("dc", room)))
            .addAction(0, "Answer", open(c, room, "answer", idFor("cn", room)));
        try { NotificationManagerCompat.from(c).notify(idFor("c", room), b.build()); } catch (SecurityException ignored) { /* permission revoked meanwhile */ }
    }

    static void cancelCall(Context c, String room) { NotificationManagerCompat.from(c).cancel(idFor("c", room)); }

    static void cancelMessages(Context c, String room) { NotificationManagerCompat.from(c).cancel(idFor("m", room)); PushStore.resetUnread(c, room); }

    /** The app came to the front: whatever was waiting is being read now. */
    static void clearAll(Context c) {
        NotificationManagerCompat.from(c).cancelAll();
        PushStore.resetAllUnread(c);
    }
}
