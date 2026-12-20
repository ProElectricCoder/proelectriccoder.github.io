package io.github.proelectriccoder.chatrooms;

import android.util.Log;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.json.JSONObject;

/** Receives pushes from Firebase Cloud Messaging, opens them with this phone's key and shows the notification. */
public class ChatMessagingService extends FirebaseMessagingService {
    private static final String TAG = "ChatRoomsPush";

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String body = data.get("body"), kind = data.get("kind");
        if (body == null) return;
        boolean call = "call".equals(kind);
        if (AppVisibility.foreground) return;   // the page is on screen and shows it itself
        JSONObject d;
        try {
            PushCrypto.Keys keys = PushStore.keys(this);
            if (keys == null) throw new IllegalStateException("no keys");
            d = new JSONObject(new String(PushCrypto.decrypt(PushStore.unb64(body), keys), StandardCharsets.UTF_8));
        } catch (Exception e) {
            // Could not open it (keys changed, damaged message): still tell the person something arrived
            Log.w(TAG, "could not open push: " + e.getClass().getSimpleName());
            d = new JSONObject();
            try { d.put("text", call ? "Incoming call" : "New message"); } catch (Exception ignored) { /* cannot happen */ }
        }
        if (call || "call".equals(d.optString("k"))) Notifier.showCall(this, d); else Notifier.showMessage(this, d);
    }

    @Override
    public void onNewToken(String token) {
        // The web app registers the new token with the server the next time it runs (see push.js resyncNativePush)
        Log.i(TAG, "FCM token refreshed");
    }
}
