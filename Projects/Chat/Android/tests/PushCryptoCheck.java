package io.github.proelectriccoder.chatrooms;

import java.util.Base64;

/** Test harness for PushCrypto (run by Projects/Chat/tests/native-push-crypto.test.mjs, not part of the app). */
public class PushCryptoCheck {
    public static void main(String[] a) throws Exception {
        Base64.Encoder e = Base64.getUrlEncoder().withoutPadding();
        Base64.Decoder d = Base64.getUrlDecoder();
        if (a.length == 0) {   // make a key set: pub auth priv
            PushCrypto.Keys k = PushCrypto.generateKeys();
            System.out.println(e.encodeToString(k.publicRaw) + " " + e.encodeToString(k.auth) + " " + e.encodeToString(k.privatePkcs8));
            return;
        }
        // decrypt: pub auth priv body
        PushCrypto.Keys k = new PushCrypto.Keys(d.decode(a[2]), d.decode(a[0]), d.decode(a[1]));
        byte[] body = d.decode(a[3]);
        java.io.PrintStream utf8 = new java.io.PrintStream(System.out, true, "UTF-8");   // the console may not be UTF-8
        utf8.println("TEXT:" + new String(PushCrypto.decrypt(body, k), "UTF-8"));
        byte[] bad = body.clone(); bad[bad.length - 3] ^= 1;   // a flipped bit must be refused
        try { PushCrypto.decrypt(bad, k); System.out.println("TAMPER:accepted"); } catch (Exception ex) { System.out.println("TAMPER:rejected"); }
        PushCrypto.Keys other = PushCrypto.generateKeys();     // someone else's keys must not open it
        try { PushCrypto.decrypt(body, other); System.out.println("WRONGKEY:accepted"); } catch (Exception ex) { System.out.println("WRONGKEY:rejected"); }
    }
}
