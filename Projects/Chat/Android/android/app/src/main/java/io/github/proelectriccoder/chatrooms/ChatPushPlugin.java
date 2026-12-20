package io.github.proelectriccoder.chatrooms;

import android.Manifest;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONObject;

/**
 * Bridge between the ChatRooms web app and Android push. The web app calls these through window.Capacitor.nativePromise('ChatPush', ...).
 * register() returns this phone's FCM token plus its own encryption keys; senders encrypt for those keys, so only this phone can read the text.
 */
@CapacitorPlugin(name = "ChatPush", permissions = {@Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})})
public class ChatPushPlugin extends Plugin {

    private boolean granted() {
        boolean on = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= 33) return on && getPermissionState("notifications").toString().equals("granted");
        return on;
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", granted());
        call.resolve(r);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && !getPermissionState("notifications").toString().equals("granted")) {
            requestPermissionForAlias("notifications", call, "permissionResult");
            return;
        }
        checkPermission(call);
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) { checkPermission(call); }

    @PluginMethod
    public void register(PluginCall call) {
        try {
            final PushCrypto.Keys keys = PushStore.keysOrCreate(getContext());
            Notifier.ensureChannels(getContext());
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful() || task.getResult() == null) { call.reject("Could not get a Firebase token"); return; }
                JSObject r = new JSObject();
                r.put("fcmToken", task.getResult());
                r.put("p256dh", PushStore.encode(keys.publicRaw));
                r.put("auth", PushStore.encode(keys.auth));
                call.resolve(r);
            });
        } catch (IllegalStateException e) {
            call.reject("Firebase is not set up in this build (google-services.json is missing)");
        } catch (Exception e) {
            call.reject("Could not register for push: " + e.getClass().getSimpleName());
        }
    }

    @PluginMethod
    public void unregister(PluginCall call) {
        try {
            FirebaseMessaging fm = FirebaseMessaging.getInstance();
            fm.getToken().addOnCompleteListener(task -> {
                JSObject r = new JSObject();
                if (task.isSuccessful() && task.getResult() != null) r.put("fcmToken", task.getResult());
                fm.deleteToken();
                PushStore.clearKeys(getContext());
                call.resolve(r);
            });
        } catch (Exception e) {
            PushStore.clearKeys(getContext());
            call.resolve(new JSObject());
        }
    }

    /** The chat a tapped notification was about, once. Resolves {} when there is none. */
    @PluginMethod
    public void takePendingOpen(PluginCall call) {
        JSObject r = new JSObject();
        String[] p = PushStore.takePendingOpen();
        if (p != null) { r.put("sessId", p[0]); r.put("kind", p[1]); }
        call.resolve(r);
    }

    /** Shows a sample message notification so the person can see that notifications work. */
    @PluginMethod
    public void notifyTest(PluginCall call) {
        try {
            JSONObject d = new JSONObject();
            d.put("room", "test"); d.put("name", "ChatRooms"); d.put("text", "Notifications are on. You will be alerted about new messages.");
            Notifier.showMessage(getContext(), d);
            call.resolve();
        } catch (Exception e) { call.reject("Could not show a notification"); }
    }
}
