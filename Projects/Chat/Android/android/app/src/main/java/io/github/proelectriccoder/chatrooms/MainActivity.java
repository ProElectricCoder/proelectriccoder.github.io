package io.github.proelectriccoder.chatrooms;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChatPushPlugin.class);   // must happen before super.onCreate
        super.onCreate(savedInstanceState);
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    @Override
    public void onStart() {
        super.onStart();
        AppVisibility.foreground = true;
        Notifier.clearAll(this);   // whatever was waiting is being read now
    }

    @Override
    public void onStop() {
        AppVisibility.foreground = false;
        super.onStop();
    }

    // A tapped message or call notification: remember which chat, and let a call alert show over the lock screen
    private void handle(Intent intent) {
        if (intent == null) return;
        String room = intent.getStringExtra(Notifier.EXTRA_ROOM);
        if (room == null) return;
        String kind = intent.getStringExtra(Notifier.EXTRA_KIND);
        PushStore.setPendingOpen(room, kind);
        if ("call".equals(kind) || "answer".equals(kind)) {
            Notifier.cancelCall(this, room);
            if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        }
        intent.removeExtra(Notifier.EXTRA_ROOM);
    }
}
