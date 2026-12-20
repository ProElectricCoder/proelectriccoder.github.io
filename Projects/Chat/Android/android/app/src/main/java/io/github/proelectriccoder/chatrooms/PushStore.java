package io.github.proelectriccoder.chatrooms;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

/**
 * This phone's push keys and the chat a tapped notification should open.
 * The private key lives in the app's private storage (not readable by other apps) and is only used to open pushes meant for this phone.
 */
final class PushStore {
    private static final String FILE = "chatrooms_push";
    private static String pendingRoom = null, pendingKind = null;
    private PushStore() {}

    private static SharedPreferences prefs(Context c) { return c.getApplicationContext().getSharedPreferences(FILE, Context.MODE_PRIVATE); }
    private static String b64(byte[] b) { return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING); }
    static byte[] unb64(String s) { return Base64.decode(s, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING); }
    static String encode(byte[] b) { return b64(b); }

    /** The saved key set, or a new one if there is none yet. */
    static synchronized PushCrypto.Keys keysOrCreate(Context c) throws Exception {
        PushCrypto.Keys k = keys(c);
        if (k != null) return k;
        k = PushCrypto.generateKeys();
        prefs(c).edit().putString("priv", b64(k.privatePkcs8)).putString("pub", b64(k.publicRaw)).putString("auth", b64(k.auth)).apply();
        return k;
    }

    static synchronized PushCrypto.Keys keys(Context c) {
        SharedPreferences p = prefs(c);
        String priv = p.getString("priv", null), pub = p.getString("pub", null), auth = p.getString("auth", null);
        if (priv == null || pub == null || auth == null) return null;
        return new PushCrypto.Keys(unb64(priv), unb64(pub), unb64(auth));
    }

    static synchronized void clearKeys(Context c) { prefs(c).edit().remove("priv").remove("pub").remove("auth").apply(); }

    // ── which chat to open ────────────────────────────────────────────────
    static synchronized void setPendingOpen(String room, String kind) { pendingRoom = room; pendingKind = kind; }

    /** Returns {room, kind} once, then forgets it; null when nothing is waiting. */
    static synchronized String[] takePendingOpen() {
        if (pendingRoom == null) return null;
        String[] r = {pendingRoom, pendingKind == null ? "msg" : pendingKind};
        pendingRoom = null; pendingKind = null;
        return r;
    }

    // ── unread counts per chat, so a burst shows "3 new messages" ───────────
    static synchronized int bumpUnread(Context c, String room) {
        SharedPreferences p = prefs(c);
        int n = p.getInt("unread_" + room, 0) + 1;
        p.edit().putInt("unread_" + room, n).apply();
        return n;
    }

    static synchronized void resetUnread(Context c, String room) { prefs(c).edit().remove("unread_" + room).apply(); }

    static synchronized void resetAllUnread(Context c) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith("unread_")) e.remove(k);
        e.apply();
    }
}
