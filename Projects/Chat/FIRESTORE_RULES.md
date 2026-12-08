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
