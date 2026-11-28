/**
 * ai.js — the AI assistant sidebar: provider and model pickers, key handling, chat.
 * The services themselves are described in ai-providers.js.
 */
import { S } from './state.js';
import { PROVIDERS, DEFAULT_PROVIDER } from './ai-providers.js';
import { getSecret, setSecret, removeSecret } from './secrets.js';
import { loadMarked } from './loader.js';

const CFG_KEY = 'deepBlue_ai';          // { provider, models: {providerId: modelId}, baseUrl }  (no secrets)
const CUSTOM = '__custom__';
const SYSTEM_PROMPT = 'You are an AI coding assistant integrated into DeepBlue IDE by ProElectricCoder. Answer concisely and put code in fenced code blocks.';
const MAX_TURNS = 10;                    // earlier turns sent along with each request

let _history = [];                       // { role: 'user'|'assistant', content }
let _busy = false;
const _fetched = {};                     // providerId -> live model list

const $ = id => document.getElementById(id);

function _cfg() {
  try { const c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); return { provider: DEFAULT_PROVIDER, models: {}, baseUrl: {}, ...c }; }
  catch { return { provider: DEFAULT_PROVIDER, models: {}, baseUrl: {} }; }
}
function _saveCfg(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch {} }
const _provider = () => PROVIDERS[_cfg().provider] || PROVIDERS[DEFAULT_PROVIDER];
const _keyName = p => 'ai_key_' + p.id;
const _needsKey = p => p.needsKey !== false;

function _models(p) {
  const seen = new Set(), out = [];
  for (const m of [...p.models, ...(_fetched[p.id] || [])]) if (!seen.has(m.id)) { seen.add(m.id); out.push(m); }
  return out;
}
function _currentModel() {
  const p = _provider(), c = _cfg();
  return c.models[p.id] || _models(p)[0]?.id || '';
}

// ── Panel ───────────────────────────────────────────────────────────────────
export function initAIPanel() {
  // Keys saved by earlier versions (Gemini only) move to the new per-provider name.
  try {
    const old = localStorage.getItem('gemini_api_key');
    if (old) { if (!getSecret('ai_key_gemini')) setSecret('ai_key_gemini', old); localStorage.removeItem('gemini_api_key'); }
  } catch {}

  const sel = $('ai-provider');
  if (!sel) return;
  sel.innerHTML = Object.values(PROVIDERS).map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  sel.value = _provider().id;
  sel.addEventListener('change', () => { const c = _cfg(); c.provider = sel.value; _saveCfg(c); _renderConfig(); });

  $('ai-model').addEventListener('change', e => {
    const c = _cfg(); const p = _provider();
    if (e.target.value === CUSTOM) { _showCustomModel(true); $('ai-custom-model').focus(); return; }
    c.models[p.id] = e.target.value; _saveCfg(c); _showCustomModel(false);
  });
  $('ai-custom-model').addEventListener('change', e => {
    const v = e.target.value.trim(); if (!v) return;
    const c = _cfg(); c.models[_provider().id] = v; _saveCfg(c);
    _addCustomOption(v);
  });
  $('ai-base-url').addEventListener('change', e => { const c = _cfg(); c.baseUrl[_provider().id] = e.target.value.trim(); _saveCfg(c); });
  $('ai-refresh-models').addEventListener('click', refreshModels);
  $('ai-save-key').addEventListener('click', saveApiKey);
  $('apikey-input').addEventListener('keydown', e => { if (e.key === 'Enter') saveApiKey(); });
  $('ai-send').addEventListener('click', sendAI);
  $('ai-close').addEventListener('click', toggleAI);
  $('ai-new-chat').addEventListener('click', newChat);
  $('ai-user-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAI(); } });

  _renderConfig();
}

function _showCustomModel(on) { const el = $('ai-custom-model'); if (el) el.style.display = on ? '' : 'none'; }

function _addCustomOption(id) {
  const msel = $('ai-model');
  if (![...msel.options].some(o => o.value === id)) msel.insertBefore(new Option(id, id), msel.querySelector(`option[value="${CUSTOM}"]`));
  msel.value = id; _showCustomModel(false);
}

function _renderConfig() {
  const p = _provider(), c = _cfg();
  const msel = $('ai-model');
  const list = _models(p);
  const current = _currentModel();
  msel.innerHTML = list.map(m => `<option value="${_esc(m.id)}">${_esc(m.label)}${m.note ? ' — ' + _esc(m.note) : ''}</option>`).join('')
                 + `<option value="${CUSTOM}">Other model id…</option>`;
  if (current && !list.some(m => m.id === current)) msel.insertBefore(new Option(current, current), msel.querySelector(`option[value="${CUSTOM}"]`));
  msel.value = current || CUSTOM;
  _showCustomModel(!current);

  const base = $('ai-base-url');
  base.style.display = p.editableUrl ? '' : 'none';
  if (p.editableUrl) base.value = c.baseUrl[p.id] || p.baseUrl;

  $('apikey-input').placeholder = `Paste ${p.name} API key…${p.keyHint ? ' (' + p.keyHint + ')' : ''}`;
  $('ai-key-help').innerHTML = (p.keyUrl ? `Get a key at <a href="${p.keyUrl}" target="_blank" rel="noopener" style="color:var(--accent)">${new URL(p.keyUrl).host}</a>. ` : '')
    + 'Sent only to ' + _esc(p.name) + '. ' + (getSecret(_keyName(p)) ? '<a href="#" id="ai-forget-key" style="color:var(--accent)">Remove saved key</a>' : '');
  $('ai-forget-key')?.addEventListener('click', e => { e.preventDefault(); removeSecret(_keyName(p)); checkApiKey(); _renderConfig(); });
  checkApiKey();
}

export function toggleAI() {
  $('ai-sidebar')?.classList.toggle('open');
  checkApiKey();
}

export function checkApiKey() {
  const ctr = $('apikey-container'); if (!ctr) return;
  const p = _provider();
  ctr.classList.toggle('visible', _needsKey(p) && !getSecret(_keyName(p)));
}

export function saveApiKey() {
  const input = $('apikey-input'); const p = _provider();
  const v = input?.value.trim();
  if (!v) return;
  setSecret(_keyName(p), v); input.value = '';
  _renderConfig();
  addAiMessage('bot', `${p.name} key saved. Pick a model and ask away.`);
}

export function newChat() {
  _history = [];
  const box = $('ai-chat-box'); if (box) box.innerHTML = '';
  addAiMessage('bot', 'New chat started.');
}

export async function refreshModels() {
  const p = _provider(); const key = getSecret(_keyName(p)) || '';
  if (_needsKey(p) && !key && p.id !== 'openrouter') { addAiMessage('bot', `Enter your ${p.name} key first, then refresh.`, true); $('apikey-container')?.classList.add('visible'); return; }
  const btn = $('ai-refresh-models'); btn?.setAttribute('disabled', '');
  try {
    const list = await p.listModels({ key, baseUrl: _cfg().baseUrl[p.id] });
    _fetched[p.id] = list;
    _renderConfig();
    addAiMessage('bot', `Found ${list.length} models for ${p.name}.`);
  } catch (e) {
    addAiMessage('bot', `Could not load the model list: ${e.message}`, true);
  } finally { btn?.removeAttribute('disabled'); }
}

// ── Messages ────────────────────────────────────────────────────────────────
const _esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Removes anything executable from rendered Markdown (model replies can contain raw HTML). */
export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,iframe,frame,object,embed,link,meta,base,form,svg,math').forEach(n => n.remove());
  doc.body.querySelectorAll('*').forEach(el => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
      if (n.startsWith('on') || n === 'srcdoc' || n === 'style' || ((n === 'href' || n === 'src' || n === 'xlink:href' || n === 'formaction') && /^(javascript|data|vbscript):/.test(v.replace(/\s/g, '')))) el.removeAttribute(a.name);
    }
    if (el.tagName === 'A') { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); }
  });
  return doc.body.innerHTML;
}

export function addAiMessage(role, text, isError = false) {
  const box = $('ai-chat-box'); if (!box) return;
  const div = document.createElement('div');
  div.className = `ai-msg ${role}${isError ? ' error' : ''}`;
  box.appendChild(div);
  if (role === 'user' || isError) { div.textContent = text; box.scrollTop = box.scrollHeight; return; }
  const render = () => {
    div.innerHTML = sanitizeHtml(window.marked.parse(text));
    div.querySelectorAll('pre').forEach(pre => {
      const codeEl = pre.querySelector('code');
      const rawCode = codeEl ? codeEl.innerText : pre.innerText;
      const wrapper = document.createElement('div'); wrapper.className = 'code-block-wrapper';
      const header = document.createElement('div'); header.className = 'code-block-header';
      header.innerHTML = '<span>Code</span><div class="code-block-actions"><button class="insert-btn">Insert</button><button class="replace-btn">Replace</button></div>';
      header.querySelector('.insert-btn').onclick = () => { S.cmEditor?.replaceRange(rawCode, S.cmEditor.getCursor()); S.cmEditor?.focus(); };
      header.querySelector('.replace-btn').onclick = () => { S.cmEditor?.setValue(rawCode); S.cmEditor?.focus(); };
      const content = document.createElement('div'); content.className = 'code-block-content';
      pre.parentNode.insertBefore(wrapper, pre);
      content.appendChild(pre); wrapper.appendChild(header); wrapper.appendChild(content);
    });
    box.scrollTop = box.scrollHeight;
  };
  if (window.marked) render();
  else { div.textContent = text; loadMarked().then(render).catch(() => {}); }
  box.scrollTop = box.scrollHeight;
}

function _buildContext(prompt) {
  let extra = '';
  for (const m of prompt.matchAll(/@([\w./-]+)/g)) {
    const f = S.fileSystem[m[1]];
    if (f?.content) extra += `\n--- Included: ${m[1]} ---\n\`\`\`\n${f.content}\n\`\`\`\n`;
  }
  let ctx = `Current File: ${S.activeFile}\nCode:\n\`\`\`\n${S.cmEditor?.getValue() ?? ''}\n\`\`\``;
  const sel = S.cmEditor?.getSelection();
  if (sel) ctx += `\nSelected:\n\`\`\`\n${sel}\n\`\`\``;
  return ctx + extra + `\nUser Request: ${prompt}`;
}

export async function sendAI() {
  const input = $('ai-user-input'); const prompt = input?.value.trim();
  if (!prompt || _busy) return;
  const p = _provider(); const key = getSecret(_keyName(p)) || '';
  const model = _currentModel();

  if (_needsKey(p) && !key) { $('apikey-container')?.classList.add('visible'); addAiMessage('bot', `Add your ${p.name} API key first.`, true); return; }
  if (!model) { addAiMessage('bot', 'Pick a model, or type a model id under “Other model id…”.', true); return; }

  addAiMessage('user', prompt);
  input.value = '';
  _busy = true;
  const loading = document.createElement('div');
  loading.className = 'ai-msg bot'; loading.textContent = `Thinking… (${model})`;
  $('ai-chat-box')?.appendChild(loading);

  try {
    let past = _history.slice(-MAX_TURNS * 2);
    while (past.length && past[0].role !== 'user') past = past.slice(1);   // providers require the first turn to be the user's
    const text = await p.chat({
      key, model, system: SYSTEM_PROMPT, baseUrl: _cfg().baseUrl[p.id],
      messages: [...past, { role: 'user', content: _buildContext(prompt) }],
    });
    loading.remove();
    if (!text) { addAiMessage('bot', 'The model returned an empty reply.', true); return; }
    _history.push({ role: 'user', content: prompt }, { role: 'assistant', content: text });
    addAiMessage('bot', text);
  } catch (e) {
    loading.remove();
    let msg = e.message || String(e);
    if (e instanceof TypeError) msg = `Could not reach ${p.name} (${msg}). Check your connection${p.editableUrl ? ', the base URL and that the server allows requests from this site (CORS)' : ' and any ad-blocker'}.`;
    else if (e.status === 401 || e.status === 403) msg += '  — check that the key is correct and has access to this model.';
    else if (e.status === 404) msg += '  — this model id may not exist for your account. Try “Refresh models”.';
    addAiMessage('bot', 'Error: ' + msg, true);
  } finally { _busy = false; }
}
