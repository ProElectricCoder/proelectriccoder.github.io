package io.github.proelectriccoder.chatrooms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Handles a swiped-away message notification (resets its count) and the Decline button of a call alert. */
public class NotificationActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String room = intent.getStringExtra(Notifier.EXTRA_ROOM);
        if (room == null) return;
        if (Notifier.ACTION_DISMISSED.equals(intent.getAction())) PushStore.resetUnread(context, room);
        else if (Notifier.ACTION_DECLINE.equals(intent.getAction())) Notifier.cancelCall(context, room);
    }
}
