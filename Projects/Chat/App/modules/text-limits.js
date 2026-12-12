// Limits for chat text that arrives from other peers.
export const MAX_TEXT = 20000;        // characters in one message
export const MAX_CIPHER = 100000;     // an encrypted message is base64 of the encrypted bytes, so it is longer

// Plain text from a peer: no NUL characters, no more than MAX_TEXT characters
export const cleanText = t => String(t).replace(/\u0000/g, '').slice(0, MAX_TEXT);
