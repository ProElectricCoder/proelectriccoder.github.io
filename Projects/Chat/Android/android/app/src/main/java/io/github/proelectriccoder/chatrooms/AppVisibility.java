package io.github.proelectriccoder.chatrooms;

/** Whether the app is on screen. A push for something you are already looking at needs no notification. */
final class AppVisibility {
    static volatile boolean foreground = false;
    private AppVisibility() {}
}
