package io.github.proelectriccoder.chatrooms;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Web Push message decryption (RFC 8291, aes128gcm) for pushes that arrive through Firebase Cloud Messaging.
 * The sender's browser encrypts for this phone's key pair, so neither the server nor Google ever sees the text.
 * Plain Java (no Android classes) so it can be tested with a normal JDK.
 */
final class PushCrypto {
    private PushCrypto() {}

    /** This phone's receiving keys: PKCS#8 private key, 65-byte uncompressed public key, 16-byte auth secret. */
    static final class Keys {
        final byte[] privatePkcs8, publicRaw, auth;
        Keys(byte[] privatePkcs8, byte[] publicRaw, byte[] auth) { this.privatePkcs8 = privatePkcs8; this.publicRaw = publicRaw; this.auth = auth; }
    }

    static Keys generateKeys() throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"), new SecureRandom());
        KeyPair kp = g.generateKeyPair();
        byte[] auth = new byte[16];
        new SecureRandom().nextBytes(auth);
        return new Keys(kp.getPrivate().getEncoded(), rawPublic((ECPublicKey) kp.getPublic()), auth);
    }

    /** 0x04 || X || Y, each coordinate padded to 32 bytes. */
    static byte[] rawPublic(ECPublicKey key) {
        byte[] out = new byte[65];
        out[0] = 4;
        copyUnsigned(key.getW().getAffineX(), out, 1);
        copyUnsigned(key.getW().getAffineY(), out, 33);
        return out;
    }

    private static void copyUnsigned(BigInteger v, byte[] out, int offset) {
        byte[] b = v.toByteArray();
        int start = b.length > 32 ? b.length - 32 : 0;   // drop the sign byte
        System.arraycopy(b, start, out, offset + 32 - (b.length - start), b.length - start);
    }

    /** Decrypts one aes128gcm message. Throws if it was not made for these keys or was altered. */
    static byte[] decrypt(byte[] body, Keys keys) throws Exception {
        // header: salt(16) | record size(4) | key id length(1) | key id (the sender's 65-byte public key)
        if (body == null || body.length < 21 + 65 + 17) throw new IllegalArgumentException("message too short");
        byte[] salt = Arrays.copyOfRange(body, 0, 16);
        long recordSize = ByteBuffer.wrap(body, 16, 4).getInt() & 0xFFFFFFFFL;
        int idLen = body[20] & 0xFF;
        if (idLen != 65 || body.length < 21 + idLen + 17) throw new IllegalArgumentException("bad header");
        byte[] senderPub = Arrays.copyOfRange(body, 21, 21 + idLen);
        byte[] cipherText = Arrays.copyOfRange(body, 21 + idLen, body.length);
        if (recordSize < 18 || cipherText.length > recordSize) throw new IllegalArgumentException("bad record size");   // one record only

        PrivateKey priv = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(keys.privatePkcs8));
        KeyAgreement ka = KeyAgreement.getInstance("ECDH");
        ka.init(priv);
        ka.doPhase(publicFromRaw(senderPub, keys), true);
        byte[] secret = ka.generateSecret();

        byte[] prkKey = hmac(keys.auth, secret);                                                    // HKDF-Extract(auth, ecdh)
        byte[] ikm = expand(prkKey, concat("WebPush: info\0".getBytes(StandardCharsets.US_ASCII), keys.publicRaw, senderPub), 32);
        byte[] prk = hmac(salt, ikm);                                                               // HKDF-Extract(salt, ikm)
        byte[] cek = expand(prk, "Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.US_ASCII), 16);
        byte[] nonce = expand(prk, "Content-Encoding: nonce\0".getBytes(StandardCharsets.US_ASCII), 12);

        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
        byte[] plain = c.doFinal(cipherText);
        int i = plain.length - 1;
        while (i >= 0 && plain[i] == 0) i--;                 // zero padding after the delimiter
        if (i < 0 || plain[i] != 2) throw new IllegalArgumentException("bad padding");   // 0x02 marks the last record
        return Arrays.copyOfRange(plain, 0, i);
    }

    // The sender's raw point, on the same curve as our own key (the curve parameters are borrowed from our public key)
    private static PublicKey publicFromRaw(byte[] raw, Keys mine) throws Exception {
        if (raw.length != 65 || raw[0] != 4) throw new IllegalArgumentException("bad sender key");
        PublicKey own = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(x509For(mine.publicRaw)));
        ECParameterSpec params = ((ECPublicKey) own).getParams();
        ECPoint w = new ECPoint(new BigInteger(1, Arrays.copyOfRange(raw, 1, 33)), new BigInteger(1, Arrays.copyOfRange(raw, 33, 65)));
        return KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(w, params));
    }

    // X.509 SubjectPublicKeyInfo prefix for an uncompressed P-256 point
    private static byte[] x509For(byte[] raw) {
        byte[] prefix = {0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2A, (byte) 0x86, 0x48, (byte) 0xCE, 0x3D, 0x02, 0x01, 0x06, 0x08, 0x2A, (byte) 0x86, 0x48, (byte) 0xCE, 0x3D, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00};
        return concat(prefix, raw);
    }

    private static byte[] hmac(byte[] key, byte[] data) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(key, "HmacSHA256"));
        return m.doFinal(data);
    }

    /** HKDF-Expand for outputs of at most 32 bytes (one block). */
    private static byte[] expand(byte[] prk, byte[] info, int len) throws Exception {
        return Arrays.copyOf(hmac(prk, concat(info, new byte[] {1})), len);
    }

    private static byte[] concat(byte[]... parts) {
        int n = 0;
        for (byte[] p : parts) n += p.length;
        byte[] out = new byte[n];
        int o = 0;
        for (byte[] p : parts) { System.arraycopy(p, 0, out, o, p.length); o += p.length; }
        return out;
    }
}
