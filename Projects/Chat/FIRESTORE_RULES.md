# Firestore rules for readable Chat IDs

The Chat app registers each user's readable Chat ID (`google-you@gmail.com`, `github-you@example.com`,
`email-you@example.com`) in the `chatIds` collection: document id = the lower-cased Chat ID,
fields `{ uid, provider, claimedAt }`. DMs resolve the alias to that `uid` and then use the owner's existing
inbox room (`chatRooms/<uid>`), so nothing about rooms, groups or existing chats changes.

Add this block inside `match /databases/{database}/documents { ... }` in the Firebase console
(Firestore Database → Rules), next to your existing rules:

```
match /chatIds/{id} {
  // anyone signed in can resolve one Chat ID to a user, but nobody can list the collection (that would leak every email)
  allow get: if request.auth != null;
  allow list: if false;

  // an ID can be claimed once, only for yourself, and only if it matches how you signed in
  allow create: if request.auth != null
    && request.resource.data.keys().hasOnly(['uid', 'provider', 'claimedAt'])
    && request.resource.data.uid == request.auth.uid
    && (
      (request.resource.data.provider == 'google.com'
        && request.auth.token.firebase.sign_in_provider == 'google.com'
        && request.auth.token.email_verified == true
        && id == 'google-' + request.auth.token.email.lower())
      ||
      (request.resource.data.provider == 'password'
        && request.auth.token.firebase.sign_in_provider == 'password'
        && request.auth.token.email_verified == true
        && id == 'email-' + request.auth.token.email.lower())
      ||
      (request.resource.data.provider == 'github.com'
        && request.auth.token.firebase.sign_in_provider == 'github.com'
        && request.auth.token.email_verified == true
        && id == 'github-' + request.auth.token.email.lower())
    );

  allow update, delete: if false;
}
```

Notes

* Google, GitHub and email IDs are all enforced by the rules: the verified email in the token must match the ID.
* GitHub IDs are now `github-<email>`. The app asks GitHub for the `user:email` scope; if GitHub reports no verified email the app shows the account ID (UID) instead. Older `github-<username>` documents keep resolving (they cannot be created any more, and the rules forbid deletes, so remove them in the console if you want them gone).
* `allow list: if false` stops signed-in users from enumerating registered emails; the app only ever does single-document gets.
* Until these rules are deployed the app keeps working and shows the account ID (UID) instead of a readable ID.
* These rules have not been run against the Firestore emulator.

---

# Firestore rules for group settings (`chatRooms/<room>.meta`)

A group's settings live in the `meta` field of its room document: `owner`, `managers`, `name`, `icon`, `members`, and the
disappearing-messages timer (`ttl`, `ttlBy`, `ttlByName`). The app only lets owners and managers change these, but that is a
check in the page. If the rules let any signed-in member write the room document, a modified client could make itself a
manager or change the timer. These rules make the server enforce the same thing.

The room document is also used for signaling, so the rule only looks at the `meta` fields below and leaves everything else
alone. Add the helper functions inside `match /databases/{database}/documents { ... }` and add
`&& metaChangeAllowed()` to the **update** rule you already have for `chatRooms/{room}` (do not replace your existing
conditions):

```
function roomMeta(d) { return d.get('meta', {}); }
function metaIsOwner() { return request.auth.uid == roomMeta(resource.data).get('owner', ''); }
function metaIsAdmin() { return metaIsOwner() || request.auth.uid in roomMeta(resource.data).get('managers', []); }
function metaSame(k) { return roomMeta(request.resource.data).get(k, null) == roomMeta(resource.data).get(k, null); }

function metaChangeAllowed() {
  return
    // who owns the group and who manages it: only the owner
    ((metaSame('owner') && metaSame('managers')) || metaIsOwner())
    // name and icon: owner or a manager
    && ((metaSame('name') && metaSame('icon')) || metaIsAdmin())
    // disappearing-messages timer: owner or a manager, and the author field must be the person writing
    && ((metaSame('ttl') && metaSame('ttlBy') && metaSame('ttlByName'))
        || (metaIsAdmin() && roomMeta(request.resource.data).get('ttlBy', '') == request.auth.uid));
}

match /chatRooms/{room} {
  // keep your current create / read / delete rules, and add the helper to your update rule:
  allow update: if /* your existing update conditions */ true
                   && metaChangeAllowed();
}
```

Notes

* Joining a group still works: a member adds only their own entry under `meta.members`, which this block does not restrict.
  If you want to stop one member from editing another member's entry, that needs its own rule on `meta.members.<uid>`.
* A room with no owner yet (the first write that creates the group) goes through `create`, which this block does not touch.
* The app already refuses these changes in the page for non-managers, so honest users see no difference. A rejected write
  shows the "Update failed" message.
* Once these are deployed, the timer shown by the app (and by older apps that ignore `ttl`) can no longer be forged through
  the group settings. Peers can still send the old `chat-ttl` message; current apps ignore it in groups.
* These rules have not been run against the Firestore emulator. Try them there (or in the console's Rules Playground with
  a member, a manager and the owner) before publishing.
