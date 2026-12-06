// Firebase app + auth (GitHub / Google sign-in). Loaded on the first sign-in.
export { initializeApp } from 'firebase/app';
export { getAuth, signInWithPopup, GithubAuthProvider, GoogleAuthProvider } from 'firebase/auth';
