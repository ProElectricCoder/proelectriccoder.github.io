# ChatRooms

Peer-to-peer chat, voice and video calls and file sharing in your browser, by [ProElectricCoder](https://proelectriccoder.pages.dev/Projects/Chat/).

Open it at **<https://proelectriccoder.pages.dev/Projects/Chat/App/>**. There is nothing to install. For the full guide, read the [documentation](https://proelectriccoder.pages.dev/Projects/Chat/Docs/). Developers can read the [engine documentation](https://proelectriccoder.pages.dev/Projects/Chat/).

- **Messages go straight between devices** over WebRTC. A server only helps two devices find each other.
- **Chats, calls and files**: text, replies, reactions, polls, voice messages, pins, files up to 500 MB, voice and video calls, screen sharing, group calls.
- **Your chats stay on your device**, in your browser's storage. Back them up to your own Google Drive if you want.
- **Optional password encryption** (AES-256-GCM) on top of the connection's own encryption.
- **One account** for ChatRooms, DeepBlue IDE and Getaway, on the [ProAccount](https://proelectriccoder.pages.dev/ProAccount/) page. Direct chats need no account at all.

## Start a chat

Press **+** in the sidebar, or use the three buttons on the welcome screen.

| Type | Needs an account | Use it for |
| --- | --- | --- |
| **Direct** | No | A one-to-one chat with no server at all. You swap two blocks of text (an offer and an answer) by any channel you like. |
| **Room** | Yes | A one-to-one chat by room name. Use someone's **Chat ID** as the room name to message them directly. |
| **Group** | Yes | Many people in one room, with an owner, managers, a shared name and icon, and group calls. |
| **Relay** | Yes | Like a Room, but the devices find each other through ProElectricCoder's Cloudflare relay instead of Firebase. |

Once the devices are connected, all four types work the same way.

**Invite links.** In **Chat Info** press **Copy Invite Link**. Someone who opens it and signs in joins the room. If they are signed out, they see a banner, sign in on ProAccount, and are joined automatically when they come back.

**Your Chat ID.** Open **Settings** to find it and copy it. It is your sign-in method plus your verified email address, for example `google-you@gmail.com`. Anyone who knows it can start a chat with you, so share it only with people you want to hear from.

## Messages

- **Format** with Markdown: `**bold**` (or `*bold*`), `_italic_`, `~~strikethrough~~`, `` `code` ``, triple backticks for a code block, `#` headings, `-` and `1.` lists, `>` quotes, `---` dividers and `[label](https://...)` links. A **live preview** above the message box shows what you are about to send; turn it off from the preview itself. Web addresses are clickable and show a preview card (you can turn previews off).
- **Tap a message** to react (like, love, haha, wow, sad, agree), reply, copy, edit, pin, star or delete. Delete works for just you or for everyone. You can edit your own text messages.
- **Polls**: up to 10 options, single or multiple choice. Votes are visible and can be changed.
- **Voice messages** up to 5 minutes, with a waveform.
- **Pins** are shared with everyone in the chat. **Stars** are private to you. The **library** lists pinned and starred messages, media, files and links in one place.
- **Search** inside a chat; matches are highlighted. The sidebar search filters your chats.
- **Ticks**: one tick means sent, two mean delivered, and two in colour mean read. In groups, *Seen by* shows who read a message. You can turn your own read receipts off in Settings.
- **Disappearing messages**: a chat can delete its messages after 5 minutes, 1 hour, 24 hours or 7 days. In a group only the owner or a manager can change the timer.
- A message can be up to 20,000 characters.

## Files

Press **Attach file**, or drag files into the chat. Up to 500 MB each. Files travel straight to the other device, are compressed where that helps, and can be encrypted with your password. Images, video, audio, documents and code show a preview inside the chat, and every file has a download button.

## Calls

Start a voice or video call from the top bar. You can mute, turn the camera off and share your screen (in 1:1 and group calls); press the button again, or use your browser's stop bar, to stop sharing. In a group, calls are a mesh: everyone connects to everyone. If a direct connection is not possible, the call falls back to a relay server and says so. A dropped 1:1 call tries to reconnect before it ends, and a screen share in a group is capped at about 3 Mbit/s in total so a big group does not swamp your upload. Settings has **Noise suppression** and **Push-to-talk** (hold Space to speak).

## Encryption

Open **Settings → Message Encryption**, switch it on and type a password. Everyone in the chat needs the **same password**. Messages and files are then encrypted on your device before they are sent, and the chat shows an encrypted badge.

Without it, your messages are still protected on the way by WebRTC's built-in encryption, but the password adds protection that does not depend on the connection. The password is kept only in memory, so you type it again each time you open ChatRooms. If you lose it, old encrypted messages cannot be read.

Encrypted messages never get link previews, and notification text says only "New encrypted message".

## Notifications

Turn on **Notifications** in Settings to get alerts while the tab is in the background. Mute a single chat from its top bar. The tab title shows your unread count. Group messages can also reach you with the app closed, where the site has push set up.

## Connection

When your device loses its internet connection, a red bar at the top says **You are offline**. A green **Back online** note shows briefly when it returns. Each chat's top bar still shows that chat's own connection state.

## Look and feel

Each chat has its own **colour theme** (Void, Amethyst, Emerald, Amber, Crimson, Sapphire) and **background**: a smooth gradient you can tune (direction, colours, curve, steps), or a **FireStorm** look made with [ElectronCSS](https://proelectriccoder.pages.dev/ElectronCSS/) (Match theme, Plasma, Aurora, Synthwave, Deep ocean, Ember smoke, Toxic). Both are in **Chat Info**.

## Backup to Google Drive

In **Settings → Google Drive Backup**, connect your Drive and switch on **Auto-save chats**. Each chat becomes one JSON file in a folder called **P2P Chat Backups**. ChatRooms can only see files it created there. **Restore from Drive** brings messages back on a new device.

## With Ampere

[Ampere](https://proelectriccoder.pages.dev/Projects/Ampere/) has a ChatRooms add-on for its new tab page. If ChatRooms and Ampere are both open, they share one connection per room instead of joining twice. The first one connected keeps the connection, and the other relays through it. A chat shows "via Ampere" when Ampere holds it; **Connect here instead** takes it over. Calls and file transfers need the page's own connection.

## Your data and privacy

- **On your device**: your chats, in your browser's storage. They are kept per account, so another person signing in on the same browser does not see yours.
- **On servers**: only what is needed to connect. Firebase holds sign-in, room and group details (name, owner, managers, member names), your Chat ID and who is in a room. Cloudflare relays connection setup and link previews. Message text and files go device to device.
- **Not stored by ChatRooms**: your messages. Clearing your browser's site data deletes your local chats unless you backed them up.

## Limits

- Both devices must be online to exchange messages. A server never holds a message for a device that is offline; a push notification can tell it that something arrived.
- A message is up to 20,000 characters; a file is up to 500 MB; a voice message is up to 5 minutes.
- Direct chats need two people to swap text, so they suit people who are already in touch another way.
- Group calls connect everyone to everyone, so they work best with a few people.

## Developers

ChatRooms is plain JavaScript modules with no bundler, in `Projects/Chat/App/`.

- `App/modules/`: the app, one file per feature.
- `engine.js`: the WebRTC connection layer, published as [RTCEngine](https://github.com/ProElectricCoder/RTCEngine).
- `FIRESTORE_RULES.md`: the Firestore rules the app expects.
- `PUSH.md`: how push notifications are set up.
- Tests: run the files in `tests/` with Node, for example `node Projects/Chat/tests/hardening.test.mjs`.

Sign-in is handled by the [ProAccount](https://proelectriccoder.pages.dev/ProAccount/) page, which sends people back to the app afterwards.
