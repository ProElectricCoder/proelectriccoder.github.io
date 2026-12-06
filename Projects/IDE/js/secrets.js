/**
 * secrets.js — where API keys and sign-in tokens are kept.
 *
 * By default they live in sessionStorage: they survive a reload but are gone when the tab closes,
 * so a token never sits on disk. A setting ("Remember keys and sign-ins on this device") moves
 * them to localStorage for people who prefer not to sign in every time.
 *
 * Existing users who already had secrets in localStorage keep working: if any are found the first
 * time this runs, "remember" is switched on for them, so nobody is signed out by this change.
 */
const REMEMBER = 'deepBlue_remember_secrets';
const isSecretKey = k => k === 'deepBlue_gh_token' || k === 'google_drive_tokens' || k === 'gemini_api_key' || k.startsWith('ai_key_');

function _store(kind) { try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; } }
const _keys = st => { const out = []; try { for (let i = 0; i < st.length; i++) out.push(st.key(i)); } catch {} return out.filter(isSecretKey); };

export function isRemembering() { return _store('local')?.getItem(REMEMBER) === '1'; }

// First run: keep existing users signed in.
(function migrate() {
  const ls = _store('local');
  if (!ls || ls.getItem(REMEMBER) !== null) return;
  ls.setItem(REMEMBER, _keys(ls).length ? '1' : '0');
})();

/** Moves every secret between the two stores when the setting is toggled. */
export function setRemember(on) {
  const ls = _store('local'), ss = _store('session');
  if (!ls || !ss) return;
  ls.setItem(REMEMBER, on ? '1' : '0');
  const [from, to] = on ? [ss, ls] : [ls, ss];
  for (const k of _keys(from)) { to.setItem(k, from.getItem(k)); from.removeItem(k); }
}

export function getSecret(key) {
  const ss = _store('session'), ls = _store('local');
  const v = ss?.getItem(key) ?? null;
  if (v !== null) return v;
  const l = ls?.getItem(key) ?? null;
  if (l !== null && !isRemembering()) {          // written by another page (e.g. the Drive OAuth popup): adopt it
    ss?.setItem(key, l); ls.removeItem(key);
  }
  return l;
}

export function setSecret(key, value) {
  const [keep, drop] = isRemembering() ? [_store('local'), _store('session')] : [_store('session'), _store('local')];
  try { keep?.setItem(key, value); } catch {}
  try { drop?.removeItem(key); } catch {}
}

export function removeSecret(key) {
  try { _store('session')?.removeItem(key); } catch {}
  try { _store('local')?.removeItem(key); } catch {}
}
