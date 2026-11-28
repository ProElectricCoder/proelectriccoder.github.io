/**
 * ai-providers.js — the AI services the assistant can talk to.
 *
 * Every provider is called straight from the browser with the user's own key (the key never goes
 * through any DeepBlue server). Each provider has:
 *   models        built-in list, newest first (the first one is the default)
 *   listModels()  fetches the live list from the provider so new models appear without a code change
 *   chat()        sends the conversation and returns the reply text
 *
 * Providers that speak the OpenAI "chat completions" protocol share one adapter; add another by
 * adding one entry to OPENAI_COMPATIBLE. Their built-in model list is empty on purpose: use
 * "Refresh models" once a key is entered, or type a model id.
 */

const M = (id, label, note = '') => ({ id, label: label || id, note });

async function _json(res) {
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok) {
    const msg = body?.error?.message || body?.error || body?.message || res.statusText || 'request failed';
    const e = new Error(`${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    e.status = res.status; throw e;
  }
  return body;
}

// ── Google Gemini ────────────────────────────────────────────────────────────
const gemini = {
  id: 'gemini', name: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza…',
  models: [
    M('gemini-4-argon',        'Gemini 4 Argon',        'flagship reasoning'),
    M('gemini-3.8-flash',      'Gemini 3.8 Flash',      'fast, strong at coding'),
    M('gemini-3.6-flash',      'Gemini 3.6 Flash'),
    M('gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 'cheapest'),
    M('gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite'),
  ],
  async listModels({ key }) {
    const body = await _json(await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } }));
    return (body.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && !/image|tts|live|transcribe|embed|veo|imagen|omni|banana/i.test(m.name))
      .map(m => M(m.name.replace(/^models\//, ''), m.displayName));
  },
  async chat({ key, model, system, messages }) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },   // header, not ?key=, so the key never appears in a URL
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      }),
    });
    const body = await _json(res);
    const text = (body.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    return text || (body.promptFeedback?.blockReason ? `Blocked by the provider: ${body.promptFeedback.blockReason}` : '');
  },
};

// ── Anthropic Claude ─────────────────────────────────────────────────────────
const anthropic = {
  id: 'anthropic', name: 'Anthropic Claude', keyUrl: 'https://platform.claude.com/settings/keys', keyHint: 'sk-ant-…',
  models: [
    M('claude-opus-5-5',   'Claude Opus 5.5',   'long-running coding and agents'),
    M('claude-sonnet-5-5', 'Claude Sonnet 5.5', 'speed and intelligence'),
    M('claude-haiku-5-5',  'Claude Haiku 5.5',  'fastest, cheapest'),
    M('claude-fable-5-2',  'Claude Fable 5.2',  'demanding reasoning'),
  ],
  _headers: key => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'Content-Type': 'application/json' }),
  async listModels({ key }) {
    const body = await _json(await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: this._headers(key) }));
    return (body.data || []).map(m => M(m.id, m.display_name));
  },
  async chat({ key, model, system, messages }) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: this._headers(key),
      body: JSON.stringify({ model, max_tokens: 16000, system, messages }),
    });
    const body = await _json(res);
    return (body.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  },
};

// ── OpenAI (Responses API) ───────────────────────────────────────────────────
const openai = {
  id: 'openai', name: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…',
  models: [
    M('gpt-6.2-astra', 'GPT-6.2 Astra', 'most capable, complex reasoning and coding'),
    M('gpt-6.2-sol',   'GPT-6.2 Sol',   'general purpose, everyday coding'),
    M('gpt-6.1-terra', 'GPT-6.1 Terra', 'fast and efficient'),
    M('gpt-6-luna',    'GPT-6 Luna',    'most efficient, high volume'),
  ],
  async listModels({ key }) {
    const body = await _json(await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }));
    return (body.data || []).map(m => m.id)
      .filter(id => /^(gpt|o\d|chatgpt)/i.test(id) && !/image|audio|realtime|tts|transcribe|embedding|moderation|search|whisper|dall/i.test(id))
      .sort().reverse().map(id => M(id));
  },
  async chat({ key, model, system, messages }) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, instructions: system, input: messages.map(m => ({ role: m.role, content: m.content })) }),
    });
    const body = await _json(res);
    if (typeof body.output_text === 'string') return body.output_text;
    return (body.output || []).flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
  },
};

// ── OpenAI-compatible services (chat completions) ───────────────────────────
function openAICompatible({ id, name, baseUrl, keyUrl, keyHint, needsKey = true, editableUrl = false, listNeedsKey = true, models = [] }) {
  return {
    id, name, keyUrl, keyHint, needsKey, editableUrl, baseUrl, models,
    _base(opts) { return (editableUrl ? (opts.baseUrl || baseUrl) : baseUrl).replace(/\/+$/, ''); },
    _auth(key) { return key ? { Authorization: `Bearer ${key}` } : {}; },
    async listModels(opts) {
      const body = await _json(await fetch(`${this._base(opts)}/models`, { headers: this._auth(opts.key) }));
      return (body.data || body.models || []).map(m => M(m.id || m.name, m.name && m.id ? m.name : m.id));
    },
    async chat(opts) {
      const { key, model, system, messages } = opts;
      const res = await fetch(`${this._base(opts)}/chat/completions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...this._auth(key) },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, ...messages] }),
      });
      const body = await _json(res);
      return body.choices?.[0]?.message?.content || '';
    },
  };
}

const OPENAI_COMPATIBLE = [
  { id: 'openrouter', name: 'OpenRouter (any model)', baseUrl: 'https://openrouter.ai/api/v1',   keyUrl: 'https://openrouter.ai/keys',            keyHint: 'sk-or-…' },
  { id: 'mistral',    name: 'Mistral',                baseUrl: 'https://api.mistral.ai/v1',       keyUrl: 'https://console.mistral.ai/api-keys',   keyHint: '' },
  { id: 'groq',       name: 'Groq',                   baseUrl: 'https://api.groq.com/openai/v1',  keyUrl: 'https://console.groq.com/keys',         keyHint: 'gsk_…' },
  { id: 'xai',        name: 'xAI Grok',               baseUrl: 'https://api.x.ai/v1',             keyUrl: 'https://console.x.ai',                  keyHint: 'xai-…' },
  { id: 'deepseek',   name: 'DeepSeek',               baseUrl: 'https://api.deepseek.com/v1',     keyUrl: 'https://platform.deepseek.com/api_keys', keyHint: 'sk-…' },
  { id: 'together',   name: 'Together AI',            baseUrl: 'https://api.together.xyz/v1',     keyUrl: 'https://api.together.ai/settings/api-keys', keyHint: '' },
  { id: 'custom',     name: 'Custom / local (OpenAI-compatible)', baseUrl: 'http://localhost:11434/v1', keyUrl: '', keyHint: 'optional', needsKey: false, editableUrl: true },
].map(openAICompatible);

export const PROVIDERS = Object.fromEntries([gemini, anthropic, openai, ...OPENAI_COMPATIBLE].map(p => [p.id, p]));
export const DEFAULT_PROVIDER = 'gemini';
