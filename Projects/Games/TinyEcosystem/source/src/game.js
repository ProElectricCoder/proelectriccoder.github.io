/* ===== Tiny Ecosystem: game (interface, scene, sound, goals) ===== */
(function () {
  'use strict';
  var SAVE_KEY = 'tinyEcosystem.v1', SET_KEY = 'tinyEcosystem.settings';
  var st = newState();
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var reduceOS = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var S = { sound: true, vol: 0.6, amb: true, motion: !reduceOS, haptics: true };
  var titleOn = true;

  /* ---------- utilities ---------- */
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  var SUF = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  function fmt(n) {
    if (!isFinite(n)) return '\u221e';
    if (n < 0) return '-' + fmt(-n);
    if (n < 0.001) return '0';
    if (n < 10) return String(parseFloat(n.toPrecision(3)));
    if (n < 1000) return n.toFixed(0);
    var e = Math.floor(Math.log10(n) / 3), m = n / Math.pow(1000, e);
    if (m >= 999.5) { e++; m = 1; }
    if (e >= SUF.length) return n.toExponential(2).replace('e+', 'e');
    return (m < 10 ? m.toFixed(2) : m < 100 ? m.toFixed(1) : m.toFixed(0)) + SUF[e];
  }
  function fmtTime(s) {
    s = Math.floor(s); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h ? h + 'h ' + m + 'm' : m + 'm ' + (s % 60) + 's';
  }

  /* ---------- settings ---------- */
  function loadSettings() {
    try {
      var o = JSON.parse(localStorage.getItem(SET_KEY) || 'null');
      if (o) {
        if (typeof o.sound === 'boolean') S.sound = o.sound;
        if (typeof o.vol === 'number') S.vol = clamp(o.vol, 0, 1);
        if (typeof o.amb === 'boolean') S.amb = o.amb;
        if (typeof o.motion === 'boolean') S.motion = o.motion;
        if (typeof o.haptics === 'boolean') S.haptics = o.haptics;
      }
    } catch (e) {}
  }
  function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(S)); } catch (e) {} }

  function buzz(ms) { if (S.haptics && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} } }

  /* ---------- sound (all synthesized) ---------- */
  var Snd = {
    ctx: null, master: null, ambGain: null,
    init: function () {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      try {
        var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
        this.ctx = new C(); this.master = this.ctx.createGain(); this.master.gain.value = S.sound ? S.vol : 0;
        this.master.connect(this.ctx.destination); this.startAmb();
      } catch (e) { this.ctx = null; }
    },
    apply: function () {
      if (!this.ctx) return;
      this.master.gain.setTargetAtTime(S.sound ? S.vol : 0, this.ctx.currentTime, 0.05);
      this.ambGain.gain.setTargetAtTime(S.amb ? 0.35 : 0, this.ctx.currentTime, 0.2);
    },
    startAmb: function () {
      var c = this.ctx, len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0), last = 0;
      for (var i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 2.2; }
      var src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
      this.ambGain = c.createGain(); this.ambGain.gain.value = S.amb ? 0.35 : 0;
      src.connect(lp); lp.connect(this.ambGain); this.ambGain.connect(this.master); src.start();
      var self = this;
      setInterval(function () { if (S.amb && S.sound && !document.hidden && Math.random() < 0.55) self.tone(rnd(420, 900), 0.14, 'sine', 0.045, 0.45); }, 2300);
    },
    tone: function (f, d, type, g, slide, delay) {
      if (!this.ctx || !S.sound) return;
      var c = this.ctx, t = c.currentTime + (delay || 0), o = c.createOscillator(), v = c.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
      v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g || 0.15, t + 0.012); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(v); v.connect(this.master); o.start(t); o.stop(t + d + 0.03);
    },
    stir: function (combo) { var f = 360 + Math.min(combo, 14) * 38; this.tone(f, 0.17, 'sine', 0.2, 1.7); this.tone(f * 1.5, 0.1, 'triangle', 0.05, 1.2, 0.025); },
    tick: function () { this.tone(520, 0.05, 'triangle', 0.06, 1.1); },
    buy: function () { this.tone(660, 0.09, 'square', 0.06); this.tone(990, 0.13, 'square', 0.05, 1, 0.07); },
    nope: function () { this.tone(180, 0.14, 'sawtooth', 0.06, 0.7); },
    unlock: function () { var s = this; [523, 659, 784, 1046, 1319].forEach(function (f, i) { s.tone(f, 0.28, 'triangle', 0.14, 1, i * 0.09); }); },
    goal: function () { var s = this; [784, 988, 1175].forEach(function (f, i) { s.tone(f, 0.2, 'triangle', 0.12, 1, i * 0.08); }); },
    trophy: function () { var s = this; [659, 880, 1109, 1319].forEach(function (f, i) { s.tone(f, 0.3, 'sine', 0.13, 1, i * 0.07); }); },
    firefly: function () { this.tone(900, 0.25, 'sine', 0.14, 2.2); this.tone(1350, 0.3, 'sine', 0.08, 1.6, 0.06); },
    event: function () { this.tone(330, 0.5, 'sine', 0.1, 0.6); this.tone(495, 0.5, 'sine', 0.07, 0.6, 0.08); },
    evolve: function () { var s = this; for (var i = 0; i < 8; i++) s.tone(200 * Math.pow(1.19, i), 0.35, 'sawtooth', 0.06, 1.05, i * 0.07); s.tone(1568, 0.7, 'sine', 0.12, 1, 0.6); }
  };

  /* ---------- saving ---------- */
  function sanitize(o) {
    var base = newState(), k, i;
    if (!o || typeof o !== 'object') return base;
    ['bio', 'earned', 'earnedAll', 'ep', 'evolutions', 'time', 'timeAll', 'saved', 'clicks', 'fireflies', 'bestInc', 'stableT', 'obj', 'buffT', 'buffMult', 'eventT', 'cool', 'snails', 'snailMode', 'S', 'pike', 'pikeMode', 'fullT', 'dayLast', 'streak', 'dgDay', 'dgBase', 'dgNeed', 'dgDone', 'adAt', 'land'].forEach(function (key) {
      if (typeof o[key] === 'number' && isFinite(o[key]) && o[key] >= 0) base[key] = o[key];
    });
    base.timeAll = Math.max(base.timeAll, base.time);
    if (base.buffMult < 1) base.buffMult = 1;
    base.snails = base.snails ? 1 : 0; base.snailMode = base.snails ? clamp(Math.floor(base.snailMode), 0, 2) : 0;
    base.pike = base.pike ? 1 : 0; base.pikeMode = base.pike ? clamp(Math.floor(base.pikeMode), 0, 2) : 0;
    base.land = clamp(Math.floor(base.land), 0, NL);
    if (Array.isArray(o.L)) for (i = 0; i < NL; i++) { var lv = o.L[i]; base.L[i] = (typeof lv === 'number' && isFinite(lv) && lv >= 0) ? lv : 0; }
    if (typeof o.tiers === 'number') base.tiers = clamp(Math.floor(o.tiers), 1, NT);
    if (Array.isArray(o.N)) for (i = 0; i < NT; i++) { var v = o.N[i]; base.N[i] = (typeof v === 'number' && isFinite(v) && v >= 0) ? v : 0; }
    if (typeof o.event === 'string' && EVENTS[o.event]) base.event = o.event; else { base.event = ''; base.eventT = 0; }
    if (o.up) for (k in base.up) if (typeof o.up[k] === 'number' && o.up[k] >= 0) base.up[k] = Math.floor(o.up[k]);
    if (o.tr) for (k in base.tr) if (typeof o.tr[k] === 'number' && o.tr[k] >= 0) base.tr[k] = Math.floor(o.tr[k]);
    if (o.ach && typeof o.ach === 'object') for (k in o.ach) if (o.ach[k]) base.ach[k] = 1;
    if (o.ch && typeof o.ch === 'object') for (k in o.ch) if (o.ch[k]) base.ch[k] = 1;
    if (o.seen && typeof o.seen === 'object') for (k in o.seen) if (o.seen[k]) base.seen[k] = 1;
    return base;
  }
  function save() { st.saved = Date.now(); try { localStorage.setItem(SAVE_KEY, JSON.stringify(st)); } catch (e) {} }
  function readSave() { try { var s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function encode() { return btoa(unescape(encodeURIComponent(JSON.stringify(st)))); }
  function decode(s) { return JSON.parse(decodeURIComponent(escape(atob(s.trim())))); }

  /* ---------- icons ---------- */
  var P = {
    algae: '<path d="M10 43c-5-9 5-15 0-26M24 43c-6-12 6-19 0-33M38 43c-5-8 5-13 0-24" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/>',
    fleas: '<ellipse cx="24" cy="29" rx="11" ry="9"/><circle cx="24" cy="16" r="6"/><path d="M19 11l-6-7M29 11l6-7M15 38l-6 6M33 38l6 6M24 38v7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="21.5" cy="15" r="1.6" fill="#06222b"/><circle cx="26.5" cy="15" r="1.6" fill="#06222b"/>',
    minnow: '<path d="M5 24c8-13 24-13 30 0-6 13-22 13-30 0z"/><path d="M33 24l11-10v20z"/><circle cx="14" cy="21" r="2.3" fill="#06222b"/><path d="M22 14c3 6 3 14 0 20" fill="none" stroke="#06222b" stroke-opacity=".35" stroke-width="2"/>',
    snail: '<circle cx="22" cy="25" r="14"/><path d="M22 25a3 3 0 1 1 4-3 7 7 0 1 1-9-3" fill="none" stroke="#06222b" stroke-opacity=".55" stroke-width="3" stroke-linecap="round"/><path d="M4 40h35c5 0 7-4 7-12l-7 1c0 5-2 6-5 6H12c-4 0-7 2-8 5z"/><path d="M40 29l-2-12M45 29l2-12" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
    pike: '<path d="M2 25c8-5 17-9 25-8l8-1-1 4 4 1 9-10-2 13 2 13-9-9c-9 5-25 6-36-3z"/><path d="M26 31l5 8 4-9z"/><circle cx="12" cy="22" r="2.4" fill="#06222b"/><path d="M3 27l13 1" stroke="#06222b" stroke-width="2"/>',
    video: '<path d="M6 10h36v28H6zM20 17v14l12-7z" fill-rule="evenodd"/>',
    gift: '<path d="M6 17h36v9H6zM9 29h13v14H9zM26 29h13v14H26zM22 17h4v26h-4z"/><path d="M24 16c-4-10-15-9-12-3 1 3 7 3 12 3zm0 0c4-10 15-9 12-3-1 3-7 3-12 3z"/>',
    frog: '<ellipse cx="24" cy="30" rx="18" ry="12"/><circle cx="13" cy="17" r="8"/><circle cx="35" cy="17" r="8"/><circle cx="13" cy="16" r="3.4" fill="#06222b"/><circle cx="35" cy="16" r="3.4" fill="#06222b"/><path d="M15 33q9 6 18 0" fill="none" stroke="#06222b" stroke-opacity=".5" stroke-width="2.4" stroke-linecap="round"/>',
    heron: '<path d="M31 5c-8-1-12 6-8 12 4 6-5 9-5 18v9" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M32 5l13 3-13 4z"/><circle cx="30" cy="8" r="1.6" fill="#06222b"/><ellipse cx="17" cy="35" rx="8" ry="5" transform="rotate(-25 17 35)"/>',
    eagle: '<path d="M2 18c9-3 16 0 22 9 6-9 13-12 22-9-4 5-9 8-14 8-4 0-6 2-8 8-2-6-4-8-8-8-5 0-10-3-14-8z"/><circle cx="24" cy="26" r="3" fill="#06222b"/>',
    pond: '<path d="M4 16q5-6 10 0t10 0 10 0 10 0M4 27q5-6 10 0t10 0 10 0 10 0M4 38q5-6 10 0t10 0 10 0 10 0" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/>',
    evolve: '<path d="M24 3l5.5 13.5L44 18l-11 9.5 3.4 14.3L24 34l-12.4 7.8L15 27.5 4 18l14.5-1.5z"/>',
    chart: '<path d="M6 40V8M6 40h36M10 32l9-10 8 6 13-16" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>',
    soundOn: '<path d="M5 18h8l10-9v30l-10-9H5z"/><path d="M30 17q5 7 0 14M35 12q9 12 0 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/>',
    soundOff: '<path d="M5 18h8l10-9v30l-10-9H5z"/><path d="M31 18l12 12M43 18L31 30" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>',
    menu: '<path d="M8 13h32M8 24h32M8 35h32" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
    lock: '<rect x="10" y="21" width="28" height="22" rx="5"/><path d="M16 21v-6a8 8 0 0116 0v6" fill="none" stroke="currentColor" stroke-width="4.5"/>',
    close: '<path d="M11 11l26 26M37 11L11 37" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
    warn: '<path d="M24 4L2 42h44z"/><path d="M24 17v13" stroke="#3a0b0b" stroke-width="4.5" stroke-linecap="round"/><circle cx="24" cy="36" r="2.6" fill="#3a0b0b"/>',
    trophy: '<path d="M14 6h20v14a10 10 0 01-20 0z"/><path d="M14 10H6c0 8 3 12 9 13M34 10h8c0 8-3 12-9 13" fill="none" stroke="currentColor" stroke-width="3.6"/><path d="M20 30h8v8h6v5H14v-5h6z"/>',
    spark: '<path d="M24 3l4 15 15 4-15 4-4 15-4-15-15-4 15-4z"/>'
  };
  function ico(n) { return '<svg class="ico" viewBox="0 0 48 48" aria-hidden="true">' + P[n] + '</svg>'; }

  /* ---------- goals and trophies ---------- */
  var OBJ = [
    { t: 'Stir the pond 10 times', go: 'water', v: function () { return st.clicks; }, g: 10 },
    { t: 'Buy a Pond size upgrade', go: 'pond:pond', v: function () { return st.up.pond; }, g: 1, flag: 1 },
    { t: 'Introduce water fleas', go: 't1', v: function () { return st.tiers; }, g: 2, flag: 1 },
    { t: 'Earn 5K biomass', go: 'water', v: function () { return st.earnedAll; }, g: 5e3 },
    { t: 'Catch a firefly', go: 'firefly', v: function () { return st.fireflies; }, g: 1, flag: 1 },
    { t: 'Introduce minnows', go: 't2', v: function () { return st.tiers; }, g: 3, flag: 1 },
    { t: 'Keep every species alive for 1 minute', go: 'chart', v: function () { return Math.min(st.stableT, 60); }, g: 60, secs: 1 },
    { t: 'Earn 5M biomass', go: 'pond', v: function () { return st.earnedAll; }, g: 5e6 },
    { t: 'Introduce frogs', go: 't3', v: function () { return st.tiers; }, g: 4, flag: 1 },
    { t: 'Earn 5B biomass', go: 'pond', v: function () { return st.earnedAll; }, g: 5e9 },
    { t: 'Introduce herons', go: 't4', v: function () { return st.tiers; }, g: 5, flag: 1 },
    { t: 'Evolve the pond for the first time', go: 'evolve', v: function () { return st.evolutions; }, g: 1, flag: 1 },
    { t: 'Welcome the eagles', go: 't5', v: function () { return st.tiers; }, g: 6, flag: 1 },
    { t: 'Earn 1T biomass', go: 'pond', v: function () { return st.earnedAll; }, g: 1e12 },
    { t: 'Evolve 3 times', go: 'evolve', v: function () { return st.evolutions; }, g: 3 },
    { t: 'Earn 1Qa biomass', go: 'pond', v: function () { return st.earnedAll; }, g: 1e15 }
  ];
  var ACH = [
    { id: 'stir50', n: 'Ripples', d: 'Stir the pond 50 times', t: function () { return st.clicks >= 50; } },
    { id: 'stir1k', n: 'Water dancer', d: 'Stir the pond 1,000 times', t: function () { return st.clicks >= 1000; } },
    { id: 'fly1', n: 'First spark', d: 'Catch a firefly', t: function () { return st.fireflies >= 1; } },
    { id: 'fly15', n: 'Lantern keeper', d: 'Catch 15 fireflies', t: function () { return st.fireflies >= 15; } },
    { id: 'e3', n: 'Sprout', d: 'Earn 1K biomass in total', t: function () { return st.earnedAll >= 1e3; } },
    { id: 'e6', n: 'Bloom', d: 'Earn 1M biomass in total', t: function () { return st.earnedAll >= 1e6; } },
    { id: 'e9', n: 'Lagoon', d: 'Earn 1B biomass in total', t: function () { return st.earnedAll >= 1e9; } },
    { id: 'e12', n: 'Ocean', d: 'Earn 1T biomass in total', t: function () { return st.earnedAll >= 1e12; } },
    { id: 'e15', n: 'Planet', d: 'Earn 1Qa biomass in total', t: function () { return st.earnedAll >= 1e15; } },
    { id: 'chain', n: 'Full chain', d: 'Have five tiers living at once', t: function () { return st.tiers >= 5; } },
    { id: 'sky', n: 'Sky visitors', d: 'Welcome the eagles', t: function () { return st.tiers >= 6; } },
    { id: 'calm', n: 'In balance', d: 'Keep every species alive for 5 minutes', t: function () { return st.stableT >= 300; } },
    { id: 'maxed', n: 'Perfectionist', d: 'Max out one upgrade', t: function () { for (var k in UP) if (st.up[k] >= maxLevel(st, k)) return true; return false; } },
    { id: 'crowd', n: 'Crowded pond', d: 'Reach a million of any one species', t: function () { for (var i = 0; i < NT; i++) if (st.N[i] >= 1e6) return true; return false; } },
    { id: 'evo1', n: 'Evolved', d: 'Evolve the pond once', t: function () { return st.evolutions >= 1; } },
    { id: 'evo5', n: 'Many forms', d: 'Evolve five times', t: function () { return st.evolutions >= 5; } },
    { id: 'pike', n: 'Big fish', d: 'Let a pike into the pond', t: function () { return !!st.pike; } },
    { id: 'sit', n: 'Pond sitter', d: 'Play for one hour in total', t: function () { return st.timeAll >= 3600; } }
  ];

  // Challenges open after the first evolution, can be done in any order and pay evolution points.
  var CHAL = [
    { id: 'purist', n: 'No snails', d: 'Welcome the eagles in a run without buying snails', ep: 4, t: function () { return st.tiers >= 6 && !st.snails; } },
    { id: 'gentle', n: 'Quiet waters', d: 'After two evolutions, welcome the eagles without inviting a pike', ep: 4, t: function () { return st.evolutions >= 2 && st.tiers >= 6 && !st.pike; } },
    { id: 'shade', n: 'Shady pond', d: 'Welcome the eagles in a run without buying Sunlight', ep: 6, t: function () { return st.tiers >= 6 && !st.up.sun; } },
    { id: 'quick', n: 'Quick pond', d: 'Welcome the eagles within 5 minutes of a new run', ep: 6, t: function () { return st.tiers >= 6 && st.time <= 300; } },
    { id: 'full', n: 'Whole web', d: 'Keep all six species, snails and pike fed for 2 minutes', ep: 8, t: function () { return st.fullT >= 120; } },
    { id: 'vast', n: 'Deep waters', d: 'Earn 1Qi biomass in a single run', ep: 10, t: function () { return st.earned >= 1e18; } }
  ];
  function nextChallenge() { if (st.evolutions >= 1) for (var i = 0; i < CHAL.length; i++) if (!st.ch[CHAL[i].id]) return CHAL[i]; return null; }
  function checkChallenges() {
    if (st.evolutions < 1) return;
    CHAL.forEach(function (c) {
      if (!st.ch[c.id] && c.t()) { st.ch[c.id] = 1; st.ep += c.ep; toast('Challenge complete: ' + c.n, '+' + c.ep + ' evolution points', 'evolve', 6000); Snd.goal(); buzz([20, 30, 40]); save(); }
    });
  }

  // The journal records everything the player has met.
  var JOURNAL = [
    { id: 'algae', n: 'Algae', i: 'algae', d: 'Simple living things that turn sunlight into food. Much of pond life depends on them.', t: function () { return true; } },
    { id: 'fleas', n: 'Water fleas', i: 'fleas', d: 'Not really fleas: they are tiny relatives of shrimp that row with their antennae.', t: function () { return st.tiers > 1; } },
    { id: 'minnow', n: 'Minnows', i: 'minnow', d: 'Small schooling fish. Swimming together makes each one harder to catch.', t: function () { return st.tiers > 2; } },
    { id: 'frog', n: 'Frogs', i: 'frog', d: 'They swallow prey whole, and pull their eyes down to help push it along.', t: function () { return st.tiers > 3; } },
    { id: 'heron', n: 'Herons', i: 'heron', d: 'They stand very still, then strike with a neck folded into an S.', t: function () { return st.tiers > 4; } },
    { id: 'eagle', n: 'Eagles', i: 'eagle', d: 'Sharp-eyed hunters. Fish eagles snatch their catch with their talons.', t: function () { return st.tiers > 5; } },
    { id: 'snail', n: 'Pond snails', i: 'frog', d: 'They scrape up algae with a ribbon of tiny teeth called a radula.', t: function () { return !!st.snails; } },
    { id: 'pike', n: 'Pike', i: 'minnow', d: 'An ambush hunter whose mottled green sides hide it among water plants.', t: function () { return !!st.pike; } },
    { id: 'bloom', n: 'Algae bloom', i: 'algae', d: 'With warmth, light and nutrients, algae can multiply very fast.', t: function () { return st.event === 'bloom'; } },
    { id: 'rain', n: 'Spring rain', i: 'pond', d: 'Rain tops up a pond and washes in nutrients from the land around it.', t: function () { return st.event === 'rain'; } },
    { id: 'drought', n: 'Hot day', i: 'warn', d: 'Warm water holds less oxygen, and shallow ponds shrink.', t: function () { return st.event === 'drought'; } },
    { id: 'firefly', n: 'Firefly', i: 'spark', d: 'A beetle, not a fly. It makes its light with a chemical reaction.', t: function () { return st.fireflies >= 1; } },
    { id: 'catfish', n: 'Catfish', i: 'minnow', d: 'Its whiskers can taste and feel, which helps it hunt in murky water.', t: function () { return false; } },
    { id: 'eel', n: 'Eel', i: 'minnow', d: 'European eels leave fresh water and swim all the way to the Sargasso Sea to breed.', t: function () { return false; } },
    { id: 'carp', n: 'Golden carp', i: 'minnow', d: 'People bred goldfish and koi from carp-family fish for their bright colours.', t: function () { return false; } },
    { id: 'evolve', n: 'Evolution', i: 'evolve', d: 'Over generations, the traits that help living things breed become more common.', t: function () { return st.evolutions >= 1; } }
  ];
  function checkJournal(quiet) {
    JOURNAL.forEach(function (j) {
      if (!st.seen[j.id] && j.t()) { st.seen[j.id] = 1; if (!quiet) $('#bMenu').classList.add('fresh'); }
    });
  }
  // Saves from before the journal: fill in what the player has clearly already met.
  function backfillJournal() {
    if (st.evolutions >= 1) ['fleas', 'minnow', 'frog', 'heron'].forEach(function (id) { st.seen[id] = 1; });
    if (st.ach.sky) st.seen.eagle = 1;
    checkJournal(true);
  }

  /* ---------- state helpers ---------- */
  function currentIncome() { var p = derive(st); return incomeOf(p, st.N, st.S) + landIncome(st, p.income); }
  function addBio(x) { st.bio += x; st.earned += x; st.earnedAll += x; }
  var toastQ = 0;
  // Phones have little room: while a panel is open, show one notice, over the top bar.
  function placeToasts() {
    var host = $('#toasts'), stk = $('#stack'), mobL = window.matchMedia('(max-width:900px) and (min-height:521px)').matches;
    if (mobL) {
      if (host.parentNode === stk) $('#hud').insertBefore(host, stk);
      host.style.top = (activeSheet ? $('.bar').getBoundingClientRect().top : stk.getBoundingClientRect().bottom + 8) + 'px';
    } else { if (host.parentNode !== stk) stk.appendChild(host); host.style.top = ''; }
    while (host.children.length > (window.innerHeight < 700 || (mobL && activeSheet) ? 1 : 2)) host.firstChild.remove();
  }
  function toast(title, text, icon, ms) {
    var t = el('div', 'toast', ico(icon || 'spark') + '<div><div>' + title + '</div>' + (text ? '<div style="font-weight:400;font-size:12.5px;color:var(--dim)">' + text + '</div>' : '') + '</div>');
    var host = $('#toasts'); host.appendChild(t);
    placeToasts();
    setTimeout(function () { t.remove(); }, ms || 3400);
  }

  /* ---------- HUD ---------- */
  var refs = { tok: [], side: {}, pane: {}, ups: {}, traits: {}, flags: {} };
  var warnGo = null, activeSheet = null, rates = [0, 0, 0, 0, 0, 0], snapN = null, snapT = 0, hist = [];
  function resetHist() { hist = []; for (var i = 0; i < NT; i++) hist.push([]); snapN = null; }
  resetHist();
  var KIND_NAME = { eff: 'Better digestion', vit: 'Longer lives', shel: 'Hiding places' };

  /* ---------- play time: a random number and the seconds played, so the maker can see how long people stay ---------- */
  var PLAY_URL = 'https://proelectriccoder.pages.dev/api/playtime';
  var PLAY_PLACE = /(\.itch\.zone|\.itch\.io|hwcdn\.net)$/.test(location.hostname) ? 'itch' : /(^|\.)proelectriccoder\.pages\.dev$/.test(location.hostname) ? 'website' : '';
  function initPlayTime() {
    if (!PLAY_PLACE || !navigator.sendBeacon) return;
    var id = '';
    try { id = localStorage.getItem('tinyEco.player') || ''; } catch (e) { /* blocked: a new number each visit */ }
    if (!id) {
      id = window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return (Math.random() * 16 | 0).toString(16); });
      try { localStorage.setItem('tinyEco.player', id); } catch (e) { /* as above */ }
    }
    var secs = 0, first = true, at = Date.now(), touched = Date.now();
    function count() {
      var now = Date.now(), dt = (now - at) / 1000; at = now;
      // only time with the game on screen and a tap or key in the last 5 minutes
      if (!document.hidden && dt < 3 && now - touched < 300000) secs += dt;
    }
    function send() {
      var n = Math.round(secs); if (!n && !first) return;
      try { navigator.sendBeacon(PLAY_URL, JSON.stringify({ game: 'tiny-ecosystem', place: PLAY_PLACE, player: id, secs: n, visit: first })); } catch (e) { return; }
      secs -= n; first = false;
    }
    ['pointerdown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, function () { touched = Date.now(); }, true); });
    setInterval(function () { count(); if (secs >= (first ? 5 : 30)) send(); }, 1000);
    document.addEventListener('visibilitychange', function () { if (document.hidden) { send(); } at = Date.now(); });
    window.addEventListener('pagehide', send);
  }

  /* ---------- reward ads: only in the CrazyGames build, where their SDK is loaded ---------- */
  var AD_GAP = 300000;   // one free upgrade every 5 minutes
  var AD_REACH = 300;    // only for upgrades less than 5 minutes of income away
  var Ads = { ready: false, busy: false, quietUntil: 0 };
  function initAds() {
    var sdk = window.CrazyGames && window.CrazyGames.SDK;
    if (!sdk || !sdk.init) return;
    Promise.resolve(sdk.init()).then(function () { Ads.ready = sdk.environment !== 'disabled'; }).catch(function () {});
  }
  function adOffer(cost, income) {
    var now = Date.now();
    return Ads.ready && now >= Ads.quietUntil && Math.abs(now - st.adAt) >= AD_GAP && st.bio < cost && income > 0 && cost - st.bio <= income * AD_REACH;
  }
  function rewardedAd(reward) {
    if (Ads.busy) return;
    Ads.busy = true; $('#adVeil').hidden = false;
    var done = false, guard = setTimeout(function () { finish(false); }, 90000);
    function finish(ok) {
      if (done) return; done = true; clearTimeout(guard);
      Ads.busy = false; $('#adVeil').hidden = true; last = Date.now(); Snd.apply();
      if (ok) { st.adAt = Date.now(); reward(); save(); }
      else { Ads.quietUntil = Date.now() + 60000; toast('No ad right now', 'Nothing was used up. Try again later.', 'warn'); }
      refresh();
    }
    try {
      window.CrazyGames.SDK.ad.requestAd('rewarded', {
        adStarted: function () { if (Snd.ctx) Snd.master.gain.value = 0; },
        adFinished: function () { finish(true); },
        adError: function () { finish(false); }
      });
    } catch (e) { finish(false); }
  }

  function buildUpRow(host, id) {
    var u = UP[id];
    var name = u.kind ? (u.kind === 'shel' && u.tier === 0 ? 'Algae mats' : KIND_NAME[u.kind]) : u.name;
    var row = el('div', 'up', '<div class="up-main"><span class="up-name">' + name + '</span><span class="lv" data-r="lv"></span><p class="up-eff">' + u.verb + '</p><span class="pill" data-r="pill"></span></div><button class="gbtn buy" data-r="btn"></button>');
    host.appendChild(row);
    var r = { lv: $('[data-r=lv]', row), pill: $('[data-r=pill]', row), btn: $('[data-r=btn]', row), tier: u.tier };
    function purchase() {
      if (!buyUp(st, id)) return false;
      noteUp(id); Snd.buy(); buzz(12); bumpBank(); spark(window.innerWidth * 0.5, window.innerHeight * 0.55, 10, '#ffd04d'); refresh(); return true;
    }
    r.ad = el('button', 'gbtn ghost adbtn', ico('video') + '<span>Watch an ad: free upgrade</span>');
    r.ad.hidden = true; row.appendChild(r.ad);
    r.ad.addEventListener('click', function () {
      rewardedAd(function () { st.bio += upCost(id, st.up[id]); purchase(); });
    });
    var wait = 0, rep = 0, held = false;
    function stop() { clearTimeout(wait); clearInterval(rep); wait = rep = 0; }
    r.btn.addEventListener('pointerdown', function () {
      stop(); held = false;
      wait = setTimeout(function () { rep = setInterval(function () { if (purchase()) held = true; else stop(); }, 140); }, 350);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { r.btn.addEventListener(ev, stop); });
    window.addEventListener('pointerup', stop);
    r.btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    r.btn.addEventListener('click', function () { if (held) { held = false; return; } if (!purchase()) Snd.nope(); });
    r.row = row;
    refs.ups[id] = r;
  }

  var SIDES = [
    { key: 'snail', name: 'Snails', color: SNAIL.color, blurb: 'A side branch: they graze algae, and frogs eat them.' },
    { key: 'pike', name: 'Pike', color: '#8fbf6a', blurb: 'A side branch: a big hunter that takes minnows and frogs.' }
  ];
  function sidePane(body, d, card) {
    var pane = el('div', 'pane');
    pane.hidden = true;
    pane.innerHTML = '<div class="hero"><div class="medal" style="--tc:' + d.color + '">' + ico(d.key) + '</div><div><h3>' + d.name + '</h3><p>' + d.blurb + '</p></div></div>';
    pane.appendChild(card); body.appendChild(pane); refs.pane[d.key] = { pane: pane };
  }

  function buildHUD() {
    buildLand();
    var dock = $('#dock');
    TIERS.forEach(function (t, i) {
      var b = el('button', 'tok', '<span class="tok-i"></span><span class="tok-n num">0</span><span class="tok-s">Steady</span><span class="badge" hidden>!</span>');
      b.style.setProperty('--tc', t.color); b.setAttribute('aria-label', t.name);
      b.addEventListener('click', function () { Snd.tick(); toggleSheet('t' + i); });
      dock.appendChild(b);
      refs.tok.push({ b: b, i: $('.tok-i', b), n: $('.tok-n', b), s: $('.tok-s', b), badge: $('.badge', b), mode: '' });
    });
    SIDES.forEach(function (d, i) {
      var b = el('button', 'tok' + (i ? '' : ' side'), '<span class="tok-i">' + ico(d.key) + '</span><span class="tok-n num">0</span><span class="tok-s">New</span><span class="badge" hidden>!</span>');
      b.style.setProperty('--tc', d.color); b.setAttribute('aria-label', d.name); b.hidden = true;
      b.addEventListener('click', function () { Snd.tick(); toggleSheet(d.key); });
      dock.appendChild(b);
      refs.side[d.key] = { b: b, n: $('.tok-n', b), s: $('.tok-s', b), badge: $('.badge', b) };
    });
    $('#bPond').insertAdjacentHTML('afterbegin', ico('pond'));
    $('#bEvolve').insertAdjacentHTML('afterbegin', ico('evolve'));
    $('#bMenu').insertAdjacentHTML('afterbegin', ico('menu'));
    $('#shClose').innerHTML = ico('close');
    $('#menuClose').innerHTML = ico('close');
    $('#bPond').addEventListener('click', function () { Snd.tick(); toggleSheet('pond'); });
    $('#bEvolve').addEventListener('click', function () { Snd.tick(); toggleSheet('evolve'); });
    $('#bMenu').addEventListener('click', function () { openMenu(); });
    $('#shClose').addEventListener('click', function () { closeSheet(); });
    $('#warn').addEventListener('click', function () { if (warnGo) showRow(warnGo[0], warnGo[1]); });
    $('#goal').addEventListener('click', goGoal);
    $('#goal').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goGoal(); } });

    // panes in the drawer
    var body = $('#shBody');
    var legend = $('#legend');
    TIERS.forEach(function (t) { legend.appendChild(el('span', '', '<i style="background:' + t.color + '"></i>' + t.name)); });
    TIERS.forEach(function (t, i) {
      var pane = el('div', 'pane tier');
      pane.hidden = true;
      pane.innerHTML =
        '<div class="hero"><div class="medal" style="--tc:' + t.color + '">' + ico(t.id) + '</div><div><h3>' + t.name + '</h3><p>' + t.blurb + '</p></div>' +
        '<div class="pop"><b class="num" data-r="pop">0</b><span class="chip" data-r="status">Steady</span></div></div>' +
        '<div class="lockbox" data-r="lock"><p data-r="lockMsg"></p><button class="gbtn" data-r="unlock"></button></div>' +
        '<div class="pane" data-r="live"><dl class="stats"><div><dt>Each earns</dt><dd data-r="val"></dd></div><div><dt>Settles near</dt><dd data-r="eq"></dd></div><div><dt>Income share</dt><dd data-r="share"></dd></div></dl><div class="ups" data-r="ups"></div></div>';
      body.appendChild(pane);
      var q = function (s) { return $('[data-r=' + s + ']', pane); };
      var r = { pane: pane, pop: q('pop'), status: q('status'), lock: q('lock'), lockMsg: q('lockMsg'), unlock: q('unlock'), live: q('live'), val: q('val'), eq: q('eq'), share: q('share') };
      var ids = i === 0 ? ['shel0'] : (i === NT - 1 ? ['eff' + i, 'vit' + i] : ['eff' + i, 'vit' + i, 'shel' + i]);
      ids.forEach(function (id) { buildUpRow(q('ups'), id); });
      r.unlock.addEventListener('click', function () {
        if (unlockTier(st)) { queueJar(i, 2); Snd.unlock(); buzz([30, 40, 60]); toast(TIERS[i].name + ' have joined the pond!', TIERS[i].blurb, TIERS[i].id); if (i === 3) setTimeout(function () { toast('Snails are available', 'Tap the snail next to the other species.', 'frog'); }, 4000); celebrate(); refresh(); } else Snd.nope();
      });
      refs.pane['t' + i] = r;
    });
    // snail pane
    (function () {
    var card = el('div', 'snail-card', '<div class="up"><div class="up-main"><span class="up-name">In your pond</span><p class="up-eff" id="snailText"></p></div><button class="gbtn buy" id="snailBuy"></button></div><div class="seg" id="snailSeg" role="group" aria-label="How many snails"></div>');
    sidePane(body, SIDES[0], card);
    $('#snailBuy', card).addEventListener('click', function () {
      if (buySnails(st)) { queueJar(6, 2); Snd.unlock(); buzz([30, 40, 60]); toast('Snails have moved in!', 'Frogs eat them, and they eat algae. Choose how many to keep.', 'frog'); refresh(); } else Snd.nope();
    });
    SNAIL.modes.forEach(function (m, k) {
      var b = el('button', 'seg-b', '<b>' + m.name + '</b><small></small>'); b.type = 'button';
      b.addEventListener('click', function () { var was = st.snailMode; setSnails(st, k); if (k > was) queueJar(6, k === 2 ? 2 : 1); Snd.buy(); refresh(); });
      $('#snailSeg', card).appendChild(b);
    });
    })();
    // pond pane
    var pp = el('div', 'pane pond');
    pp.hidden = true;
    pp.innerHTML = '<div class="hero"><div class="medal" style="--tc:#58b4ff">' + ico('pond') + '</div><div><h3>The pond</h3><p>Everything lives off the algae. A bigger, sunnier pond lifts every tier at once.</p></div></div><div class="ups" id="pondUps"></div><dl class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div><dt>Algae capacity</dt><dd id="pK">0</dd></div><div><dt>Algae regrowth</dt><dd id="pR">0</dd></div></dl><div><div class="sec" style="margin-bottom:6px">Where income comes from</div><div class="share" id="shareBar"></div></div>';
    body.appendChild(pp); refs.pane.pond = { pane: pp };
    var pk = el('div', 'snail-card', '<div class="up"><div class="up-main"><span class="up-name">In your pond</span><p class="up-eff" id="pikeText"></p></div><button class="gbtn buy" id="pikeBuy"></button></div><div class="seg" id="pikeSeg" role="group" aria-label="How many pike"></div>');
    sidePane(body, SIDES[1], pk);
    $('#pikeBuy', pk).addEventListener('click', function () {
      if (buyPike(st)) { Snd.unlock(); buzz([30, 40, 60]); shake = Math.max(shake, 6); toast('A pike is lurking!', 'Visitors pay to see it, but it hunts minnows and frogs.', 'minnow'); celebrate(); refresh(); } else Snd.nope();
    });
    PIKE.modes.forEach(function (m, k) {
      var b = el('button', 'seg-b', '<b>' + m.name + '</b><small></small>'); b.type = 'button';
      b.addEventListener('click', function () { setPike(st, k); pikeCache = null; Snd.buy(); refresh(); });
      $('#pikeSeg', pk).appendChild(b);
    });
    buildUpRow($('#pondUps', pp), 'pond'); buildUpRow($('#pondUps', pp), 'sun');
    // daily pane
    var dp = el('div', 'pane');
    dp.hidden = true;
    dp.innerHTML = '<div class="hero"><div class="medal" style="--tc:#ffd04d">' + ico('gift') + '</div><div><h3>Daily gift</h3><p>Come back each day. The gift grows for seven days in a row.</p></div></div>' +
      '<div class="days" id="days">' + GIFT_MIN.map(function (x, i) { return '<span class="day">' + (i + 1) + '</span>'; }).join('') + '</div>' +
      '<div class="lockbox"><p id="giftNote"></p><button class="gbtn" id="giftBtn">Take the gift</button></div>' +
      '<div class="sec">Today\u2019s goal</div><div class="lockbox"><p><b id="dgName"></b></p><div class="meter"><i id="dgFill"></i></div><p id="dgState"></p></div>';
    body.appendChild(dp); refs.pane.daily = { pane: dp };
    $('#giftBtn', dp).addEventListener('click', claimGift);
    $('#daily').addEventListener('click', function () { Snd.tick(); toggleSheet('daily'); });
    // evolve pane
    var ep = el('div', 'pane');
    ep.hidden = true;
    ep.innerHTML = '<div class="hero"><div class="medal" style="--tc:#ffd04d">' + ico('evolve') + '</div><div><h3>Evolve</h3><p>Reset the pond for permanent traits. Evolving also lets eagles visit.</p></div></div>' +
      '<div class="lockbox"><div class="sec">Evolution points waiting</div><div class="evo-big num" id="evoGain">0</div><p id="evoNote"></p><button class="gbtn" id="evoBtn" disabled>Evolve the pond</button><p>Spare points <b class="num" id="evoSpare">0</b> &nbsp;\u00b7&nbsp; Evolutions <b class="num" id="evoCount">0</b></p></div>' +
      '<div class="sec">Permanent traits</div><div class="ups" id="traits"></div>';
    body.appendChild(ep); refs.pane.evolve = { pane: ep };
    TRAITS.forEach(function (t) {
      var row = el('div', 'up', '<div class="up-main"><span class="up-name">' + t.name + '</span><span class="lv" data-r="lv"></span><p class="up-eff">' + t.desc + '</p></div><button class="gbtn buy" data-r="btn"></button>');
      $('#traits', ep).appendChild(row);
      var r = { lv: $('[data-r=lv]', row), btn: $('[data-r=btn]', row) };
      r.btn.addEventListener('click', function () {
        var lvl = st.tr[t.id], c = traitCost(t.id, lvl);
        if (lvl >= t.max || st.ep < c) { Snd.nope(); return; }
        st.ep -= c; st.tr[t.id]++; Snd.buy(); refresh();
      });
      refs.traits[t.id] = r;
    });
    $('#evoBtn').addEventListener('click', function () {
      var g = evoGain(st);
      $('#cBody').textContent = 'You will gain ' + g + ' evolution point' + (g === 1 ? '' : 's') + ' and restart with a tiny pond. Traits and spare points stay. Biomass, upgrades and tiers reset.';
      $('#confirm').hidden = false; $('#cYes').focus();
    });
    $('#cNo').addEventListener('click', function () { $('#confirm').hidden = true; });
    $('#cYes').addEventListener('click', doEvolve);
  }

  function bumpBank() { var b = $('#bank'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }

  function openSheet(k) {
    activeSheet = k; var title = k === 'snail' ? 'Snails' : k === 'pike' ? 'Pike' : k === 'pond' ? 'The pond' : k === 'evolve' ? 'Evolve' : k === 'daily' ? 'Daily' : TIERS[+k.slice(1)].name;
    $('#shTitle').textContent = title; $('#sheet').hidden = false;
    for (var key in refs.pane) refs.pane[key].pane.hidden = key !== k;
    $('#shBody').scrollTop = 0;
    syncSel(); refresh(); placeToasts();
  }
  function closeSheet() { activeSheet = null; $('#sheet').hidden = true; syncSel(); placeToasts(); }
  function toggleSheet(k) { if (activeSheet === k) closeSheet(); else openSheet(k); }
  function syncSel() {
    refs.tok.forEach(function (r, i) { r.b.classList.toggle('sel', activeSheet === 't' + i); });
    for (var key in refs.side) refs.side[key].b.classList.toggle('sel', activeSheet === key);
    $('#bPond').classList.toggle('sel', activeSheet === 'pond');
    $('#bEvolve').classList.toggle('sel', activeSheet === 'evolve');
  }

  function etaText(s) { return s >= 86400 ? 'over a day away' : 'in ' + (s < 60 ? Math.ceil(s) + 's' : fmtTime(s)); }

  // Jump to a panel and point at one upgrade in it.
  function showRow(key, id) {
    openSheet(key);
    var row = id && refs.ups[id] && refs.ups[id].row;
    if (!row) return;
    row.classList.remove('hl'); void row.offsetWidth; row.classList.add('hl');
    var body = $('#shBody'); body.scrollTop += row.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
  }
  function upName(u) { return u.kind ? TIERS[u.tier].name + ': ' + (u.kind === 'shel' && u.tier === 0 ? 'algae mats' : KIND_NAME[u.kind].toLowerCase()) : u.name; }

  // The most useful single step against a starving tier: something affordable if there is one, otherwise the cheapest.
  function fixFor(eq) {
    var k, i;
    if (st.snails) for (i = 0; i < SNAIL.modes.length; i++) if (i !== st.snailMode && snailOutlook(st, i).top > eq.top) return { key: 'snail', text: 'keep ' + (i === 0 ? 'no' : SNAIL.modes[i].name.toLowerCase()) + ' snails (free)' };
    if (st.pike) for (i = st.pikeMode - 1; i >= 0; i--) {
      var keep = st.pikeMode; st.pikeMode = i; var e2 = equilibrium(derive(st), st.tiers); st.pikeMode = keep;
      if (e2.top > eq.top) return { key: 'pike', text: 'keep ' + (i === 0 ? 'no' : 'only one') + ' pike (free)' };
    }
    var best = null, bestScore = 0, cheap = null, cheapCost = Infinity;
    for (k = 0; k < UPGRADES.length; k++) {
      var u = UPGRADES[k];
      if (u.tier >= st.tiers || st.up[u.id] >= maxLevel(st, u.id)) continue;
      st.up[u.id]++; var e = equilibrium(derive(st), st.tiers); st.up[u.id]--;
      var score = e.top > eq.top || e.limit === null ? 100 : (e.limit === eq.limit && eq.margin > 0 ? Math.log(e.margin / eq.margin) : 0);
      if (!(score > 1e-6)) continue;
      var c = upCost(u.id, st.up[u.id]);
      if (c <= st.bio && score > bestScore) { best = u; bestScore = score; }
      if (c < cheapCost) { cheap = u; cheapCost = c; }
    }
    var pick = best || cheap;
    if (!pick) return null;
    return { key: pick.tier < 0 ? 'pond' : 't' + pick.tier, id: pick.id, text: upName(pick) + ' \u00b7 ' + fmt(upCost(pick.id, st.up[pick.id])) };
  }

  function pillFor(id) {
    var pv = preview(st, id);
    if (pv.top1 > pv.top0) return ['good', TIERS[pv.top1].name + ' could survive'];
    var ch = pv.before > 0 ? pv.after / pv.before - 1 : 0;
    if (ch >= 1) return ['good', '\u00d7' + (1 + ch).toFixed(2) + ' income'];
    if (ch > 0.005) return ['good', '+' + (ch * 100).toFixed(ch < 0.1 ? 1 : 0) + '% income'];
    if (ch < -0.005) return ['warn', (ch * 100).toFixed(1) + '% income'];
    if (pv.limit0 !== null && isFinite(pv.margin0) && pv.margin1 > pv.margin0 + 1e-9) return ['hint', 'Closer to feeding the hungry tier'];
    return ['', 'No change once settled'];
  }
  function limitText(limit, margin) {
    var pct = Math.max(0, Math.round(margin * 100));
    if (limit === 0) return { head: 'Algae are being grazed away', body: 'Regrowth covers only ' + pct + '% of the grazing. Add sunlight or algae mats, or keep fewer snails.' };
    var t = TIERS[limit];
    return { head: t.name + ' are starving', body: 'They catch only ' + pct + '% of the food they need. Raise their digestion or longevity, or add hiding places for ' + t.short + '.' };
  }

  function paintSnails(inc) {
    var owned = !!st.snails, buy = $('#snailBuy'), seg = $('#snailSeg'), txt = $('#snailText');
    buy.hidden = owned; seg.hidden = !owned;
    if (!owned) {
      buy.textContent = fmt(SNAIL.cost); buy.disabled = st.bio < SNAIL.cost;
      txt.textContent = 'A side branch: snails feed the frogs, but graze the same algae as the fleas.';
      return;
    }
    txt.textContent = fmt(st.S) + ' snails. Frogs eat better with more, but the algae must cope. Switching is free.';
    var now = snailOutlook(st, st.snailMode).income;
    Array.prototype.forEach.call(seg.children, function (b, k) {
      var on = k === st.snailMode, out = snailOutlook(st, k), sm = $('small', b), note = 'Current', cls = '';
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (!on) {
        if (out.top < st.tiers - 1) { note = TIERS[out.top + 1].name + ' starve'; cls = 'bad'; }
        else { var d = now > 0 ? Math.round((out.income / now - 1) * 100) : 100; note = (d >= 0 ? '+' : '') + fmt(d) + '% income'; cls = d > 0 ? 'good' : ''; }
      }
      sm.textContent = note; sm.className = cls;
    });
  }

  // Each forecast runs half an hour of pond life, so it is only redone when something changes or every few seconds.
  var pikeCache = null;
  function pikeForecast() {
    var key = [st.pikeMode, st.snailMode, st.tiers, st.evolutions].concat(UPGRADES.map(function (u) { return st.up[u.id]; })).join();
    if (!pikeCache || pikeCache.key !== key || clock - pikeCache.at > 4) pikeCache = { key: key, at: clock, out: PIKE.modes.map(function (m, k) { return pikeOutlook(st, k); }) };
    return pikeCache.out;
  }
  function paintPike() {
    var owned = !!st.pike, buy = $('#pikeBuy'), seg = $('#pikeSeg'), txt = $('#pikeText');
    buy.hidden = owned || !canPike(st); seg.hidden = !owned || st.tiers < 4;
    if (owned) {
      txt.textContent = st.tiers < 4 ? 'The pike is waiting for frogs to return.' : 'Visitors come to see it, so the whole pond earns more. Hiding places shelter minnows and frogs from it, and two pike need plenty. Switching is free.';
    } else if ((st.evolutions | 0) < PIKE.needEvo) {
      txt.textContent = 'A big hunter that draws visitors. It arrives after your second evolution.';
    } else if (st.tiers < 4) {
      txt.textContent = 'A big hunter that draws visitors. Introduce frogs first.';
    } else {
      txt.textContent = 'The whole pond earns more, but the pike hunts minnows and frogs.';
      buy.textContent = fmt(PIKE.cost); buy.disabled = st.bio < PIKE.cost;
    }
    if (seg.hidden) return;
    var out = pikeForecast(), now = out[st.pikeMode];
    Array.prototype.forEach.call(seg.children, function (b, k) {
      var on = k === st.pikeMode, o = out[k], sm = $('small', b), note = 'Current', cls = '';
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (!on) {
        if (o.top < now.top) { note = TIERS[o.top + 1].name + ' starve'; cls = 'bad'; }
        else { var d = now.income > 0 ? Math.round((o.income / now.income - 1) * 100) : 100; note = (d >= 0 ? '+' : '') + fmt(d) + '% income'; cls = d > 0 ? 'good' : ''; }
      }
      sm.textContent = note; sm.className = cls;
    });
  }

  // Snails appear in the row once frogs are around to eat them, the pike once it is old enough to visit.
  function paintSides(flags) {
    var show = { snail: !!st.snails || st.tiers >= 4, pike: !!st.pike || (st.evolutions | 0) >= PIKE.needEvo };
    SIDES.forEach(function (d) {
      var r = refs.side[d.key], owned = d.key === 'snail' ? !!st.snails : !!st.pike;
      r.b.hidden = !show[d.key];
      r.b.classList.toggle('next', !owned);
      r.b.classList.toggle('afford', !owned && !!flags[d.key]);
      r.n.textContent = owned ? fmt(d.key === 'snail' ? st.S : st.pikeMode) : fmt(d.key === 'snail' ? SNAIL.cost : PIKE.cost);
      r.s.textContent = owned ? 'Side' : 'New';
      r.badge.hidden = !flags[d.key]; r.badge.textContent = '+';
    });
    if (activeSheet && refs.side[activeSheet] && !show[activeSheet]) closeSheet();
  }

  function refresh() {
    var p = derive(st), inc = incomeOf(p, st.N, st.S) + landIncome(st, p.income), eq = equilibrium(p, st.tiers);
    if (inc > st.bestInc) st.bestInc = inc;
    $('#bio').textContent = fmt(st.bio);
    $('#inc').textContent = fmt(inc);

    // upgrade rows + affordability flags
    var flags = {};
    if (!st.snails && st.tiers >= 4 && st.bio >= SNAIL.cost) flags.snail = true;
    if (!st.pike && canPike(st) && st.bio >= PIKE.cost) flags.pike = true;
    if (activeSheet === 'pike') paintPike();
    if (activeSheet === 'snail') paintSnails(inc);
    paintSides(flags);
    paintLand();
    paintDaily();
    paintTip();
    Object.keys(refs.ups).forEach(function (id) {
      var u = UP[id], r = refs.ups[id];
      if (u.tier >= st.tiers) return;
      var lvl = st.up[id], mx = maxLevel(st, id), c = upCost(id, lvl), can = lvl < mx && st.bio >= c;
      var key = u.tier < 0 ? 'pond' : 't' + u.tier;
      var show = activeSheet === key;
      var pf = null;
      if (show || can) pf = pillFor(id);
      if (can && pf && (pf[0] === 'good' || pf[0] === 'hint')) flags[key] = true;
      if (!show) return;
      r.lv.textContent = lvl + '/' + mx;
      r.ad.hidden = lvl >= mx || !adOffer(c, inc);
      if (lvl >= mx) { r.btn.textContent = 'Max'; r.btn.disabled = true; r.btn.classList.add('max'); r.pill.textContent = 'Fully upgraded'; r.pill.className = 'pill'; return; }
      r.btn.classList.remove('max'); r.btn.textContent = fmt(c); r.btn.disabled = !can;
      r.pill.className = 'pill ' + pf[0]; r.pill.textContent = pf[1] + (can || !(inc > 0) ? '' : ' \u00b7 ' + etaText((c - st.bio) / inc));
    });

    // dock tokens + species panes
    var shareHtml = '';
    TIERS.forEach(function (t, i) {
      var tk = refs.tok[i], pn = refs.pane['t' + i];
      var unlocked = i < st.tiers, next = i === st.tiers, evoLock = next && !canUnlock(st);
      var mode = unlocked ? 'on' : (next ? (evoLock ? 'evo' : 'next') : 'locked');
      if (tk.mode !== mode) { tk.i.innerHTML = unlocked ? ico(t.id) : (next && !evoLock ? ico(t.id) : ico('lock')); tk.mode = mode; }
      tk.b.classList.toggle('lockd', !unlocked && !(next && !evoLock));
      tk.b.classList.toggle('next', next && !evoLock);
      var rt = rates[i], N = st.N[i], label = 'Steady', cls = '';
      if (unlocked) {
        if (N < 0.5) { label = 'Dying'; cls = 'falling'; }
        else if (rt > 0.03) { label = 'Booming'; cls = 'rising'; }
        else if (rt > 0.006) { label = 'Growing'; cls = 'rising'; }
        else if (rt < -0.03) { label = 'Crashing'; cls = 'falling'; }
        else if (rt < -0.006) { label = 'Falling'; cls = 'falling'; }
      }
      tk.b.classList.remove('rising', 'falling'); if (unlocked && cls) tk.b.classList.add(cls);
      tk.n.textContent = unlocked ? fmt(N) : (next ? (evoLock ? 'Evolve' : fmt(t.unlock)) : '???');
      tk.s.textContent = unlocked ? label : (next ? (evoLock ? 'Locked' : 'New') : 'Locked');
      tk.b.classList.toggle('afford', next && !evoLock && st.bio >= t.unlock);
      var fl = unlocked && flags['t' + i];
      tk.badge.hidden = !(fl || (next && !evoLock && st.bio >= t.unlock));
      tk.badge.textContent = next ? '+' : '!';

      pn.lock.classList.toggle('hide', unlocked);
      pn.live.classList.toggle('hide', !unlocked);
      pn.pop.textContent = unlocked ? fmt(N) : '\u2013';
      pn.status.textContent = unlocked ? label : (next ? 'Not introduced' : 'Locked'); pn.status.className = 'chip ' + (unlocked ? cls : '');
      if (unlocked) {
        pn.val.textContent = fmt(t.value * p.income) + '/s';
        pn.eq.textContent = i <= eq.top ? fmt(eq.N[i]) : '0';
        var sh = inc > 0 ? t.value * N * p.income / inc : 0;
        pn.share.textContent = Math.round(sh * 100) + '%';
        shareHtml += '<span style="width:' + (sh * 100).toFixed(2) + '%;background:' + t.color + '"></span>';
      } else if (activeSheet === 't' + i) {
        if (next && evoLock) { pn.lockMsg.innerHTML = '<b class="bad">Eagles only visit an evolved pond.</b> Evolve once, then come back.'; pn.unlock.classList.add('hide'); }
        else if (next) {
          var e2 = equilibrium(p, st.tiers + 1), ok = e2.top === st.tiers;
          pn.unlock.classList.remove('hide'); pn.unlock.textContent = 'Introduce \u00b7 ' + fmt(t.unlock); pn.unlock.disabled = st.bio < t.unlock;
          var inc2 = incomeOf(p, st.N, st.S), eta = st.bio >= t.unlock ? '' : (inc2 > 0 ? ' Affordable in about ' + fmtTime((t.unlock - st.bio) / inc2) + ' at your current income.' : '');
          if (ok) pn.lockMsg.innerHTML = '<b>The pond can support them.</b> A few will arrive and multiply.' + eta;
          else { var lt = limitText(e2.limit, e2.margin); pn.lockMsg.innerHTML = '<b class="bad">Not sustainable yet.</b> ' + lt.head + '. ' + lt.body; }
        } else { pn.lockMsg.textContent = 'Introduce the species before this one first.'; pn.unlock.classList.add('hide'); }
      }
    });
    $('#shareBar').innerHTML = shareHtml;
    var sub = '';
    if (activeSheet && activeSheet[0] === 't') { var sp = refs.pane[activeSheet], ai = +activeSheet.slice(1); if (ai < st.tiers) sub = sp.pop.textContent + ' \u00b7 ' + sp.status.textContent; }
    $('#shSub').textContent = sub;
    $('#pK').textContent = fmt(p.K0); $('#pR').textContent = p.r0.toFixed(2) + '/s';

    // quick buttons
    var gain = evoGain(st);
    $('#evoBadge').hidden = gain < 1;
    $('#evoGain').textContent = fmt(gain);
    $('#evoNote').textContent = gain >= 1 ? 'From ' + fmt(st.earned) + ' biomass earned this run. The next point comes at ' + fmt(nextPointAt(gain)) + '.' : 'You need about ' + fmt(1e10) + ' biomass earned in one run for your first point (' + fmt(st.earned) + ' so far).';
    $('#evoBtn').disabled = gain < 1;
    $('#evoSpare').textContent = fmt(st.ep); $('#evoCount').textContent = st.evolutions;
    TRAITS.forEach(function (t) {
      var r = refs.traits[t.id], lvl = st.tr[t.id];
      r.lv.textContent = lvl + '/' + t.max;
      if (lvl >= t.max) { r.btn.textContent = 'Max'; r.btn.disabled = true; r.btn.classList.add('max'); }
      else { var c = traitCost(t.id, lvl); r.btn.textContent = c + ' pt'; r.btn.disabled = st.ep < c; r.btn.classList.remove('max'); }
    });

    // warning banner
    var w = $('#warn');
    if (st.tiers >= 2 && eq.limit !== null && !titleOn) {
      var lt2 = limitText(eq.limit, eq.margin);
      var fix = fixFor(eq);
      warnGo = fix ? [fix.key, fix.id] : ['t' + eq.limit];
      w.hidden = false;
      var wh = ico('warn') + '<div>' + lt2.head + '<small>' + (fix ? 'Best fix: ' + fix.text : 'Tap to see why') + '</small></div>';
      if (w.innerHTML !== wh) w.innerHTML = wh;
    } else w.hidden = true;

    // buffs
    var bh = '';
    if (st.buffT > 0) bh += '<span class="buff gold">' + ico('spark') + 'Feeding frenzy \u00d7' + st.buffMult + ' \u00b7 ' + Math.ceil(st.buffT) + 's</span>';
    if (st.eventT > 0 && EVENTS[st.event]) bh += '<span class="buff ' + (st.event === 'drought' ? 'brown' : st.event === 'rain' ? 'blue' : 'green') + '">' + EVENTS[st.event].name + ': ' + (st.event === 'drought' ? 'stir to cool ' + st.cool + '/' + COOL : 'stirs \u00d73') + ' \u00b7 ' + Math.ceil(st.eventT) + 's</span>';
    $('#buffs').innerHTML = bh;
    paintGoal();
    if (!$('#menu').hidden) paintMenuStats();
  }
  document.querySelectorAll('.buff svg').forEach(function (s) { s.style.width = '14px'; });

  /* ---------- goals ---------- */
  var goalFlash = 0;
  function paintGoal() {
    var o = OBJ[st.obj], g = $('#goal');
    if (!o) {
      var c = nextChallenge();
      $('#gText').textContent = c ? c.d : 'Every goal and challenge is complete!';
      $('#gFill').style.width = c ? '0%' : '100%'; $('#gNum').textContent = '';
      $('#gRew').textContent = c ? 'Challenge reward: ' + c.ep + ' evolution points' : '';
      return;
    }
    var v = o.v(), f = clamp(v / o.g, 0, 1);
    $('#gText').textContent = o.t;
    $('#gFill').style.width = (f * 100).toFixed(1) + '%';
    $('#gNum').textContent = o.flag ? '' : (o.secs ? Math.floor(v) + ' / ' + o.g + ' s' : fmt(v) + ' / ' + fmt(o.g));
    $('#gRew').textContent = 'Reward: ' + fmt(rewardNow()) + ' biomass \u00b7 tap to go there';
  }
  function goGoal() {
    var o = OBJ[st.obj]; if (!o) { Snd.tick(); openMenu('trophies'); return; }
    Snd.tick();
    if (o.go === 'water') { closeSheet(); toast('Tap or drag the water', 'Every stir collects biomass.', 'pond'); }
    else if (o.go === 'firefly') { closeSheet(); toast('Watch for a firefly', 'One drifts by every minute or two. Tap it.', 'spark'); }
    else if (o.go === 'pond:pond') showRow('pond', 'pond');
    else if (o.go === 'chart') openMenu('stats');
    else openSheet(o.go);
  }
  function rewardNow() { return Math.max(45, currentIncome() * 100); }
  function checkGoals() {
    var guard = 0;
    while (OBJ[st.obj] && OBJ[st.obj].v() >= OBJ[st.obj].g && guard++ < 6) {
      var r = rewardNow(), done = OBJ[st.obj];
      addBio(r); st.obj++;
      toast('Goal complete!', done.t + ' \u00b7 +' + fmt(r) + ' biomass', 'trophy'); Snd.goal(); buzz([20, 30, 40]);
      var g = $('#goal'); g.classList.remove('flash'); void g.offsetWidth; g.classList.add('flash');
      spark(window.innerWidth / 2, 60, 18, '#ffd04d');
    }
  }
  function checkAch() {
    ACH.forEach(function (a) {
      if (!st.ach[a.id] && a.t()) { st.ach[a.id] = 1; toast('Trophy: ' + a.n, a.d + ' \u00b7 +2% income', 'trophy'); Snd.trophy(); }
    });
  }

  /* ---------- daily gift and daily goal ---------- */
  var GIFT_MIN = [5, 10, 15, 20, 30, 45, 60];   // minutes of income, by day in a row
  var DGOALS = [
    { t: 'Stir the pond 100 times', v: function () { return st.clicks; }, need: function () { return 100; } },
    { t: 'Catch 2 fireflies', v: function () { return st.fireflies; }, need: function () { return 2; } },
    { t: 'Earn biomass', v: function () { return st.earnedAll; }, need: function () { return Math.max(500, Math.round(currentIncome() * 600)); } }
  ];
  function today() { var d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 864e5); }
  function dailyOpen() { return st.tiers >= 2 || st.evolutions > 0; }   // not before the first water fleas
  function giftReady() { return st.dayLast !== today(); }
  function nextStreak() { return st.dayLast === today() - 1 ? st.streak + 1 : 1; }
  function giftFor(day) { var i = Math.min(day, 7) - 1; return Math.max(100 * (i + 1), currentIncome() * 60 * GIFT_MIN[i]); }
  function dgoal() { return DGOALS[st.dgDay % DGOALS.length]; }
  function dgHave() { return clamp(dgoal().v() - st.dgBase, 0, st.dgNeed); }
  function dgText() { var d = dgoal(); return d.t === 'Earn biomass' ? 'Earn ' + fmt(st.dgNeed) + ' biomass today' : d.t; }
  function checkDaily() {
    if (!dailyOpen()) return;
    if (st.dgDay !== today()) { st.dgDay = today(); st.dgBase = dgoal().v(); st.dgNeed = dgoal().need(); st.dgDone = 0; }
    if (!st.dgDone && dgHave() >= st.dgNeed) {
      var r = Math.max(200, currentIncome() * 900); addBio(r); st.dgDone = 1;
      toast('Daily goal complete!', '+' + fmt(r) + ' biomass', 'trophy'); Snd.goal(); buzz([20, 30, 40]);
    }
  }
  function claimGift() {
    if (!giftReady()) return;
    var day = nextStreak(), r = giftFor(day);
    addBio(r); st.streak = day; st.dayLast = today(); save();
    toast('Day ' + day + ' gift', '+' + fmt(r) + ' biomass. Come back tomorrow for a bigger one.', 'gift', 6000);
    Snd.trophy(); buzz([30, 40, 60]); celebrate(); refresh();
  }
  function paintDaily() {
    var chip = $('#daily'), open = dailyOpen();
    chip.hidden = !open;
    if (!open) return;
    var ready = giftReady();
    chip.classList.toggle('ready', ready);
    $('#dailyText').textContent = ready ? 'Daily gift ready \u00b7 tap' : !st.dgDone ? 'Daily: ' + fmt(dgHave()) + ' / ' + fmt(st.dgNeed) : 'Next gift tomorrow';
    if (activeSheet !== 'daily') return;
    var day = ready ? nextStreak() : st.streak;
    Array.prototype.forEach.call($('#days').children, function (c, i) {
      var n = i + 1, cur = Math.min(day, 7);
      c.className = 'day' + (n < cur || (n === cur && !ready) ? ' got' : n === cur ? ' now' : '');
    });
    $('#giftNote').textContent = ready ? 'Day ' + day + ' in a row: ' + fmt(giftFor(day)) + ' biomass' : 'Taken. Tomorrow: ' + fmt(giftFor(day + 1)) + ' biomass';
    $('#giftBtn').disabled = !ready; $('#giftBtn').textContent = ready ? 'Take the gift' : 'Come back tomorrow';
    $('#dgName').textContent = dgText();
    $('#dgFill').style.width = (st.dgDone ? 100 : 100 * dgHave() / Math.max(1, st.dgNeed)) + '%';
    $('#dgState').textContent = st.dgDone ? 'Done. A new goal arrives tomorrow.' : fmt(dgHave()) + ' / ' + fmt(st.dgNeed) + ' \u00b7 reward: ' + fmt(Math.max(200, currentIncome() * 900)) + ' biomass';
  }

  /* ---------- first-minute guide: an arrow on the next thing to tap ---------- */
  function coachTarget() {
    if (titleOn || st.evolutions || st.tiers >= 2 || st.obj > 2 || !$('#menu').hidden) return null;
    if (st.obj === 1 && st.bio >= upCost('pond', st.up.pond | 0)) {
      if (activeSheet === 'pond') return { e: refs.ups.pond.btn, text: 'Buy' };
      return { e: $('#bPond'), text: 'Upgrade' };
    }
    if (st.obj >= 1 && st.bio >= TIERS[1].unlock) {
      if (activeSheet === 't1') return { e: $('[data-r=unlock]', refs.pane.t1.pane), text: 'Add them!' };
      return { e: refs.tok[1].b, text: 'Water fleas' };
    }
    if (activeSheet && st.obj >= 1) return { e: $('#shClose'), text: 'Close' };
    return null;
  }
  function paintCoach() {
    var c = $('#coach'), t = coachTarget(), r = t && t.e.getBoundingClientRect();
    var sheet = r && t.e.closest('.sheet'), box = sheet && sheet.getBoundingClientRect();
    if (box && (r.bottom > box.bottom - 4 || r.top < box.top)) {   // small screens: bring the button into view
      t.e.scrollIntoView({ block: 'nearest' }); r = t.e.getBoundingClientRect();
    }
    if (!r || !r.width) { c.hidden = true; return; }
    c.hidden = false;
    var up = r.top < window.innerHeight / 2;   // arrow sits under things near the top, above things near the bottom
    c.classList.toggle('up', up);
    $('b', c).textContent = t.text;
    var w = c.offsetWidth, mid = r.left + r.width / 2, x = clamp(mid - w / 2, 4, window.innerWidth - w - 4);
    c.style.left = x + 'px'; c.style.top = (up ? r.bottom + 6 : r.top - c.offsetHeight - 6) + 'px';
    c.style.setProperty('--ax', (mid - x) + 'px');
  }
  function paintTip() {
    var tip = $('#tip'), early = !titleOn && !st.evolutions && st.tiers < 2 && st.obj <= 2 && !activeSheet && !coachTarget();
    tip.hidden = !early;
    if (early) tip.textContent = st.obj === 0 ? 'Tap the water' : 'Keep tapping';
  }

  /* ---------- evolve ---------- */
  function doEvolve() {
    var g = evoGain(st); $('#confirm').hidden = true;
    if (g < 1) return;
    var keep = st, n = newState();
    n.tr = keep.tr; n.ep = keep.ep + g; n.evolutions = keep.evolutions + 1; n.earnedAll = keep.earnedAll; n.timeAll = keep.timeAll;
    n.clicks = keep.clicks; n.fireflies = keep.fireflies; n.bestInc = keep.bestInc; n.ach = keep.ach; n.obj = keep.obj; n.ch = keep.ch; n.seen = keep.seen;
    ['dayLast', 'streak', 'dgDay', 'dgBase', 'dgNeed', 'dgDone', 'adAt'].forEach(function (k) { n[k] = keep[k]; });
    st = afterEvolve(n); resetHist(); ents = newEnts(); envReset(); closeSheet();
    Snd.evolve(); shake = 14; celebrate(); toast('The pond evolved!', '+' + g + ' evolution point' + (g === 1 ? '' : 's') + '. Open Evolve to spend them.', 'evolve');
    if (n.evolutions === LAND_EVO) setTimeout(function () { toast('The land is open', 'Tap Shore and bring worms. Birds, snakes and eagles follow.', 'spark'); }, 8000);
    if (n.evolutions === PIKE.needEvo) setTimeout(function () { toast('The pike can visit now', 'Introduce frogs, then tap the pike next to the other species.', 'minnow'); }, 4000);
    save(); refresh();
  }

  /* ---------- menu ---------- */
  function showTab(name) {
    document.querySelectorAll('.mtabs [data-m]').forEach(function (x) { x.setAttribute('aria-selected', x.dataset.m === name ? 'true' : 'false'); });
    ['stats', 'trophies', 'journal', 'settings'].forEach(function (n) { $('#m' + n[0].toUpperCase() + n.slice(1)).hidden = n !== name; });
    if (name === 'trophies') buildTrophies();
    if (name === 'journal') buildJournal();
    if (name === 'stats') drawChart();
  }
  function openMenu(tab) { $('#menu').hidden = false; paintMenuStats(); buildSettings(); showTab(typeof tab === 'string' ? tab : document.querySelector('.mtabs [aria-selected="true"]').dataset.m); }
  function card(got, icon, name, text) { return '<div class="tro ' + (got ? 'got' : '') + '">' + ico(icon) + '<div><b>' + name + '</b><span>' + text + '</span></div></div>'; }
  function buildJournal() {
    $('#bMenu').classList.remove('fresh');
    var found = JOURNAL.filter(function (j) { return st.seen[j.id]; }).length;
    $('#mJournal').innerHTML = '<div class="sec" style="margin-bottom:8px">Discovered ' + found + ' of ' + JOURNAL.length + '</div><div class="trophies">' + JOURNAL.map(function (j) {
      var got = !!st.seen[j.id];
      return '<div class="jcard' + (got ? ' got' : '') + '"><div class="jpic"><canvas data-j="' + j.id + '" width="440" height="200" role="img" aria-label="' + (got ? j.n : 'Not met yet') + '"></canvas></div><b>' + (got ? j.n : '???') + '</b><span>' + (got ? j.d : 'Not met yet') + '</span></div>';
    }).join('') + '</div>';
    paintJournal();
  }
  function paintJournal() {
    if ($('#menu').hidden || $('#mJournal').hidden) return;
    var list = document.querySelectorAll('#mJournal canvas'), t = S.motion ? performance.now() / 1000 : 1.2;
    for (var i = 0; i < list.length; i++) portrait(list[i], list[i].dataset.j, t);
  }
  // Each picture is 220 x 100, drawn with the same art as the pond
  function portrait(cv2, id, t) {
    var main = cx, oldSc = sc, oldMf = mf, i, x, y;
    cx = cv2.getContext('2d');
    cx.setTransform(2, 0, 0, 2, 0, 0); cx.clearRect(0, 0, 220, 100); cx.save();
    function dot(px, py, r, col) { cx.fillStyle = col; cx.beginPath(); cx.arc(px, py, r, 0, 6.28); cx.fill(); }
    function strands(n, col) {
      for (var k = 0; k < n; k++) {
        var bx = 30 + k * 160 / (n - 1), h = 34 + (k * 37 % 30), sw = Math.sin(t * 1.4 + k) * 7, by = 90 + k % 3 * 3;
        cx.strokeStyle = col; cx.lineWidth = 4; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(bx, by); cx.quadraticCurveTo(bx + sw, by - h / 2, bx + sw * 1.5, by - h); cx.stroke();
        dot(bx + sw * 1.5, by - h, 3.6, 'rgba(150,255,170,.8)');
      }
    }
    function fish(k, len) {
      sc = len / k.len; mf = { kind: k, d: 1, x: 112 + Math.sin(t * 0.7) * 10, y: 50 + Math.sin(t * 1.3) * 4, t: t, got: true, fade: 1 }; drawMystery();
    }
    if (id === 'algae') strands(7, TIERS[0].color);
    else if (id === 'fleas') for (i = 0; i < 5; i++) { cx.save(); cx.translate(32 + i * 40 + Math.sin(t * 2 + i * 2) * 7, 52 + Math.sin(i * 4) * 16 - Math.abs(Math.sin(t * 3 + i)) * 9); cx.scale(2.3 + i % 3 * 0.45, 2.3 + i % 3 * 0.45); fleaArt(t * 9 + i); cx.restore(); }
    else if (id === 'minnow') for (i = 0; i < 4; i++) {
      cx.save(); cx.translate((t * 34 + i * 62) % 280 - 30, 22 + i * 18 + Math.sin(t * 2 + i) * 4); cx.scale(2.4, 2.4); minnowArt(Math.sin(t * 11 + i) * 3, 1, 0); cx.restore();
    }
    else if (id === 'frog') {
      cx.fillStyle = '#2b7a4b'; cx.beginPath(); cx.ellipse(110, 80, 62, 10, 0, 0, 6.28); cx.fill();
      drawFrog(110, 79, 2.5, 1, { air: 0, gulp: t % 3 < 0.4 ? Math.sin(t % 3 / 0.4 * 3.14) : 0, open: false, blink: t % 2.6 < 0.14, ph: t * 2.2 });
    }
    else if (id === 'heron') {
      var bob = Math.sin(t * 1.5) * 1.5, peck = t % 4 > 3.3 ? Math.sin((t % 4 - 3.3) / 0.7 * 3.14) : 0;
      stroke('#d9c9a0', 2.4, [103, 70, 100, 82, 102, 93]); stroke('#d9c9a0', 2.4, [114, 70, 119, 82, 116, 93]);
      for (i = -1; i <= 1; i++) { stroke('#d9c9a0', 1.4, [102, 93, 104 + i * 3, 92, 108 + i * 5, 94]); stroke('#d9c9a0', 1.4, [116, 93, 118 + i * 3, 92, 122 + i * 5, 94]); }
      cx.save(); cx.translate(108, 56 + bob); cx.scale(1.35, 1.35); heronBody(); cx.restore();
      var hx = 122 + peck * 26, hy = 15 + bob + peck * 48;
      stroke(TIERS[4].color, 5, [112, 42 + bob, 92 + peck * 20, 26 + peck * 20, hx, hy]);
      cx.save(); cx.translate(hx, hy); cx.rotate(peck * 0.9); cx.scale(1.5, 1.5); heronHead(); cx.restore();
      cx.fillStyle = 'rgba(40,140,160,.35)'; cx.fillRect(0, 85, 220, 15);
    }
    else if (id === 'eagle') { cx.translate(110 + Math.sin(t * 0.8) * 22, 54 + Math.cos(t * 1.6) * 6); cx.scale(2.9, 2.9); eagleArt(Math.sin(t * 5)); }
    else if (id === 'snail') drawSnail((t * 9) % 190 + 15, 82, 3, 1, Math.max(0, Math.sin(t * 3)) * 1.6);
    else if (id === 'pike') drawPike(112 + Math.sin(t * 0.8) * 8, 52, 2.3, 1, Math.sin(t * 6) * 3, t % 3 > 2.6);
    else if (id === 'bloom') { strands(8, TIERS[0].color); for (i = 0; i < 16; i++) dot(12 + i * 13, 92 - (t * 14 + i * 29) % 90, 2 + i % 3, 'rgba(120,235,140,.55)'); }
    else if (id === 'rain') {
      cx.strokeStyle = 'rgba(190,225,255,.8)'; cx.lineWidth = 1.5;
      for (i = 0; i < 14; i++) { x = 14 + i * 15; y = (t * 90 + i * 43) % 90; cx.beginPath(); cx.moveTo(x, y - 9); cx.lineTo(x - 2, y); cx.stroke(); }
      for (i = 0; i < 4; i++) { var rp = (t * 0.9 + i * 0.27) % 1; cx.strokeStyle = 'rgba(200,240,255,' + (1 - rp).toFixed(2) + ')'; cx.beginPath(); cx.ellipse(35 + i * 50, 86, 4 + rp * 20, 2 + rp * 5, 0, 0, 6.28); cx.stroke(); }
    }
    else if (id === 'drought') {
      dot(160, 32, 26 + Math.sin(t * 2) * 3, 'rgba(255,200,80,.25)'); dot(160, 32, 16, '#ffd04d');
      cx.fillStyle = '#6b4a2b'; cx.fillRect(0, 74, 220, 26); cx.strokeStyle = '#22160d'; cx.lineWidth = 1.5;
      for (i = 0; i < 8; i++) { cx.beginPath(); cx.moveTo(10 + i * 28, 74); cx.lineTo(18 + i * 28, 84); cx.lineTo(12 + i * 28, 100); cx.moveTo(18 + i * 28, 84); cx.lineTo(30 + i * 28, 90); cx.stroke(); }
      cx.strokeStyle = 'rgba(255,210,150,.45)';
      for (i = 0; i < 3; i++) { cx.beginPath(); for (x = 20; x <= 120; x += 6) cx.lineTo(x, 30 + i * 14 + Math.sin(x * 0.12 + t * 4 + i) * 3); cx.stroke(); }
    }
    else if (id === 'firefly') for (i = 0; i < 3; i++) {
      x = 55 + i * 55 + Math.sin(t * 1.1 + i * 2) * 20; y = 50 + Math.cos(t * 1.5 + i) * 22; var pulse = 0.6 + 0.4 * Math.sin(t * 6 + i * 2);
      dot(x, y, 14 * pulse, 'rgba(255,208,77,.22)'); dot(x, y, 7 * pulse, 'rgba(255,236,150,.6)'); dot(x, y, 2.6, '#fff6c8');
    }
    else if (id === 'catfish') fish(FISH[0], 130);
    else if (id === 'eel') fish(FISH[1], 165);
    else if (id === 'carp') fish(FISH[2], 115);
    else {
      var step = Math.floor(t / 1.4) % 4;
      miniCritter(step, 110, step === 3 ? 56 : 52, step === 3 ? 3.2 : 3, Math.sin(t * 3) * 0.1);
      for (i = 0; i < 8; i++) { var an = t * 1.5 + i * 0.785; dot(110 + Math.cos(an) * 46, 52 + Math.sin(an) * 34, 2.4, 'rgba(255,208,77,.8)'); }
    }
    cx.restore(); cx = main; sc = oldSc; mf = oldMf;
  }
  function paintMenuStats() {
    var kv = [['Play time', fmtTime(st.timeAll)], ['Biomass earned (all time)', fmt(st.earnedAll)], ['Biomass earned (this run)', fmt(st.earned)], ['Best income', fmt(st.bestInc) + '/s'], ['Stirs', fmt(st.clicks)], ['Fireflies caught', st.fireflies], ['Evolutions', st.evolutions], ['Trophies', achCount(st) + ' / ' + ACH.length + '  (+' + achCount(st) * 2 + '% income)'], ['Goals done', Math.min(st.obj, OBJ.length) + ' / ' + OBJ.length]];
    $('#kv').innerHTML = '<div class="kv">' + kv.map(function (r) { return '<span>' + r[0] + '</span><span>' + r[1] + '</span>'; }).join('') + '</div>';
  }
  function buildTrophies() {
    var chal = st.evolutions >= 1 ? '<div class="trophies">' + CHAL.map(function (c) { return card(!!st.ch[c.id], 'evolve', c.n, c.d + ' \u00b7 ' + (st.ch[c.id] ? 'done' : '+' + c.ep + ' points')); }).join('') + '</div>' : '<p class="note">Evolve the pond once to open challenges.</p>';
    $('#mTrophies').innerHTML = '<div class="sec" style="margin-bottom:8px">Challenges</div>' + chal + '<div class="sec" style="margin:14px 0 8px">Trophies</div><div class="trophies">' + ACH.map(function (a) { return card(!!st.ach[a.id], 'trophy', a.n, a.d); }).join('') + '</div>';
  }
  function setRow(label, inner) { return '<div class="setrow"><span>' + label + '</span>' + inner + '</div>'; }
  function buildSettings() {
    var m = $('#mSettings');
    m.innerHTML =
      setRow('Sound effects', '<button class="sw" id="swSound" aria-pressed="' + S.sound + '" aria-label="Sound effects"></button>') +
      setRow('Pond ambience', '<button class="sw" id="swAmb" aria-pressed="' + S.amb + '" aria-label="Pond ambience"></button>') +
      setRow('Volume', '<input type="range" id="rgVol" min="0" max="100" value="' + Math.round(S.vol * 100) + '" aria-label="Volume">') +
      setRow('Vibration', '<button class="sw" id="swHap" aria-pressed="' + S.haptics + '" aria-label="Vibration"></button>') +
      setRow('Animations', '<button class="sw" id="swMotion" aria-pressed="' + S.motion + '" aria-label="Animations"></button>') +
      '<p class="note">Keys: Space stirs, 1\u20136 species, P pond, E evolve, C chart. Hold a price button to keep buying.</p>' +
      '<div style="margin-top:6px"><div class="sec" style="margin-bottom:6px">Save code</div><textarea id="exportBox" readonly aria-label="Save code"></textarea>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="gbtn ghost" id="copyBtn">Copy</button></div></div>' +
      (PLAY_PLACE ? '<p class="note">Play time is counted with a random number. No name or email is sent.</p>' : '') +
      '<div><textarea id="importBox" placeholder="Paste a save code here" aria-label="Paste save code"></textarea><div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap"><button class="gbtn ghost" id="importBtn">Load code</button><span class="note" id="saveMsg"></span></div></div>' +
      '<button class="gbtn red" id="resetBtn" style="align-self:flex-start;margin-top:6px">Delete everything</button>';
    $('#exportBox').value = encode();
    $('#swSound').onclick = function () { S.sound = !S.sound; saveSettings(); Snd.init(); Snd.apply(); buildSettings(); };
    $('#swAmb').onclick = function () { S.amb = !S.amb; saveSettings(); Snd.init(); Snd.apply(); buildSettings(); };
    $('#swHap').onclick = function () { S.haptics = !S.haptics; saveSettings(); buzz(20); buildSettings(); };
    $('#swMotion').onclick = function () { S.motion = !S.motion; saveSettings(); buildSettings(); };
    $('#rgVol').oninput = function () { S.vol = this.value / 100; saveSettings(); Snd.apply(); };
    $('#copyBtn').onclick = function () {
      var box = $('#exportBox'); box.value = encode(); box.select();
      try { navigator.clipboard.writeText(box.value).then(function () { $('#saveMsg').textContent = 'Copied.'; }, function () { $('#saveMsg').textContent = 'Copy it by hand.'; }); } catch (e) { $('#saveMsg').textContent = 'Copy it by hand.'; }
    };
    $('#importBtn').onclick = function () {
      try { st = sanitize(decode($('#importBox').value)); backfillJournal(); save(); resetHist(); ents = newEnts(); envReset(); $('#saveMsg').textContent = 'Loaded.'; refresh(); }
      catch (e) { $('#saveMsg').textContent = 'That code did not work. Check you pasted all of it.'; }
    };
    var armed = 0;
    $('#resetBtn').onclick = function () {
      var b = this;
      if (!armed) { armed = setTimeout(function () { armed = 0; b.textContent = 'Delete everything'; }, 4000); b.textContent = 'Tap again to delete everything'; return; }
      clearTimeout(armed); armed = 0; st = newState(); resetHist(); ents = newEnts(); envReset(); save(); $('#menu').hidden = true; refresh(); toast('Started over', 'A fresh pond is waiting.', 'algae');
    };
  }
  document.querySelectorAll('.mtabs [data-m]').forEach(function (b) {
    b.addEventListener('click', function () {
      showTab(b.dataset.m);
    });
  });
  $('#menuClose').addEventListener('click', function () { $('#menu').hidden = true; });
  $('#menu').addEventListener('pointerdown', function (e) { if (e.target === this) this.hidden = true; });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { $('#menu').hidden = true; $('#confirm').hidden = true; closeSheet(); return; }
    if (Ads.busy || titleOn || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !$('#menu').hidden || !$('#confirm').hidden || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    var k = e.key.toLowerCase();
    if (k >= '1' && k <= '6') toggleSheet('t' + (+k - 1));
    else if (k === 'p') toggleSheet('pond');
    else if (k === 'e') toggleSheet('evolve');
    else if (k === 'c') openMenu('stats');
    else if (k === ' ' && e.target === document.body) { e.preventDefault(); stir(rnd(W * 0.3, W * 0.7), rnd(SURF + 40, SURF + (GY - SURF) * 0.5)); }
  });

  /* ---------- scene ---------- */
  var cv = $('#scene'), cx = cv.getContext('2d'), fv = $('#fx'), fxc = fv.getContext('2d'), fxDirty = false;
  var W = 800, H = 600, DPR = 1, SURF = 100, GY = 500, sc = 1, dockH = 96;
  var ents = [], stars = [], reeds = [], pads = [], amb = [], eatT = 0, parts = [], floats = [], ripples = [], ff = null, ffNext = 15, mf = null, mfNext = 40, evNext = 150, shake = 0, clock = 0, combo = 0, lastStir = 0, trail = [], sweepDist = 0, strokeId = 0;
  var COOL = 60;
  var DEMO = [2e4, 3e3, 400, 60, 8, 3];
  var DIVE = 2.8, CAMX = 260, cam = 0, camT = 0, lookSeen = 0;
  try { lookSeen = +localStorage.getItem('tinyEcosystem.look') || 0; } catch (e) {}
  function camBase() { return (!titleOn && st.tiers >= 4) ? Math.round(clamp(H * 0.2, 90, 170)) : 0; }
  function jarCam() { return Math.round(clamp(H * 0.19, 96, 150)); }
  function camMax() { return Math.max(camBase(), jar ? jarCam() : 0); }
  function hq() { return Math.min(sc, (SURF + camBase() - 14) / 112); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  var jar = null, jarQ = {}, jarQT = -1;
  var env = [], envLv = {};
  var CAPS = [[70, 9], [55, 7], [34, 5], [12, 2.4], [5, 1], [3, 0.7]];
  function newEnts() { var a = []; for (var i = 0; i < NT; i++) a.push([]); return a; }
  ents = newEnts();

  function sizeScene() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.25);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    fv.width = cv.width; fv.height = cv.height; fxc.setTransform(DPR, 0, 0, DPR, 0, 0);
    var d = $('#dock'); dockH = (d && d.offsetHeight ? d.offsetHeight + 20 : 96);
    document.documentElement.style.setProperty('--dockH', dockH + 'px');
    SURF = Math.max(96, H * 0.16); GY = H - dockH - 22; sc = clamp(Math.min(W, H * 1.5) / 900, 0.75, 1.25);
    ents = newEnts(); buildMud();
    stars = []; for (var i = 0; i < 46; i++) stars.push({ x: Math.random() * W, y: rnd(-CAMX, SURF * 0.9), r: rnd(0.5, 1.4), ph: rnd(0, 6.28) });
    pads = []; for (var pI = 0; pI < 6; pI++) pads.push({ x: rnd(0.04, 0.96) * W, s: rnd(0.7, 1.2) });
    amb = []; for (var aI = 0; aI < 14; aI++) amb.push({ x: rnd(0, W), y: rnd(SURF * 0.3 - 120, SURF * 0.95), ph: rnd(0, 6.28), sp: rnd(0.3, 0.8) });
    reeds = []; for (var j = 0; j < 26; j++) { var left = j < 13; reeds.push({ x: left ? rnd(-4, W * 0.16) : rnd(W * 0.84, W + 4), h: rnd(0.25, 0.8) * SURF, lean: rnd(-6, 6), cat: Math.random() < 0.4, ph: rnd(0, 6.28) }); }
  }
  function popOf(i) { return titleOn ? DEMO[i] : (i < st.tiers ? st.N[i] : 0); }
  function spawn(t) {
    var wy = SURF + 14 * sc;
    switch (t) {
      case 0: return { x: rnd(0, W), h: rnd(0.07, 0.2) * (GY - SURF), ph: rnd(0, 6.28), w: rnd(2, 3.6) * sc };
      case 1: return { x: rnd(0, W), y: rnd(wy, GY - 30), vx: rnd(-14, 14), vy: rnd(-14, 14), ph: rnd(0, 6.28), fade: 1, dash: 0 };
      case 2: return { x: rnd(0, W), y: rnd(wy + 30, GY - 50), d: Math.random() < 0.5 ? -1 : 1, sp: rnd(24, 52), ph: rnd(0, 6.28), fade: 1, cool: rnd(2, 20), gulp: 0, tg: null };
      case 3: return { x: rnd(0.06, 0.94) * W, y: SURF + 2, hop: 0, hx: 0, next: rnd(1, 4), tt: 0, ate: 0, tm: null, tx: 0, ty: 0, gulp: 0, f: Math.random() < 0.5 ? -1 : 1, hopk: 0 };
      case 4: return { x: rnd(0.06, 0.94) * W, ph: rnd(0, 6.28), strike: 0, next: rnd(2, 6), ate: 0, f: Math.random() < 0.5 ? -1 : 1, goal: null, wait: rnd(1, 6), step: 0, hunted: false, gone: false, tm: null, tx: 0, ty: 0 };
      default: return { ph: rnd(0, 6.28), r: rnd(0.2, 0.42), cy: rnd(0.25, 0.6), dive: 0, next: rnd(6, 14), sp: rnd(0.25, 0.4), ate: 0 };
    }
  }
  function syncEnts() {
    for (var t = 0; t < NT; t++) {
      var N = popOf(t);
      var want = N < 0.5 ? 0 : Math.min(CAPS[t][0], Math.max(1, Math.round(CAPS[t][1] * Math.log10(N + 1))));
      while (ents[t].length < want) ents[t].push(spawn(t));
      while (ents[t].length > want) ents[t].pop();
    }
  }
  function predation(dt) {
    if (!S.motion) return;
    eatT -= dt; if (eatT > 0) return; eatT = rnd(0.35, 0.8);
    var a = ents[1]; if (!a || !a.length || ents[0].length === 0) return;
    var e = a[Math.floor(Math.random() * a.length)];
    for (var i = 0; i < 3; i++) parts.push({ k: 's', x: e.x, y: e.y, vx: rnd(-22, 22), vy: rnd(-34, -6), l: 0, m: rnd(0.3, 0.6), r: rnd(1, 1.9), c: TIERS[0].color });
  }
  // a predator catches a prey animal: burst, bubbles, and the prey is replaced by a newcomer
  function eatPrey(tier, prey, x, y, surface) {
    var col = TIERS[tier].color, n;
    for (n = 0; n < 9; n++) { var a = rnd(0, 6.28), v = rnd(30, 120); parts.push({ k: 's', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, l: 0, m: rnd(0.35, 0.8), r: rnd(1.2, 2.8), c: col }); }
    if (!surface) for (n = 0; n < 3; n++) parts.push({ k: 'b', x: x + rnd(-6, 6), y: y, vx: rnd(-8, 8), vy: -rnd(22, 46), l: 0, m: rnd(1.2, 2.4), r: rnd(1.5, 3), c: '' });
    else ripples.push({ x: x, y: SURF + 3, r: 3, a: 0.55, rain: 1 });
    if (prey) {
      if (tier === 1) {
        var others = ents[1].filter(function (o) { return o !== prey && o.fade >= 1; }), par = others.length ? others[Math.floor(Math.random() * others.length)] : null;
        prey.x = clamp(par ? par.x + rnd(-24, 24) : rnd(20, W - 20), 10, W - 10); prey.y = clamp(par ? par.y + rnd(-24, 24) : rnd(SURF + 30, GY - 40), SURF + 20, GY - 30);
        prey.vx = rnd(-10, 10); prey.vy = rnd(-10, 10);
      }
      else { prey.x = prey.d > 0 ? -20 : W + 20; prey.y = rnd(SURF + 40, GY - 50); }
      prey.fade = tier === 1 ? -3.5 : -1; prey.dash = 0;
    }
    buzz(3);
  }
  function nearest(list, x, y, maxD, minFade, maxY) {
    var best = null, bd = maxD * maxD;
    for (var i = 0; i < list.length; i++) { var p = list[i]; if (p.fade < minFade) continue; if (maxY && p.y > maxY) continue; var dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = p; } }
    return best;
  }
  function moveEnts(dt) {
    if (!S.motion) return;
    var i, e, f, m, q = hq();
    for (i = 0; i < ents[1].length; i++) {
      e = ents[1][i]; e.ph += dt * 6; e.fade = Math.min(1, e.fade + dt * 1.6);
      e.vx += rnd(-30, 30) * dt; e.vy += rnd(-30, 30) * dt;
      if (e.dash > 0) e.dash -= dt;
      var lim = e.dash > 0 ? 80 : 18;
      e.vx = clamp(e.vx, -lim, lim); e.vy = clamp(e.vy, -lim, lim); e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.x < 8) e.vx = Math.abs(e.vx); if (e.x > W - 8) e.vx = -Math.abs(e.vx);
      if (e.y < SURF + 14) e.vy = Math.abs(e.vy); if (e.y > GY - 24) e.vy = -Math.abs(e.vy);
    }
    for (i = 0; i < ents[2].length; i++) {
      m = ents[2][i]; m.ph += dt * 7; m.fade = Math.min(1, m.fade + dt * 1.4); m.cool = Math.max(0, m.cool - dt); m.gulp = Math.max(0, m.gulp - dt);
      var hunt = ents[1].length > 0 && m.cool <= 0 && m.fade >= 1;
      if (hunt && (!m.tg || m.tg.fade < 0.9)) m.tg = nearest(ents[1], m.x, m.y, 170 * sc, 0.9);
      if (!hunt || !m.tg) m.tg = null;
      if (m.tg) {
        f = m.tg; var dx = f.x - m.x, dy = f.y - m.y, dist = Math.hypot(dx, dy) || 1, v = m.sp * 1.5;
        if (Math.abs(dx) > 7) m.d = dx > 0 ? 1 : -1;
        m.x += dx / dist * v * dt; m.y += dy / dist * v * 0.8 * dt;
        if (dist < 120 * sc && f.dash <= 0) { f.dash = 0.6; f.vx = -dx / dist * 70; f.vy = -dy / dist * 70; }
        if (dist < 13 * sc) { eatPrey(1, f, f.x, f.y, false); m.gulp = 0.32; m.cool = rnd(12, 22); m.tg = null; }
      } else m.x += m.d * m.sp * dt;
      m.y = clamp(m.y, SURF + 22, GY - 30);
      if (m.x < -24) { m.x = -24; m.d = 1; } if (m.x > W + 24) { m.x = W + 24; m.d = -1; }
    }
    for (i = 0; i < ents[3].length; i++) {
      e = ents[3][i]; e.next -= dt; e.gulp = Math.max(0, e.gulp - dt); e.ph = (e.ph || rnd(0, 6.28)) + dt * 2.2;
      if (e.tt > 0) {
        e.tt += dt / 0.7;
        if (e.tt < 0.5 && e.tm) { e.tx = e.tm.x; e.ty = e.tm.y; }
        if (e.tt >= 0.5 && !e.ate) { e.ate = 1; eatPrey(2, e.tm, e.tx, e.ty, false); e.gulp = 0.3; }
        if (e.tt >= 1) { e.tt = 0; e.tm = null; }
      } else if (e.hop > 0) { e.hop -= dt; if (e.hop <= 0) { e.x = e.hx; e.hop = 0; } }
      else if (e.next <= 0) {
        var prey = Math.random() < 0.8 ? nearest(ents[2], e.x, SURF, 90 * sc, 1) : null;
        if (prey) { e.tt = 0.01; e.ate = 0; e.tm = prey; e.tx = prey.x; e.ty = prey.y; e.f = prey.x >= e.x ? 1 : -1; e.next = rnd(6, 12); }
        else { e.hop = 0.6; e.hx = clamp(e.x + rnd(-80, 80), 20, W - 20); e.f = e.hx >= e.x ? 1 : -1; e.next = rnd(2, 5); }
      }
    }
    for (i = 0; i < ents[4].length; i++) {
      e = ents[4][i]; e.ph += dt; e.next -= dt;
      if (e.gone || e.hunted) continue;
      if (e.strike > 0) {
        e.strike -= dt; var pr = 1 - e.strike / 1.0;
        if (pr < 0.5 && e.tm) { e.tx = e.tm.x; e.ty = e.tm.y; }
        if (pr >= 0.5 && !e.ate) { e.ate = 1; eatPrey(2, e.tm, e.tx, e.ty, false); ripples.push({ x: e.tx, y: SURF + 3, r: 3, a: 0.6, rain: 1 }); }
        continue;
      }
      if (e.goal !== null) {
        var gd = e.goal - e.x, stp = 26 * sc * dt; e.f = gd >= 0 ? 1 : -1; e.step += dt * 7;
        if (Math.abs(gd) <= stp) { e.x = e.goal; e.goal = null; e.step = 0; e.wait = rnd(3, 8); } else e.x += e.f * stp;
        if (Math.random() < dt * 1.5) ripples.push({ x: e.x, y: SURF + 4, r: 2, a: 0.35, rain: 1 });
      } else {
        e.wait -= dt;
        if (e.wait <= 0) e.goal = clamp(e.x + (Math.random() < 0.5 ? -1 : 1) * rnd(60, 190) * sc, W * 0.05, W * 0.95);
      }
      if (e.next <= 0) {
        var fish = nearest(ents[2], e.x + 6 * q * e.f, SURF + 10, 85 * sc, 1, SURF + 70 * sc);
        if (fish) { e.strike = 1.0; e.ate = 0; e.tm = fish; e.tx = fish.x; e.ty = fish.y; e.f = fish.x >= e.x ? 1 : -1; e.goal = null; e.step = 0; e.wait = rnd(2, 5); e.next = rnd(10, 18); } else e.next = rnd(1.5, 3);
      }
    }
    for (i = 0; i < ents[5].length; i++) {
      e = ents[5][i]; e.ph += dt * e.sp; e.next -= dt;
      if (e.dive > 0) {
        e.dive -= dt;
        var t = e.tg;
        if (t && !e.ate && 1 - e.dive / DIVE >= 0.45) {
          e.ate = 1; t.gone = true;
          var by = SURF - 57 * q;
          spark(t.x, by, 16, TIERS[4].color); ripples.push({ x: t.x, y: SURF + 4, r: 4, a: 0.9 }); shake = Math.max(shake, 4); buzz(8);
        }
        if (e.dive <= 0 && t) {
          // a new heron wades in from the edge
          var side = Math.random() < 0.5 ? -1 : 1;
          t.x = side < 0 ? -40 : W + 40; t.goal = rnd(0.12, 0.88) * W; t.gone = false; t.hunted = false; t.strike = 0; t.next = rnd(6, 12); e.tg = null;
        }
      } else if (e.next <= 0) {
        var free = ents[4].filter(function (h) { return !h.gone && !h.hunted && h.strike <= 0 && h.x > 20 && h.x < W - 20; });
        if (free.length) {
          var from = eaglePos(e, i);
          e.tg = free[Math.floor(Math.random() * free.length)]; e.tg.hunted = true; e.fx0 = from.x; e.fy0 = from.y; e.dive = DIVE; e.ate = 0; e.next = rnd(14, 26);
        } else e.next = rnd(2, 4);
      }
    }
  }
  function eaglePos(e, i) {
    var cm = camBase(), q = hq();
    var x = W * 0.5 + Math.cos(e.ph + i * 2.1) * W * 0.42, y = (SURF - cm * 0.5) * (0.2 + e.cy * 0.6) - cm * 0.35 + Math.sin(e.ph * 2) * 8;
    var dir = -Math.sin(e.ph + i * 2.1) >= 0 ? 1 : -1, p = 0;
    if (e.dive > 0 && e.tg) {
      p = 1 - e.dive / DIVE;
      var gx = e.tg.x, gy = SURF - 72 * q, k;
      if (p < 0.45) { k = p / 0.45; dir = gx >= e.fx0 ? 1 : -1; x = lerp(e.fx0, gx, ease(k)); y = lerp(e.fy0, gy, k * k); }
      else { k = ease((p - 0.45) / 0.55); dir = x >= gx ? 1 : -1; x = lerp(gx, x, k); y = lerp(gy, y, k); }
    }
    return { x: x, y: y, dir: dir, p: p };
  }

  function mixc(a, b, t) { return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')'; }
  function spark(x, y, n, color) {
    for (var i = 0; i < n; i++) { var a = rnd(0, 6.28), s = rnd(40, 180); parts.push({ k: 's', x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, l: 0, m: rnd(0.5, 1), r: rnd(1.5, 3.5), c: color }); }
    if (parts.length > 400) parts.splice(0, parts.length - 400);
  }
  function celebrate() { spark(W / 2, H * 0.45, 46, '#ffd04d'); spark(W / 2, H * 0.45, 30, '#7dffb0'); ripples.push({ x: W / 2, y: H * 0.5, r: 6, a: 1, big: 1 }); shake = Math.max(shake, 8); }
  function floatText(x, y, t) { floats.push({ x: x, y: y, a: 1, t: t }); if (floats.length > 16) floats.shift(); }


  /* ---------- upgrades change the pond ---------- */
  function slotX(idx) { return 0.04 + 0.92 * ((idx * 0.6180339887 + 0.13) % 1); }
  function envReset() { env = []; envLv = {}; UPGRADES.forEach(function (u) { envLv[u.id] = 0; }); envSync(false); }
  function envSync(animate) {
    var dec = false; UPGRADES.forEach(function (u) { if ((st.up[u.id] | 0) < (envLv[u.id] | 0)) dec = true; });
    if (dec) { env = []; UPGRADES.forEach(function (u) { envLv[u.id] = 0; }); animate = false; }
    var n = 0;
    UPGRADES.forEach(function (u, ui) {
      var L = st.up[u.id] | 0;
      while ((envLv[u.id] | 0) < L) {
        var lv = envLv[u.id] | 0; envLv[u.id] = lv + 1;
        var idx = ui * 24 + lv, kind = u.id === 'pond' ? 'pad' : u.id === 'sun' ? 'ray' : u.kind === 'eff' ? 'kelp' : u.kind === 'vit' ? 'orb' : 'rock';
        env.push({ k: kind, fx: slotX(idx), fy: ((idx * 0.37) % 1), seed: idx * 12.9898, lv: lv, col: u.tier >= 0 ? TIERS[u.tier].color : '#ffffff', age: animate ? -(n++) * 0.45 : 99, done: !animate });
      }
    });
  }
  function envStep(dt) {
    for (var i = 0; i < env.length; i++) {
      var it = env[i]; if (it.age >= 99) continue;
      var before = it.age; it.age += dt;
      if (it.k === 'pad' && before < 0 && it.age >= 0) ripples.push({ x: it.fx * W, y: SURF + 4, r: 3, a: 0.7 });
      if (it.k === 'rock' && !it.done) {
        if (it.age > 0 && S.motion && Math.random() < dt * 14) parts.push({ k: 'b', x: it.fx * W + rnd(-6, 6), y: SURF + (GY - SURF) * Math.pow(Math.min(1, it.age / rockDur(it)), 2), vx: 0, vy: -rnd(10, 30), l: 0, m: rnd(0.8, 1.6), r: rnd(1, 2.2), c: '' });
        if (it.age >= rockDur(it)) { it.done = true; var rx = it.fx * W; for (var k = 0; k < 9; k++) parts.push({ k: 's', x: rx + rnd(-10, 10), y: GY, vx: rnd(-50, 50), vy: -rnd(10, 60), l: 0, m: rnd(0.4, 0.9), r: rnd(1.4, 3), c: '#7b9c98' }); shake = Math.max(shake, 2.5); buzz(5); }
      }
      if (it.age > 3) it.age = 99;
    }
  }
  function rockDur(it) { return 1.0 + 0.0008 * (GY - SURF); }
  function rockSize(it) { return (11 + it.lv * 1.6) * sc; }
  function drawRock(it, x, y, s, rot) {
    cx.save(); cx.translate(x, y); cx.rotate(rot);
    var pts = [], n = 8, k, a, r;
    for (k = 0; k < n; k++) { a = k / n * 6.2832; r = s * (0.78 + 0.22 * Math.sin(it.seed * 3 + k * 2.3)); pts.push([Math.cos(a) * r * 1.3, Math.min(Math.sin(a) * r * 0.85 - s * 0.5, s * 0.04)]); }
    var g = cx.createLinearGradient(0, -s * 1.2, 0, 0); g.addColorStop(0, '#6d8e92'); g.addColorStop(1, '#2d474b');
    cx.fillStyle = g; cx.beginPath(); cx.moveTo(pts[0][0], pts[0][1]); for (k = 1; k < n; k++) cx.lineTo(pts[k][0], pts[k][1]); cx.closePath(); cx.fill();
    cx.strokeStyle = 'rgba(255,255,255,.16)'; cx.lineWidth = 1.2; cx.stroke();
    cx.fillStyle = 'rgba(255,255,255,.12)'; cx.beginPath(); cx.ellipse(-s * 0.25, -s * 0.78, s * 0.42, s * 0.16, -0.3, 0, 6.28); cx.fill();
    cx.fillStyle = it.col; cx.globalAlpha = 0.42; cx.beginPath(); cx.ellipse(s * 0.2, -s * 0.9, s * 0.5, s * 0.18, 0.2, 0, 6.28); cx.fill(); cx.globalAlpha = 1;
    cx.restore();
  }
  var snails = [];
  function drawSnail(x, y, s, f, stretch) {
    cx.save(); cx.translate(x, y); cx.scale(f * s, s);
    cx.fillStyle = '#c9b48a'; cx.beginPath(); cx.ellipse(1 + stretch, -1.8, 9 + stretch, 2.6, 0, 0, 6.28); cx.fill();
    cx.strokeStyle = '#c9b48a'; cx.lineWidth = 1.2; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(8 + stretch * 2, -3); cx.lineTo(11 + stretch * 2, -9); cx.moveTo(6 + stretch * 2, -3); cx.lineTo(7 + stretch * 2, -9); cx.stroke();
    cx.fillStyle = '#2a1a0c'; cx.beginPath(); cx.arc(11 + stretch * 2, -9, 1.1, 0, 6.28); cx.arc(7 + stretch * 2, -9, 1.1, 0, 6.28); cx.fill();
    cx.fillStyle = SNAIL.color; cx.beginPath(); cx.arc(-2, -8, 7, 0, 6.28); cx.fill();
    cx.strokeStyle = '#6e4320'; cx.lineWidth = 1.4; cx.beginPath(); for (var a = 0; a < 11; a += 0.35) { var r = 6.4 - a * 0.55; var px = -2 + Math.cos(a) * r, py = -8 + Math.sin(a) * r; if (a) cx.lineTo(px, py); else cx.moveTo(px, py); } cx.stroke();
    cx.restore();
  }
  function drawSnails(dt) {
    var want = titleOn || !st.snails || st.S < 0.5 ? 0 : Math.min(st.snailMode === 2 ? 16 : 8, Math.max(2, Math.round(2.2 * Math.log10(st.S + 1))));
    while (snails.length < want) snails.push({ fx: Math.random(), dy: rnd(0, 12), f: Math.random() < 0.5 ? -1 : 1, ph: rnd(0, 6.28), v: rnd(3, 8) });
    if (snails.length > want) snails.length = want;
    for (var i = 0; i < snails.length; i++) {
      var n = snails[i], st2 = 0;
      if (S.motion) { n.ph += dt * 1.6; var push = Math.max(0, Math.sin(n.ph)); st2 = push * 1.6; n.fx += n.f * n.v * push * 2 * dt / W; if (n.fx < 0.02) n.f = 1; if (n.fx > 0.98) n.f = -1; }
      drawSnail(n.fx * W, GY + 2 + n.dy, sc * 1.05, n.f, st2);
    }
  }
  // The pike waits low among the rocks, lunges at a passing minnow, then drifts back.
  var pikes = [];
  function pikeHome(i) {
    var rocks = env.filter(function (it) { return it.k === 'rock'; });
    var fx = rocks.length ? rocks[(i * 7 + 1) % rocks.length].fx : (i ? 0.78 : 0.24);
    if (i && pikes.length && Math.abs(fx - pikes[0].hx / W) < 0.25) fx = (pikes[0].hx / W + 0.5) % 1;
    return clamp(fx, 0.1, 0.9) * W;
  }
  function drawPikes(dt) {
    var want = titleOn || !st.pike || st.tiers < 4 || st.N[2] < 1 ? 0 : st.pikeMode | 0;
    while (pikes.length < want) { var hx = pikeHome(pikes.length); pikes.push({ x: hx, y: GY - 34 * sc, hx: hx, f: Math.random() < 0.5 ? -1 : 1, next: rnd(2, 6), move: rnd(2, 5), lift: 34 + pikes.length * 16, tg: null, gulp: 0, ph: rnd(0, 6.28) }); }
    if (pikes.length > want) pikes.length = want;
    for (var i = 0; i < pikes.length; i++) {
      var k = pikes[i], reach = 52 * sc;
      if (S.motion) {
        k.ph += dt * (k.tg ? 13 : 2 + Math.min(6, Math.abs(k.hx - k.x) / 30)); k.next -= dt; k.move -= dt;
        // every few seconds it swims off to a new lurking spot
        if (k.move <= 0 && !k.tg) { k.move = rnd(2, 5); k.hx = clamp(k.x + (Math.random() < 0.5 ? -1 : 1) * rnd(60, 220) * sc, W * 0.08, W * 0.92); k.lift = rnd(26, 130); } k.gulp = Math.max(0, k.gulp - dt);
        if (!k.tg && k.next <= 0) { k.tg = nearest(ents[2], k.x, k.y, 300 * sc, 0.9); k.next = k.tg ? rnd(6, 11) : 1; k.chase = 0; }
        if (k.tg) {
          var ty = k.tg.y + Math.sin(k.tg.ph * 0.25) * 8, dx = k.tg.x - k.x, dy = ty - k.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
          k.f = dx < 0 ? -1 : 1; k.chase += dt;
          if (d < reach) { eatPrey(2, k.tg, k.tg.x, ty, false); k.tg = null; k.gulp = 0.4; }
          else if (k.tg.fade < 0.9 || k.chase > 1.6) k.tg = null;
          else { k.x += dx / d * 340 * sc * dt; k.y += dy / d * 340 * sc * dt; }
        } else {
          var hy = Math.max(SURF + 30, GY - k.lift * sc) + Math.sin(k.ph * 0.5) * 3, bx = k.hx - k.x;
          if (Math.abs(bx) > 6) k.f = bx < 0 ? -1 : 1;
          k.x += bx * Math.min(1, dt * 0.9); k.y += (hy - k.y) * Math.min(1, dt * 0.9);
        }
      }
      drawPike(k.x, k.y, sc * 1.5, k.f, Math.sin(k.ph) * (k.tg ? 4 : 2), k.gulp > 0 || !!k.tg);
    }
  }
  function drawPike(x, y, s, f, tw, open) {
    cx.save(); cx.translate(x, y); cx.scale(f * s, s);
    cx.fillStyle = '#4d6b2c';
    cx.beginPath(); cx.moveTo(-22, 0); cx.lineTo(-36, -9 + tw); cx.lineTo(-31, tw * 0.6); cx.lineTo(-36, 9 + tw); cx.closePath(); cx.fill();
    cx.beginPath(); cx.moveTo(-18, -6); cx.lineTo(-12, -14); cx.lineTo(-5, -7); cx.closePath(); cx.fill();
    cx.beginPath(); cx.moveTo(-17, 5); cx.lineTo(-13, 12); cx.lineTo(-6, 7); cx.closePath(); cx.fill();
    var g = cx.createLinearGradient(0, -9, 0, 9); g.addColorStop(0, '#3f5a24'); g.addColorStop(0.55, '#83a043'); g.addColorStop(1, '#e3e4b4');
    cx.fillStyle = g; cx.beginPath(); cx.moveTo(-24, 0); cx.quadraticCurveTo(-8, -11, 14, -7); cx.lineTo(33, -1.5); cx.lineTo(19, 1);
    cx.lineTo(32, open ? 7 : 2.5); cx.quadraticCurveTo(8, 11, -24, 0); cx.fill();
    cx.fillStyle = 'rgba(236,240,170,.55)';
    for (var i = 0; i < 9; i++) { cx.beginPath(); cx.ellipse(-18 + i * 3.8, (i % 3) * 3 - 3, 1.8, 0.9, 0.4, 0, 6.28); cx.fill(); }
    cx.fillStyle = '#ffd04d'; cx.beginPath(); cx.arc(18, -3.6, 2.2, 0, 6.28); cx.fill();
    cx.fillStyle = '#14210c'; cx.beginPath(); cx.arc(18.5, -3.6, 1.1, 0, 6.28); cx.fill();
    cx.restore();
  }
  // how far below the mud line something is rooted: 0 to 28, fixed for each plant
  function depth(seed) { return (Math.abs(seed) * 7.31 % 1) * 28; }
  function drawEnvBottom() {
    var i, it, x, k;
    for (i = 0; i < env.length; i++) {
      it = env[i]; if (it.age < 0) continue; x = it.fx * W;
      if (it.k === 'kelp') {
        var gr = ease(it.age / 1.6), h = (20 + it.lv * 3.2) * sc * gr, sw = S.motion ? Math.sin(clock * 0.9 + it.seed) * 5 : 0;
        var ky = GY + depth(it.seed + i * 0.37) * sc;
        cx.strokeStyle = it.col; cx.globalAlpha = 0.82; cx.lineCap = 'round';
        for (k = -1; k <= 1; k++) { cx.lineWidth = 2.6 * sc; cx.beginPath(); cx.moveTo(x + k * 5 * sc, ky); cx.quadraticCurveTo(x + k * 7 * sc + sw, ky - h * 0.5, x + k * 9 * sc + sw * 1.6, ky - h * (1 - Math.abs(k) * 0.22)); cx.stroke(); }
        cx.globalAlpha = 1;
      } else if (it.k === 'rock') {
        var rs = rockSize(it), rest = GY + 2 + it.fy * 12;
        if (it.done) drawRock(it, x, rest, rs, (it.fy - 0.5) * 0.3);
        else { var p = Math.pow(clamp(it.age / rockDur(it), 0, 1), 2); drawRock(it, x + Math.sin(it.age * 5) * 3 * (1 - p), lerp(SURF, rest, p), rs, (1 - p) * 0.9 * (it.fy > 0.5 ? 1 : -1)); }
      }
    }
  }
  function drawEnvOrbs() {
    for (var i = 0; i < env.length; i++) {
      var it = env[i]; if (it.k !== 'orb' || it.age < 0) continue;
      var f = ease(it.age / 1.2), x = it.fx * W + (S.motion ? Math.sin(clock * 0.5 + it.seed) * 10 : 0), y = GY - (34 + 90 * it.fy) * sc + (S.motion ? Math.sin(clock * 0.8 + it.seed * 2) * 8 : 0);
      cx.fillStyle = it.col; cx.globalAlpha = 0.16 * f; cx.beginPath(); cx.arc(x, y, 10 * sc, 0, 6.28); cx.fill();
      cx.globalAlpha = 0.9 * f; cx.beginPath(); cx.arc(x, y, 2.5 * sc, 0, 6.28); cx.fill(); cx.globalAlpha = 1;
    }
  }
  function drawEnvSurface(nt) {
    var i, it, x, n = 0;
    for (i = 0; i < env.length; i++) {
      it = env[i]; if (it.k !== 'pad' || it.age < 0) continue; x = it.fx * W; var g = ease(it.age / 0.8), pw = (15 + (it.fy * 7)) * sc * g;
      cx.fillStyle = 'rgba(22,80,50,.9)'; cx.beginPath(); cx.ellipse(x, SURF + 6.5, pw + 1.5, 4.8 * sc * g, 0, 0, 6.28); cx.fill();
      cx.fillStyle = 'rgba(58,150,90,.95)'; cx.beginPath(); cx.ellipse(x, SURF + 5, pw, 3.6 * sc * g, 0, 0, 6.28); cx.fill();
      cx.strokeStyle = 'rgba(20,70,44,.7)'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(x, SURF + 5); cx.lineTo(x + pw * 0.85, SURF + 3.6); cx.stroke();
      if (it.lv % 4 === 3) { cx.fillStyle = '#ffd9e6'; cx.beginPath(); cx.arc(x - pw * 0.3, SURF + 2.4, 3 * sc * g, 0, 6.28); cx.fill(); cx.fillStyle = '#ffe27a'; cx.beginPath(); cx.arc(x - pw * 0.3, SURF + 2.4, 1.1 * sc * g, 0, 6.28); cx.fill(); }
    }
  }
  function drawShafts(nt) {
    var base = [0.16, 0.6], i, it, list = [];
    base.forEach(function (b) { list.push([b, 1]); });
    for (i = 0; i < env.length; i++) { it = env[i]; if (it.k === 'ray' && it.age >= 0) list.push([it.fx, ease(it.age / 1.5)]); }
    for (i = 0; i < list.length; i++) {
      var sx = W * list[i][0] + (S.motion ? Math.sin(clock * 0.2 + i * 1.7) * 26 : 0), a = (0.028 + 0.05 * (1 - nt)) * list[i][1];
      cx.fillStyle = 'rgba(255,244,200,' + a.toFixed(3) + ')';
      cx.beginPath(); cx.moveTo(sx, SURF); cx.lineTo(sx + 56 * sc, SURF); cx.lineTo(sx + 210 * sc, GY); cx.lineTo(sx + 84 * sc, GY); cx.closePath(); cx.fill();
    }
  }

  /* ---------- the jar: pours in new animals ---------- */
  function queueJar(tier, n) { jarQ[tier] = Math.max(jarQ[tier] || 0, n); jarQT = clock; }
  function noteUp(id) { var u = UP[id]; if (u && (u.kind === 'eff' || u.kind === 'vit')) queueJar(u.tier, 1); }
  function jarPose() {
    var t = jar.t, d = jar.dur, J = Math.max(0.95, sc);
    var inn = ease(t / 0.5), out = ease((t - (d - 0.55)) / 0.5);
    var tilt = ease((t - 0.5) / 0.6) * (1 - ease((t - (d - 1.15)) / 0.5)) * 1.95;
    var x = lerp(-70, 56 * J, inn) - out * (56 * J + 90), y = 120 * J + 8;
    var pour = (tilt > 1.6) ? clamp((t - 1.1) / (d - 2.35), 0, 1) : 0;
    var mouthL = [0, -34 * J], ca = Math.cos(tilt), sa = Math.sin(tilt);
    return { x: x, y: y, J: J, tilt: tilt, pour: pour, mx: x + mouthL[0] * ca - mouthL[1] * sa, my: y + mouthL[0] * sa + mouthL[1] * ca };
  }
  function jarStep(dt) {
    if (!jar && jarQT >= 0 && clock - jarQT > 0.9 && !titleOn && !(drag && drag.moved)) {
      var crit = [], keys = Object.keys(jarQ).slice(0, 3);
      keys.forEach(function (k) { var n = jarQ[k] === 2 ? 5 : 3; for (var i = 0; i < n; i++) crit.push({ t: +k, at: 0, x: 0, y: 0, vx: 0, vy: 0, rot: rnd(0, 6.28), sp: rnd(-4, 4), st: 0 }); });
      for (var a = crit.length - 1; a > 0; a--) { var b = Math.floor(Math.random() * (a + 1)), tmp = crit[a]; crit[a] = crit[b]; crit[b] = tmp; }
      crit.forEach(function (c, i) { c.at = 1.2 + i * 0.17; });
      jar = { t: 0, dur: 3.6 + Math.min(1.4, crit.length * 0.09), crit: crit, pre: camT, drops: [] };
      jarQ = {}; jarQT = -1; camT = Math.max(camT, jarCam());
    }
    if (!jar) return;
    jar.t += dt; var P = jarPose();
    if (P.pour > 0) for (var n = 0; n < 2; n++) jar.drops.push({ x: P.mx + rnd(-2, 2), y: P.my, vx: rnd(55, 105), vy: rnd(-10, 30), r: rnd(1.6, 2.8) });
    for (var dI = jar.drops.length - 1; dI >= 0; dI--) { var dp = jar.drops[dI]; dp.vy += 430 * dt; dp.x += dp.vx * dt; dp.y += dp.vy * dt; if (dp.y >= SURF + viewY()) { ripples.push({ x: dp.x, y: SURF + 3, r: 2, a: 0.45, rain: 1 }); jar.drops.splice(dI, 1); } }
    jar.crit.forEach(function (c) {
      if (!c.st && jar.t >= c.at) { c.st = 1; c.x = P.mx; c.y = P.my; c.vx = rnd(60, 120); c.vy = rnd(-30, 30); }
      if (c.st === 1) {
        c.vy += 430 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.sp * dt;
        if (c.y >= SURF + viewY()) { c.st = 2; ripples.push({ x: c.x, y: SURF + 3, r: 3, a: 0.7 }); for (var k = 0; k < 8; k++) parts.push({ k: 's', x: c.x, y: SURF, vx: rnd(-60, 60), vy: -rnd(30, 110), l: 0, m: rnd(0.4, 0.8), r: rnd(1.2, 2.6), c: 'rgba(170,230,255,.9)' }); Snd.init(); Snd.stir(1); }
      }
    });
    if (jar.t >= jar.dur) { camT = Math.min(camT, Math.max(jar.pre, 0)); jar = null; }
  }
  // Each is drawn around 0,0 facing right, at pond scale
  function oval(x, y, rx, ry, rot, col) { cx.fillStyle = col; cx.beginPath(); cx.ellipse(x, y, rx, ry, rot, 0, 6.28); cx.fill(); }
  function stroke(col, w, pts) { cx.strokeStyle = col; cx.lineWidth = w; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(pts[0], pts[1]); for (var i = 2; i < pts.length; i += 4) cx.quadraticCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]); cx.stroke(); }
  function fleaArt(ph) {   // a water flea (Daphnia): see-through shell, one big eye, branched rowing antennae
    var row = Math.sin(ph) * 2.2;
    stroke('rgba(255,200,170,.9)', 0.8, [1.6, -2.4, 4, -6, 6.6, -5.4 + row]); stroke('rgba(255,200,170,.9)', 0.7, [4, -4.9 + row * 0.4, 4.6, -7.4, 5.2, -8 + row]);
    stroke('rgba(255,200,170,.85)', 0.8, [-1.4, -2.6, -3.6, -6.4, -6.2, -5.6 - row]); stroke('rgba(255,200,170,.85)', 0.7, [-3.4, -5.1 - row * 0.4, -4.4, -7.4, -4.8, -8.2 - row]);
    stroke('rgba(255,170,130,.9)', 0.8, [-2.6, 2.8, -5, 4.4, -7.2, 6.2]);
    oval(-0.4, 0.3, 3.7, 4.3, -0.5, 'rgba(255,143,94,.82)'); oval(2.2, -2.1, 2.3, 2.1, 0, '#ffab80');
    stroke('rgba(150,60,30,.75)', 1, [2.4, -0.6, -2.4, -1.2, -1.4, 2.6]);
    for (var i = 0; i < 3; i++) stroke('rgba(255,215,190,.8)', 0.6, [0.6 + i, 2.4 - i * 0.7, 2.4 + i, 3.6, 2 + i + Math.sin(ph * 2 + i), 4.8 - i * 0.6]);
    oval(2.9, -2.4, 1.15, 1.15, 0, '#1a0b06'); oval(3.3, -2.8, 0.35, 0.35, 0, '#fff');
  }
  function minnowArt(tw, ch, gulp) {
    var tail = -14 * ch;
    cx.fillStyle = '#3b8fd6'; cx.beginPath(); cx.moveTo(-6, 0); cx.quadraticCurveTo(-10, -1, tail, -4.6 + tw * ch); cx.quadraticCurveTo(-10.5 * ch, tw * ch * 0.6, tail, 4.6 + tw * ch); cx.quadraticCurveTo(-10, 1, -6, 0); cx.fill();
    stroke('rgba(214,239,255,.7)', 0.35, [-8, -0.4, -10, -1.4, tail + 1.4, -3.4 + tw * ch]); stroke('rgba(214,239,255,.7)', 0.35, [-8, 0.4, -10, 1.4, tail + 1.4, 3.4 + tw * ch]);
    cx.fillStyle = '#4aa2ec'; cx.beginPath(); cx.moveTo(-2.5, -2.8); cx.quadraticCurveTo(-1, -6.4, 2.6, -3); cx.fill();
    cx.beginPath(); cx.moveTo(-3.5, 2.4); cx.quadraticCurveTo(-3, 5.4, 0, 3); cx.fill();
    var g = cx.createLinearGradient(0, -3.5, 0, 3.5); g.addColorStop(0, '#3f97e6'); g.addColorStop(0.5, '#86ccff'); g.addColorStop(1, '#eef9ff');
    cx.fillStyle = g; cx.beginPath(); cx.moveTo(-8, -0.8); cx.quadraticCurveTo(0, -5.4, 8.6, -0.2); cx.quadraticCurveTo(1, 5.2, -8, 0.8); cx.closePath(); cx.fill();
    stroke('rgba(24,70,110,.75)', 0.7, [-7, 0, -1, -0.4, 3.4, -0.2]);
    stroke('rgba(24,70,110,.6)', 0.5, [3.2, -2.7, 1.8, 0, 3.4, 2.5]);
    stroke('rgba(59,143,214,.95)', 0.9, [1.8, 1.2, 0, 2.6, -1.4, 3.4 + tw * 0.25]);
    oval(5.3, -0.9, 1.35, 1.35, 0, '#fff'); oval(5.6, -0.9, 0.85, 0.85, 0, '#0b2530'); oval(5.9, -1.2, 0.3, 0.3, 0, '#fff');
    if (gulp > 0) oval(8.4, 0.5, 1.6, 1.6, 0, '#ff9a8a'); else stroke('rgba(24,70,110,.7)', 0.45, [8.4, 0.2, 7.4, 0.9, 6.4, 0.9]);
  }
  // Heron body, wing and tail around 0,0 (its middle)
  function heronBody() {
    cx.fillStyle = '#9fb0b2'; cx.beginPath(); cx.moveTo(-4, 9); cx.quadraticCurveTo(-13, 17, -15, 25); cx.quadraticCurveTo(-7, 20, -1, 14); cx.fill();
    oval(0, 0, 10, 16, 0.35, TIERS[4].color); oval(-3, 2, 6, 11.5, 0.35, '#c7d0cf');
    for (var i = 0; i < 4; i++) stroke('rgba(80,100,108,.7)', 0.7, [-6 + i * 2.6, -4 + i * 2.2, -8 + i * 1.6, 6 + i, -10 + i * 2, 13 + i * 0.6]);
    stroke('rgba(80,100,108,.55)', 0.7, [-1, -9, -8, -1, -6, 8]);
    for (i = 0; i < 3; i++) stroke('#efe8d6', 0.8, [4 + i * 1.6, -8 + i, 6 + i * 1.8, -2, 5 + i * 2, 4 - i]);
  }
  function heronHead() {   // around the middle of the head; the bill points right
    stroke('#2b3a42', 1.3, [1.5, -2.4, -3, -4.6, -10, -2.8]);
    cx.fillStyle = '#ffcf5a'; cx.beginPath(); cx.moveTo(0, -1.8); cx.quadraticCurveTo(8, -1, 17.5, 1); cx.lineTo(0, 2.9); cx.closePath(); cx.fill();
    stroke('rgba(150,95,20,.8)', 0.5, [2, 0.9, 9, 0.9, 16, 1.1]);
    oval(0, 0, 3.8, 3.4, 0, TIERS[4].color); stroke('#2b3a42', 1.1, [-2.6, -2, 0, -2.8, 3.4, -1.3]);
    oval(1.6, -0.5, 1.25, 1.25, 0, '#ffd04d'); oval(1.9, -0.5, 0.65, 0.65, 0, '#15222a');
  }
  function eagleArt(fl) {   // fl: wings from -1 (down) to 1 (up)
    [1, -1].forEach(function (d) {
      var tx = d * 26, ty = -3 - fl * 10, i;
      var top = [d * 2, 0, d * 14, -12 - fl * 8, tx, ty], low = [d * 2, 3, d * 15, -2 - fl * 5, tx, ty];
      function at(c, u) { var v = 1 - u; return [v * v * c[0] + 2 * v * u * c[2] + u * u * c[4], v * v * c[1] + 2 * v * u * c[3] + u * u * c[5]]; }
      function between(u, f) { var a = at(top, u), b = at(low, u); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
      // finger feathers turn with the wing tip
      cx.save(); cx.translate(tx, ty); cx.rotate(Math.atan2(ty - (top[3] + low[3]) / 2, d * 11.5) + (d < 0 ? Math.PI : 0)); cx.scale(d, 1);
      cx.fillStyle = '#4a2f1a'; for (i = 0; i < 4; i++) { var fy = (i - 1.5) * 1.1; cx.beginPath(); cx.moveTo(-5, fy - 0.9); cx.lineTo(5.5 - Math.abs(i - 1) * 1.4, fy * 2.1); cx.lineTo(-5, fy + 0.9); cx.fill(); }
      cx.restore();
      cx.save(); cx.fillStyle = '#6b4526'; cx.beginPath(); cx.moveTo(top[0], top[1]); cx.quadraticCurveTo(top[2], top[3], tx, ty); cx.quadraticCurveTo(low[2], low[3], low[0], low[1]); cx.fill();
      cx.clip();   // feather lines stay inside the wing at every angle
      var p0 = between(0.05, 0.22), p1 = between(0.45, 0.22), p2 = between(0.85, 0.3);
      stroke('#8a5d34', 1.4, [p0[0], p0[1], 2 * p1[0] - (p0[0] + p2[0]) / 2, 2 * p1[1] - (p0[1] + p2[1]) / 2, p2[0], p2[1]]);
      for (i = 1; i < 5; i++) { var a = between(0.1 + i * 0.17, 0.3), m = between(0.13 + i * 0.17, 0.7), b = between(0.17 + i * 0.17, 1.1); stroke('rgba(30,16,6,.55)', 0.5, [a[0], a[1], m[0], m[1], b[0], b[1]]); }
      cx.restore();
    });
    cx.fillStyle = '#f4efe0'; cx.beginPath(); cx.moveTo(-6, 0.5); cx.lineTo(-15, -3); cx.quadraticCurveTo(-16.5, 1, -15, 5); cx.lineTo(-6, 2.5); cx.fill();
    stroke('rgba(120,110,90,.6)', 0.4, [-7, 1.2, -11, 0.2, -15, -0.6]); stroke('rgba(120,110,90,.6)', 0.4, [-7, 1.8, -11, 2, -15, 2.8]);
    oval(0, 0.3, 8.4, 3.8, 0, '#5a3a20'); oval(-1, -0.6, 5.5, 1.8, 0, '#7a5030');
    oval(8, -1.2, 3.5, 3.2, 0, '#fbf8ee');
    cx.fillStyle = '#ffcf5a'; cx.beginPath(); cx.moveTo(10.4, -2.4); cx.quadraticCurveTo(14.6, -2, 14, 1.8); cx.quadraticCurveTo(12.8, 0.2, 10.4, 0.6); cx.fill();
    stroke('#3a2512', 0.7, [7.4, -3.1, 9, -3.3, 10.4, -2.3]); oval(9.2, -1.7, 0.85, 0.85, 0, '#1b1206'); oval(9.45, -2, 0.28, 0.28, 0, '#fff');
  }
  function miniCritter(t, x, y, s, rot) {
    cx.save(); cx.translate(x, y); cx.rotate(rot); cx.scale(s, s);
    if (t === 0) { cx.strokeStyle = TIERS[0].color; cx.lineWidth = 2.6; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(0, 8); cx.quadraticCurveTo(5, 0, 0, -9); cx.stroke(); cx.fillStyle = 'rgba(150,255,170,.8)'; cx.beginPath(); cx.arc(0, -9, 2.4, 0, 6.28); cx.fill(); }
    else if (t === 1) fleaArt(performance.now() / 120);
    else if (t === 2) minnowArt(Math.sin(performance.now() / 90) * 2.4, 1, 0);
    else if (t === 3) { cx.restore(); drawFrog(x, y + 8 * s, s * 0.6, 1, { air: 1, ph: 0 }); return; }
    else if (t === 6) { cx.restore(); drawSnail(x, y + 5 * s, s, 1, 0); return; }
    else if (t === 4) { cx.save(); cx.translate(0, 2); cx.scale(0.55, 0.55); heronBody(); cx.restore(); stroke(TIERS[4].color, 2.4, [2, -5, -4, -14, 4, -18]); cx.save(); cx.translate(4, -18); cx.scale(0.75, 0.75); heronHead(); cx.restore(); }
    else eagleArt(0.2);
    cx.restore();
  }
  function drawJar() {
    if (!jar) { if (fxDirty) { fxc.clearRect(0, 0, W, H); fxDirty = false; } return; }
    var main = cx; cx = fxc; fxDirty = true; fxc.clearRect(0, 0, W, H);
    var P = jarPose(), J = P.J, i;
    cx.save(); cx.translate(P.x, P.y); cx.rotate(P.tilt);
    // glass body + neck
    cx.beginPath(); cx.moveTo(-21 * J, -22 * J); cx.quadraticCurveTo(-21 * J, -30 * J, -13 * J, -30 * J); cx.lineTo(-13 * J, -34 * J); cx.lineTo(13 * J, -34 * J); cx.lineTo(13 * J, -30 * J); cx.quadraticCurveTo(21 * J, -30 * J, 21 * J, -22 * J); cx.lineTo(21 * J, 22 * J); cx.quadraticCurveTo(21 * J, 30 * J, 13 * J, 30 * J); cx.lineTo(-13 * J, 30 * J); cx.quadraticCurveTo(-21 * J, 30 * J, -21 * J, 22 * J); cx.closePath();
    cx.fillStyle = 'rgba(190,235,250,.16)'; cx.fill();
    cx.save(); cx.clip(); cx.rotate(-P.tilt);
    var lv = lerp(-8, 30, P.pour) * J; cx.fillStyle = 'rgba(70,175,235,.62)'; cx.fillRect(-60, lv, 120, 90);
    cx.fillStyle = 'rgba(190,240,255,.5)'; cx.fillRect(-60, lv, 120, 1.6);
    var left = jar.crit.filter(function (c) { return !c.st; });
    left.forEach(function (c, k) { var px = (((k * 0.37) % 1) - 0.5) * 26 * J, py = lv + 10 * J + ((k * 0.61) % 1) * 12 * J; if (py < 26 * J) miniCritter(c.t === 3 ? 1 : c.t, px, Math.min(py, 24 * J), 0.55 * J, 0); });
    cx.restore();
    cx.strokeStyle = 'rgba(225,250,255,.8)'; cx.lineWidth = 2; cx.stroke();
    cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.lineWidth = 2.4; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(-15 * J, -18 * J); cx.lineTo(-15 * J, 14 * J); cx.stroke();
    cx.fillStyle = '#c9a24a'; cx.fillRect(-15 * J, -38 * J, 30 * J, 5 * J); cx.fillStyle = '#e8c870'; cx.fillRect(-15 * J, -38 * J, 30 * J, 1.8 * J);
    cx.restore();
    cx.fillStyle = 'rgba(130,215,255,.9)'; jar.drops.forEach(function (d) { cx.beginPath(); cx.arc(d.x, d.y, d.r, 0, 6.28); cx.fill(); });
    jar.crit.forEach(function (c) { if (c.st === 1) miniCritter(c.t, c.x, c.y, 0.85 * J, c.rot); });
    cx = main;
  }

  /* ---------- frog ---------- */
  function drawFrog(x, y, s, f, o) {
    var air = o.air || 0, gl = o.gulp || 0, br = 0.5 + 0.5 * Math.sin(o.ph || 0);
    var dark = '#47711c', mid = '#78aa2c', lite = '#aedb48', belly = '#eaf4b0', line = '#26420e';
    cx.save(); cx.translate(x, y); cx.scale(f * s * (1 + 0.1 * gl) * (1 + 0.08 * air), s * (1 + 0.08 * gl - 0.1 * air));
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    function leg(dx, col) {
      var kx = -15 - 6 * air + dx, ky = -5 - 2 * air, ax = -2 - 19 * air + dx, ay = -0.8 - 3 * air, td = air > 0.5 ? -1 : 1;
      cx.fillStyle = col; cx.beginPath(); cx.ellipse(-9 + dx - 3 * air, -8 + 2 * air, 8.5, 5.4, -0.45 + 0.35 * air, 0, 6.28); cx.fill();
      cx.strokeStyle = col; cx.lineWidth = 3.4; cx.beginPath(); cx.moveTo(-13 - 3 * air + dx, -6); cx.lineTo(kx, ky + 1); cx.lineTo(ax, ay); cx.stroke();
      cx.fillStyle = col; cx.beginPath(); cx.moveTo(ax, ay - 1.4); cx.lineTo(ax + td * 6.4, ay - 2.4); cx.lineTo(ax + td * 7.2, ay + 0.6); cx.lineTo(ax + td * 5.6, ay + 1.9); cx.lineTo(ax, ay + 1.5); cx.fill();
      cx.strokeStyle = line; cx.lineWidth = 0.9; cx.beginPath(); cx.moveTo(ax, ay - 0.6); cx.lineTo(ax + td * 7, ay - 2.2); cx.moveTo(ax, ay + 0.2); cx.lineTo(ax + td * 7.4, ay + 0.6); cx.moveTo(ax, ay + 0.8); cx.lineTo(ax + td * 5.8, ay + 1.9); cx.stroke();
    }
    leg(3, dark);
    var g = cx.createLinearGradient(0, -20, 0, 0); g.addColorStop(0, lite); g.addColorStop(0.55, mid); g.addColorStop(1, dark);
    cx.fillStyle = g; cx.beginPath(); cx.ellipse(0, -9, 13.5, 8.8, -0.08, 0, 6.28); cx.fill();
    cx.fillStyle = belly; cx.beginPath(); cx.ellipse(3, -4.4, 9.5, 3.8, 0, 0.1, Math.PI - 0.1); cx.fill();
    cx.fillStyle = 'rgba(30,62,10,.5)'; [[-6, -14, 3.1, 1.9], [-0.5, -16.4, 2.6, 1.5], [-10, -10, 2.4, 1.5], [3.4, -14.6, 1.8, 1.2], [-4, -9, 1.9, 1.2]].forEach(function (p) { cx.beginPath(); cx.ellipse(p[0], p[1], p[2], p[3], 0.3, 0, 6.28); cx.fill(); });
    cx.strokeStyle = 'rgba(210,245,120,.55)'; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(-12, -11); cx.quadraticCurveTo(-4, -17.5, 5, -17.4); cx.stroke();
    leg(0, mid);
    cx.strokeStyle = mid; cx.lineWidth = 3.2; cx.beginPath(); cx.moveTo(6, -5.5); cx.lineTo(8.4 + 2 * air, -0.4 - 2 * air); cx.stroke();
    cx.strokeStyle = line; cx.lineWidth = 0.9; cx.beginPath(); cx.moveTo(8.4 + 2 * air, -0.4 - 2 * air); cx.lineTo(12 + 2 * air, 0.2 - 2 * air); cx.moveTo(8.4 + 2 * air, -0.4 - 2 * air); cx.lineTo(11 + 2 * air, 1.2 - 2 * air); cx.stroke();
    // head
    var hg = cx.createLinearGradient(0, -18, 0, -6); hg.addColorStop(0, lite); hg.addColorStop(1, mid);
    cx.fillStyle = hg; cx.beginPath(); cx.ellipse(9.6, -11.4, 7.8, 5.7, -0.1, 0, 6.28); cx.fill();
    cx.fillStyle = 'rgba(255,255,255,.17)'; cx.beginPath(); cx.ellipse(2, -16, 6, 1.7, -0.1, 0, 6.28); cx.fill();
    cx.fillStyle = 'rgba(255,170,150,' + (0.55 * (0.4 + br * 0.6)).toFixed(2) + ')'; cx.beginPath(); cx.ellipse(12.2, -7.4, 3 + 1.1 * br, 2 + 1.1 * br, 0, 0, 6.28); cx.fill();
    // eyes
    function eye(ex, ey, r) {
      cx.fillStyle = mid; cx.beginPath(); cx.arc(ex, ey, r, 0, 6.28); cx.fill();
      cx.strokeStyle = line; cx.lineWidth = 0.8; cx.stroke();
      if (o.blink) { cx.strokeStyle = line; cx.lineWidth = 1.4; cx.beginPath(); cx.moveTo(ex - r * 0.7, ey + r * 0.1); cx.lineTo(ex + r * 0.7, ey + r * 0.1); cx.stroke(); return; }
      cx.fillStyle = '#efc63c'; cx.beginPath(); cx.arc(ex, ey, r * 0.74, 0, 6.28); cx.fill();
      cx.fillStyle = '#0d1608'; cx.beginPath(); cx.ellipse(ex, ey, r * 0.56, r * 0.26, 0, 0, 6.28); cx.fill();
      cx.fillStyle = 'rgba(255,255,255,.9)'; cx.beginPath(); cx.arc(ex - r * 0.25, ey - r * 0.3, r * 0.2, 0, 6.28); cx.fill();
    }
    eye(6.6, -17.6, 2.7); eye(11.4, -17.2, 3.5);
    cx.fillStyle = line; cx.beginPath(); cx.arc(15.6, -13.6, 0.75, 0, 6.28); cx.fill();
    // mouth
    if (o.open) { cx.fillStyle = '#7a1d2b'; cx.beginPath(); cx.moveTo(16.8, -10.4); cx.lineTo(8, -9.4); cx.lineTo(15.4, -5.6); cx.closePath(); cx.fill(); cx.fillStyle = '#ff7d8e'; cx.beginPath(); cx.ellipse(13.6, -8, 3, 1.1, 0.2, 0, 6.28); cx.fill(); }
    else { cx.strokeStyle = line; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(16.8, -10.4); cx.quadraticCurveTo(12, -8.6, 7, -9.6); cx.stroke(); }
    cx.restore();
  }

  var mudC = document.createElement('canvas'), MUD_LIP = 14;
  function buildMud() {
    soilTile = soilPat = burrow = null;
    var w = W + 40, h = Math.max(20, H - GY + MUD_LIP + 24), x, i, n;
    mudC.width = Math.round(w * DPR); mudC.height = Math.round(h * DPR);
    var m = mudC.getContext('2d'); m.setTransform(DPR, 0, 0, DPR, 0, 0); m.clearRect(0, 0, w, h);
    function top(px) { return MUD_LIP + Math.sin(px * 0.013) * 5 + Math.sin(px * 0.047 + 2) * 2.5; }
    m.beginPath(); m.moveTo(0, h); for (x = 0; x <= w + 8; x += 8) m.lineTo(x, top(x)); m.lineTo(w, h); m.closePath();
    var g = m.createLinearGradient(0, MUD_LIP, 0, h); g.addColorStop(0, '#6b4a2b'); g.addColorStop(0.35, '#4a311d'); g.addColorStop(1, '#22160d');
    m.fillStyle = g; m.fill();
    m.save(); m.clip();
    // soft lumps and darker hollows
    n = Math.round(w / 14);
    for (i = 0; i < n; i++) { m.fillStyle = Math.random() < 0.5 ? 'rgba(30,18,8,.35)' : 'rgba(150,108,62,.22)'; m.beginPath(); m.ellipse(rnd(0, w), rnd(MUD_LIP, h), rnd(8, 30), rnd(3, 9), rnd(-0.2, 0.2), 0, 6.28); m.fill(); }
    // grit
    n = Math.round(w * h / 140);
    for (i = 0; i < n; i++) { m.fillStyle = Math.random() < 0.6 ? 'rgba(18,10,4,.45)' : 'rgba(196,152,98,.35)'; m.fillRect(rnd(0, w), rnd(MUD_LIP - 4, h), rnd(1, 2.4), rnd(1, 2)); }
    // half-buried pebbles
    n = Math.round(w / 55);
    for (i = 0; i < n; i++) { var px = rnd(0, w), py = rnd(top(px) + 5, h - 4), r = rnd(2.5, 6.5); m.fillStyle = ['#7d6a55', '#5d5348', '#8a7a62'][i % 3]; m.beginPath(); m.ellipse(px, py, r * 1.35, r * 0.8, 0, 0, 6.28); m.fill(); m.fillStyle = 'rgba(255,235,200,.22)'; m.beginPath(); m.ellipse(px - r * 0.3, py - r * 0.3, r * 0.6, r * 0.25, 0, 0, 6.28); m.fill(); }
    m.restore();
    // wet sheen along the top edge
    m.strokeStyle = 'rgba(190,146,92,.55)'; m.lineWidth = 2; m.beginPath(); for (x = 0; x <= w + 8; x += 8) { if (x) m.lineTo(x, top(x)); else m.moveTo(x, top(x)); } m.stroke();
    if (shoreOn()) {   // fade out before the land's soil takes over
      var fx0 = W * 0.78 + 20, fx1 = W * 0.9 + 20, fade = m.createLinearGradient(fx0, 0, fx1, 0);
      fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, '#000');
      m.globalCompositeOperation = 'destination-out'; m.fillStyle = fade; m.fillRect(fx0, 0, w - fx0, h); m.globalCompositeOperation = 'source-over';
    }
  }

  var motes = [], skaters = [];
  function moteY(m) { return SURF + 16 + m.fy * (GY - SURF - 40) + Math.sin(m.ph) * 5 + m.py; }
  function drawLife(dt) {   // tiny drifting life, there from the first second (decoration only)
    var i, m, move = S.motion ? dt : 0;
    while (motes.length < 46) motes.push({ fx: Math.random(), fy: Math.random(), ph: rnd(0, 6.28), v: rnd(5, 16) * (Math.random() < 0.5 ? -1 : 1), r: rnd(1, 2.6), px: 0, py: 0, k: motes.length % 4 });
    for (i = 0; i < motes.length; i++) {
      m = motes[i]; m.ph += move * 2; m.fx = (m.fx + m.v * move / W + 1) % 1; m.px *= 1 - Math.min(1, move * 2.5); m.py *= 1 - Math.min(1, move * 2.5);
      var x = m.fx * W + m.px, y = moteY(m);
      if (m.k === 0) {   // a little wriggler
        var d = m.v > 0 ? 1 : -1;
        stroke('rgba(170,240,200,.6)', 1.3 * sc, [x, y, x - d * 4 * sc, y + Math.sin(m.ph * 4) * 3 * sc, x - d * 9 * sc, y - Math.sin(m.ph * 4) * 2 * sc]); oval(x, y, 1.7 * sc, 1.7 * sc, 0, 'rgba(200,255,220,.8)');
      } else { oval(x, y, m.r * 2.4 * sc, m.r * 2.4 * sc, 0, 'rgba(150,230,190,.08)'); oval(x, y, m.r * sc, m.r * sc, 0, m.k === 1 ? 'rgba(255,240,170,.55)' : 'rgba(170,240,200,.5)'); }
    }
  }
  function drawSkaters(dt) {   // pond skaters dart about on the surface
    while (skaters.length < 3) skaters.push({ fx: Math.random(), v: 0, wait: rnd(0.3, 1.5), f: Math.random() < 0.5 ? -1 : 1 });
    for (var i = 0; i < skaters.length; i++) {
      var k = skaters[i];
      if (S.motion) {
        k.wait -= dt;
        if (k.wait <= 0) { k.wait = rnd(0.8, 2.6); if (k.fx < 0.08) k.f = 1; else if (k.fx > 0.92) k.f = -1; else if (Math.random() < 0.3) k.f = -k.f; k.v = rnd(70, 150); ripples.push({ x: k.fx * W, y: SURF + 3, r: 2, a: 0.35, rain: 1 }); }
        k.fx += k.f * k.v * dt / W; k.v *= 1 - Math.min(1, dt * 3.5);
      }
      var x = k.fx * W, y = SURF - 1;
      cx.save(); cx.translate(x, y); cx.scale(1.4, 1.4); cx.translate(-x, -y);
      for (var d = -1; d <= 1; d += 2) { stroke('rgba(215,235,230,.85)', 1 * sc, [x, y - 3 * sc, x + d * 6 * sc, y - 8 * sc, x + d * 12 * sc, y + 1]); stroke('rgba(215,235,230,.7)', 0.8 * sc, [x, y - 3 * sc, x + d * 3 * sc, y - 6 * sc, x + d * 6 * sc, y + 1]); }
      oval(x, y - 3 * sc, 5 * sc, 1.9 * sc, 0, '#56857a'); oval(x + k.f * 4.5 * sc, y - 3.6 * sc, 1.7 * sc, 1.5 * sc, 0, '#79aa9c');
      cx.restore();
    }
  }
  function splash(x, y) {   // the first taps make a big splash
    for (var i = 1; i <= 3; i++) ripples.push({ x: x, y: Math.max(y, SURF + 6), r: 4 + i * 12, a: 0.8 - i * 0.15 });
    for (i = 0; i < 16; i++) parts.push({ k: 'b', x: x + rnd(-22, 22), y: y + rnd(-16, 16), vx: rnd(-40, 40), vy: -rnd(30, 90), l: 0, m: rnd(0.8, 1.8), r: rnd(1.5, 5), c: '' });
    spark(x, y, 18, '#c9f4ff');
  }
  function scatter(x, y) {
    var reach = 130 * sc;
    motes.forEach(function (m) {
      var dx = m.fx * W + m.px - x, dy = moteY(m) - y, d = Math.hypot(dx, dy) || 1;
      if (d < reach) { m.px += dx / d * (reach - d) * 0.6; m.py += dy / d * (reach - d) * 0.6; }
    });
  }
  // The whole place is built like a table: water, sand and grass share one top surface with one
  // shoreline, and the cut-through (pond and soil) is its front. The camera can rest anywhere:
  // sx slides from the pond (0) to the shore (1) and never moves the view up or down; ly is the only
  // thing that does (looking up, or digging). Either one opens the top surface out. Left out on CrazyGames until there are creatures to buy there.
  var ashore = false, sx = 0, ly = 0, sxT = 0, lyT = 0, lookMode = false;
  function shoreOn() { return true; }
  function shoreOpen() { return !titleOn && shoreOn() && (st.tiers >= 2 || st.evolutions > 0); }
  function shoreLine() { return H * (H < 520 ? 0.58 : 0.6); }   // where the waterline ends up on screen
  function tip() { return shoreOn() ? Math.max(sx, ly) : 0; }   // away from the plain pond view
  function depthPx() {   // how far the ground is tilted towards us. Only looking up changes it.
    if (!shoreOpen()) return 0;
    return (shoreLine() - H * (H < 520 ? 0.3 : 0.28)) * Math.max(0, ly);   // camera down: no tilt at all
  }
  function dig() { return shoreOn() ? Math.max(0, -ly) * clamp((sx - 0.8) * 5, 0, 1) : 0; }
  function viewY() { return lerp(cam + Math.max(0, ly) * (shoreLine() - SURF - cam), shoreLine() - H * 0.44 - SURF, dig()); }
  function waterX() { return shoreOn() ? W * 1.02 : W; }
  function moveShoreCam(dt) {
    var k = Math.min(1, dt * 6);
    sx += (sxT - sx) * k; ly += (lyT - ly) * k;
    if (!S.motion || Math.abs(sxT - sx) < 0.002) sx = sxT;
    if (!S.motion || Math.abs(lyT - ly) < 0.002) ly = lyT;
  }
  function moveTo(x, y) {
    if (!shoreOpen()) x = y = 0;
    else if ((x > 0 || y !== 0) && !$('#sheet').hidden) $('#shClose').click();
    sxT = clamp(x, 0, 1); lyT = clamp(y, 0, 1); paintShoreUI();   // the soil is all in view with the camera down
  }
  function setLookMode(on) { lookMode = !!on && shoreOpen(); drag = null; paintShoreUI(); }
  function paintShoreUI() {
    var open = shoreOpen(), n = st.evolutions | 0, sheet = !$('#sheet').hidden;
    if (!open && (sxT || lyT || lookMode)) { sxT = lyT = 0; lookMode = false; }
    ashore = sxT > 0.5;
    var c = document.body.classList;
    c.toggle('still', !S.motion); c.toggle('ashore', ashore); c.toggle('atshore', sxT > 0.75 && lyT > -0.3); c.toggle('looking', tip() > 0.02 || dig() > 0.02);
    $('#toShore').hidden = !open || sheet || sxT >= 1; $('#toPond').hidden = !open || sheet || (sxT <= 0 && !lyT);
    $('#lookBtn').hidden = !open || sheet; $('#lookBtn').setAttribute('aria-pressed', lookMode);
    $('#lookBtn').lastChild.textContent = lookMode ? 'Done' : 'Look';
    $('#digBtn').hidden = !open || sheet || sxT < 0.5; var dg = lyT > 0.5 ? 'Look down \u25be' : 'Look up \u25b4'; if ($('#digBtn').textContent !== dg) $('#digBtn').textContent = dg;
    var need = 'Evolutions so far: ' + Math.min(n, LAND_EVO) + ' of ' + LAND_EVO + '.';
    if ($('#shoreNeed').textContent !== need) $('#shoreNeed').textContent = need;
    paintLand();
  }
  // the shoreline on the top surface, from the far edge (p = 0) to the front edge (p = 1)
  function shoreX(p) { var v = 1 - p; return v * v * v * W * 1.23 + 3 * v * v * p * W * 1.15 + 3 * v * p * p * W * 1.2 + p * p * p * W * 1.13; }
  /* ---------- the land: its own food chain, its creatures and its panel ---------- */
  var LICON = [
    '<path d="M8 34c6-12 11 4 17-4s6-18 15-14" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><circle cx="40" cy="15" r="1.8" fill="#06222b"/>',
    '<path d="M7 20l9 6c2-8 10-12 16-10 2-6 9-6 11-1l4 3-5 2c0 12-8 19-18 18-9 0-15-6-17-18z" fill="currentColor"/><circle cx="37" cy="17" r="2" fill="#06222b"/><path d="M22 36v7M30 36v7" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
    '<path d="M6 38c8 6 18 4 16-4s-14-6-12-14 18-2 24-6" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><ellipse cx="37" cy="13" rx="7" ry="5" fill="currentColor"/><circle cx="39" cy="12" r="1.6" fill="#06222b"/>',
    '<path d="M2 14c10 0 17 3 22 12 5-9 12-12 22-12-2 6-6 9-9 9 2 2 2 4 0 5-3 0-7 2-9 5l3 9-7-4-7 4 3-9c-2-3-6-5-9-5-2-1-2-3 0-5-3 0-7-3-9-9z" fill="currentColor"/>'
  ];
  var landSel = -1, landRefs = [], landBuilt = -2;
  function licon(i) { return '<svg class="ico" viewBox="0 0 48 48" aria-hidden="true">' + LICON[i] + '</svg>'; }
  function buildLand() {
    var dock = $('#landDock');
    LAND.forEach(function (d, i) {
      var b = el('button', 'tok', '<span class="tok-i"></span><span class="tok-n num">0</span><span class="tok-s">Steady</span><span class="badge" hidden>!</span>');
      b.style.setProperty('--tc', d.color); b.setAttribute('aria-label', d.name);
      b.addEventListener('click', function () { Snd.tick(); landSel = landSel === i ? -1 : i; paintLand(); });
      dock.appendChild(b);
      landRefs.push({ b: b, i: $('.tok-i', b), n: $('.tok-n', b), s: $('.tok-s', b), badge: $('.badge', b), mode: '' });
    });
    $('#landClose').innerHTML = ico('close');
    $('#landClose').addEventListener('click', function () { landSel = -1; paintLand(); });
  }
  function buildLandPanel(i) {
    var body = $('#landBody'); body.innerHTML = '';
    $('#landTitle').textContent = LAND[i].name;
    body.appendChild(el('p', '', LAND[i].blurb));
    body.appendChild(el('p', 'land-note'));
    if (i >= st.land) {
      var b = el('button', 'land-up', '<b>Bring ' + LAND[i].name.toLowerCase() + ' to the land</b><span class="num"></span>');
      b.id = 'landBuy';
      b.addEventListener('click', function () {
        if (!unlockLand(st)) return;
        Snd.unlock(); buzz([30, 40, 60]); toast(LAND[i].name + ' have arrived!', LAND[i].blurb, 'spark'); landSel = -1; save(); refresh();
      });
      body.appendChild(b);
    } else LUPS.forEach(function (u) {
      if (u.tier !== i) return;
      var b = el('button', 'land-up', '<b>' + u.name + ' <em></em></b><small>' + u.verb + '</small><span class="num"></span>');
      b.dataset.up = u.id;
      b.addEventListener('click', function () { if (buyLand(st, u.id)) { Snd.buy(); buzz(12); bumpBank(); save(); refresh(); } });
      body.appendChild(b);
    });
  }
  function paintLand() {
    var on = shoreOpen() && landOpen(st), eq = st.land ? landEquilibrium(landParams(st), st.land) : null;
    document.body.classList.toggle('landopen', on);
    if (!on || !ashore) landSel = -1;
    LAND.forEach(function (d, i) {
      var r = landRefs[i], mode = i < st.land ? 'live' : i === st.land ? 'next' : 'lockd', num, word, cls = 'tok ' + mode, afford = false;
      if (!r) return;
      if (mode === 'live') {
        var x = st.L[i], to = eq.N[i];
        num = x < 10 ? x.toFixed(1) : fmt(x);
        word = i > eq.top ? 'Dying' : x > to * 1.04 ? 'Falling' : x < to * 0.96 ? 'Growing' : 'Steady';
        if (word === 'Dying' || word === 'Falling') cls += ' falling'; else if (word === 'Growing') cls += ' rising';
      } else if (mode === 'next') { num = fmt(d.unlock); word = 'New'; afford = st.bio >= d.unlock; if (afford) cls += ' afford'; }
      else { num = '???'; word = 'Locked'; }
      var art = mode === 'lockd' ? 'lock' : 'art';
      if (r.mode !== art) { r.i.innerHTML = art === 'lock' ? ico('lock') : licon(i); r.mode = art; }
      r.n.textContent = num; r.s.textContent = word; r.badge.hidden = !(mode === 'live' && word === 'Dying');
      r.b.className = cls + (landSel === i ? ' sel' : ''); r.b.disabled = mode === 'lockd';
    });
    var panel = $('#landPanel'); panel.hidden = landSel < 0;
    if (landSel < 0) { landBuilt = -2; return; }
    var key = landSel * 2 + (landSel < st.land ? 1 : 0), i = landSel;
    if (landBuilt !== key) { buildLandPanel(i); landBuilt = key; }
    var note = $('#landBody .land-note'), prey = i ? LAND[i - 1].name.toLowerCase() : '';
    if (i >= st.land) {
      $('#landSub').textContent = '';
      note.textContent = i ? 'They will hunt your ' + prey + ', so keep those plentiful.' : 'Your first land creatures.';
      var buy = $('#landBuy'); buy.disabled = st.bio < LAND[i].unlock; $('span', buy).textContent = fmt(LAND[i].unlock);
      return;
    }
    $('#landSub').textContent = '+' + fmt(LAND[i].value * st.L[i] * derive(st).income) + '/s';
    note.textContent = i > eq.top ? 'Not enough ' + prey + ' to live on. Upgrade the ' + LAND[i].name.toLowerCase() + ' or grow the food below them.' : '';
    note.hidden = !note.textContent;
    Array.prototype.forEach.call(document.querySelectorAll('#landBody [data-up]'), function (b) {
      var id = b.dataset.up, lv = st.up[id] | 0, max = landMax(st, id), c = landCost(id, lv);
      $('em', b).textContent = lv + '/' + max; $('span', b).textContent = lv >= max ? 'Max' : fmt(c); b.disabled = lv >= max || st.bio < c;
    });
  }

  // The creatures. fx runs across the land (0 by the water, 1 at the far side), p from the far edge to the near one.
  var LL = { birds: [], snakes: [], eagles: [], worms: [], bits: [], last: 0 };
  var WSPOT = [[0.16, 0.55], [0.42, 0.82], [0.68, 0.4], [0.3, 0.28], [0.82, 0.72], [0.55, 0.62]];
  function landCount(i, per, most) { return st.land === 0 ? 1 : i < st.land && st.L[i] > 0.02 ? Math.min(most, Math.ceil(st.L[i] / per)) : 0; }
  function fit(list, n, make) { while (list.length < n) list.push(make(list.length)); if (list.length > n) list.length = n; }
  function newBird(i) { return { fx: 0.2 + (i * 0.31) % 0.7, p: 0.3 + (i * 0.47) % 0.6, h: 0, tx: 0, tp: 0, st: 'idle', t: rnd(0.5, 3), dir: i % 2 ? -1 : 1, w: -1 }; }
  function newSnake(i) { return { fx: 0.75 - i * 0.3, p: 0.45 + i * 0.2, tx: 0.5, tp: 0.6, dir: -1, rest: rnd(2, 5), gone: 0, fed: 0 }; }
  function newEagle(i) { return { a: i * 3, t: rnd(4, 8), st: 'circle', k: 0, prey: null, fx: 0.5, p: 0.5, h: 110 }; }
  function toward(o, x, p, v, dt) {
    var dx = x - o.fx, dp = p - o.p, d = Math.hypot(dx, dp);
    if (Math.abs(dx) > 0.01) o.dir = dx < 0 ? -1 : 1;
    if (d <= v * dt) { o.fx = x; o.p = p; return true; }
    o.fx += dx / d * v * dt; o.p += dp / d * v * dt; return false;
  }
  function feathers(o, col) { for (var k = 0; k < 9; k++) LL.bits.push({ fx: o.fx, p: o.p, dx: rnd(-22, 22), dy: rnd(-34, 4), l: 0, col: col }); }
  function moveLand() {
    var dt = clamp(clock - LL.last, 0, 0.05); LL.last = clock;
    fit(LL.worms, landCount(0, 18, 6), function (i) { return { fx: WSPOT[i][0], p: WSPOT[i][1], down: 0, pull: 0 }; });
    fit(LL.birds, landCount(1, 7, 6), newBird);
    fit(LL.snakes, landCount(2, 0.7, 3), newSnake);
    fit(LL.eagles, landCount(3, 1.3, 2), newEagle);
    if (!S.motion) return;
    var hunting = st.land > 0;
    LL.worms.forEach(function (w) { if (w.down > 0) w.down -= dt; });
    LL.birds.forEach(function (b) {
      if (b.st === 'gone') { b.t -= dt; if (b.t <= 0) { b.st = 'fly'; b.fx = 1.15; b.p = rnd(0.2, 0.8); b.tx = rnd(0.3, 0.9); b.tp = rnd(0.3, 0.9); b.h = 70; b.w = -1; } return; }
      if (b.st === 'idle') {
        b.t -= dt; b.h = 0;
        if (b.t > 0) return;
        var free = LL.worms.map(function (w, i) { return i; }).filter(function (i) { return LL.worms[i].down <= 0 && !LL.birds.some(function (o) { return o.w === i; }); });
        if (hunting && free.length) { b.w = free[Math.floor(Math.random() * free.length)]; b.tx = LL.worms[b.w].fx - 0.035; b.tp = LL.worms[b.w].p; }
        else { b.tx = rnd(0.05, 0.95); b.tp = rnd(0.2, 0.95); }
        b.st = 'fly';
      } else if (b.st === 'fly') {
        var far = Math.hypot(b.tx - b.fx, b.tp - b.p), there = toward(b, b.tx, b.tp, 0.2, dt);
        b.h += (Math.min(46, far * 190) - b.h) * Math.min(1, dt * 5);
        if (there) { b.h = 0; if (b.w >= 0 && LL.worms[b.w]) { b.st = 'peck'; b.t = 1.7; b.dir = 1; } else { b.st = 'idle'; b.t = rnd(1.5, 4); } }
      } else if (b.st === 'peck') {
        var w = LL.worms[b.w]; b.t -= dt;
        if (w) w.pull = clamp((1.2 - b.t) / 0.8, 0, 1);
        if (b.t <= 0) { if (w) { w.down = rnd(5, 9); w.pull = 0; } b.w = -1; b.st = 'idle'; b.t = rnd(0.8, 2.5); }
      }
    });
    LL.snakes.forEach(function (n) {
      if (n.gone > 0) { n.gone -= dt; if (n.gone <= 0) { n.fx = 1.12; n.p = rnd(0.3, 0.8); n.tx = 0.7; n.tp = n.p; } return; }
      if (n.fed > 0) n.fed -= dt;
      var prey = null, near = 0.24;
      if (hunting && n.fed <= 0) LL.birds.forEach(function (b) { if (b.st === 'gone' || b.h > 8) return; var d = Math.hypot(b.fx - n.fx, b.p - n.p); if (d < near) { near = d; prey = b; } });
      if (prey) {
        if (toward(n, prey.fx - 0.02 * n.dir, prey.p, 0.17, dt) || near < 0.06) { feathers(prey, '#6fc3ff'); if (LL.worms[prey.w]) LL.worms[prey.w].pull = 0; prey.st = 'gone'; prey.t = rnd(3, 6); prey.w = -1; n.fed = rnd(7, 12); n.rest = 2.5; }
      } else if (n.rest > 0) n.rest -= dt;
      else if (toward(n, n.tx, n.tp, 0.055, dt)) { n.rest = rnd(1, 4); n.tx = rnd(0.1, 0.95); n.tp = rnd(0.25, 0.95); }
    });
    LL.eagles.forEach(function (e) {
      e.a += dt * 0.7;
      var cxp = 0.5 + Math.cos(e.a) * 0.38, cp = 0.45 + Math.sin(e.a) * 0.2;
      if (e.st === 'circle') {
        e.dir = Math.sin(e.a) > 0 ? -1 : 1; e.fx += (cxp - e.fx) * Math.min(1, dt * 2); e.p += (cp - e.p) * Math.min(1, dt * 2); e.h += (112 - e.h) * Math.min(1, dt * 1.6); e.t -= dt;
        if (e.t <= 0 && hunting) { var live = LL.snakes.filter(function (n) { return n.gone <= 0 && n.fx < 1; }); if (live.length) { e.prey = live[Math.floor(Math.random() * live.length)]; e.st = 'dive'; e.k = 0; e.x0 = e.fx; e.p0 = e.p; e.h0 = e.h; } else e.t = 3; }
      } else if (e.st === 'dive') {
        e.k = Math.min(1, e.k + dt / 1.1);
        var q = e.k * e.k, n = e.prey;
        if (n.gone > 0) { e.st = 'circle'; e.t = rnd(5, 9); e.prey = null; return; }
        e.dir = n.fx < e.x0 ? -1 : 1; e.fx = lerp(e.x0, n.fx, e.k); e.p = lerp(e.p0, n.p, e.k); e.h = lerp(e.h0, 8, q);
        if (e.k >= 1) { n.gone = rnd(3, 5); e.st = 'carry'; e.k = 0; feathers(n, '#a6d65a'); }
      } else {
        e.k += dt / 2.2; e.fx += e.dir * dt * 0.22; e.h += dt * 80;
        if (e.k >= 1) { e.st = 'circle'; e.t = rnd(11, 18); e.prey = null; }
      }
    });
    for (var j = LL.bits.length - 1; j >= 0; j--) { var f = LL.bits[j]; f.l += dt; if (f.l > 1.1) LL.bits.splice(j, 1); }
  }

  function wormUp(t, seed, pull, down) {   // a worm's front end, poking out of its hole
    oval(0, 1, 9, 3.6, 0, '#4a2f1a'); oval(0, 0.4, 6, 2.2, 0, '#1b1008');
    if (down) return;
    var sw = Math.sin(t * 2.4 + seed * 9) * (4 - pull * 3), tipx = sw - pull * 15, tipy = -17 - pull * 2 + Math.abs(sw) * 0.5;
    stroke('#7c3b42', 6.4, [0, 0, sw * 0.2 - pull * 4, -13, tipx, tipy]);
    stroke('#ee8a8c', 4.6, [0, 0, sw * 0.2 - pull * 4, -13, tipx, tipy]);
    stroke('#f8b6ae', 1.4, [-0.8, -3, sw * 0.2 - pull * 4 - 1, -12, tipx - 0.8, tipy + 1]);
    oval(tipx - 0.6, tipy - 0.6, 0.9, 0.9, 0, '#3a1418');
  }
  function birdArt(fl, peck, air) {   // a small blue songbird facing right, feet at 0,0
    if (!air) { stroke('#c8862c', 1.6, [-2, -8, -2, -4, -3, 0]); stroke('#c8862c', 1.6, [3, -8, 4, -4, 4, 0]); stroke('#c8862c', 1.3, [-6, 0, -3, -1, 0, 0]); stroke('#c8862c', 1.3, [1, 0, 4, -1, 7, 0]); }
    cx.save(); cx.translate(0, -14); cx.rotate(peck * 0.55);
    cx.fillStyle = '#1f4f7c'; cx.beginPath(); cx.moveTo(-9, -1); cx.lineTo(-24, -7); cx.lineTo(-22, -1); cx.lineTo(-24, 3); cx.lineTo(-8, 5); cx.fill();
    oval(0, 0, 12, 8.6, -0.12, '#2f78b4'); oval(2.6, 2.8, 8.2, 5, -0.15, '#f2c08a'); oval(-1.5, -3.6, 8, 3.6, -0.15, '#49a0db');
    cx.save(); cx.translate(peck * 3, peck * 6);
    oval(9, -8, 6.4, 6, 0, '#2f78b4'); oval(8, -10.5, 4.6, 2.6, 0, '#57b0e8');
    cx.fillStyle = '#ffc84a'; cx.beginPath(); cx.moveTo(14, -9.6); cx.lineTo(21.5, -7); cx.lineTo(14, -5); cx.fill();
    oval(10.8, -9, 1.7, 1.7, 0, '#0b1620'); oval(11.3, -9.6, 0.6, 0.6, 0, '#fff');
    cx.restore();
    cx.save(); cx.translate(-1, -2); cx.rotate(air ? -fl * 0.9 - 0.3 : 0.18);
    cx.fillStyle = '#1f5f96'; cx.beginPath(); cx.moveTo(4, -1); cx.quadraticCurveTo(-4, air ? -11 : -5, -15, air ? -9 : 1); cx.quadraticCurveTo(-7, 6, 4, 2); cx.fill();
    stroke('rgba(190,226,255,.55)', 0.8, [2, 0, -4, -2, -11, air ? -6 : 1]);
    cx.restore(); cx.restore();
  }
  function grassSnake(t, moving) {   // facing right, resting on the ground line
    var pts = [], i, n = 34;
    for (i = 0; i <= n; i++) { var q = i / n; pts.push([-46 + q * 80, -5 - Math.sin(q * 9.5 - t * (moving ? 7 : 1.4)) * 6.5 * (1 - q * 0.6) - Math.max(0, q - 0.72) * 40]); }
    function rad(i) { var q = i / n; return q < 0.35 ? 1.4 + q / 0.35 * 4 : 5.4; }
    for (i = 0; i <= n; i++) oval(pts[i][0], pts[i][1], rad(i) + 1.2, rad(i) + 1.2, 0, '#23330f');
    for (i = 0; i <= n; i++) { oval(pts[i][0], pts[i][1], rad(i), rad(i), 0, '#7ba43a'); }
    for (i = 0; i <= n; i++) oval(pts[i][0], pts[i][1] + rad(i) * 0.45, rad(i) * 0.5, rad(i) * 0.42, 0, '#d3d383');
    for (i = 5; i < n - 2; i += 4) oval(pts[i][0], pts[i][1] - rad(i) * 0.3, rad(i) * 0.5, rad(i) * 0.36, 0, '#3f5a1a');
    var h = pts[n];
    oval(h[0] + 4, h[1], 9.4, 6.6, -0.12, '#23330f'); oval(h[0] + 4, h[1], 8.2, 5.4, -0.12, '#86b142');
    oval(h[0] + 6.4, h[1] - 1.6, 1.8, 1.8, 0, '#ffd04d'); oval(h[0] + 6.8, h[1] - 1.6, 0.8, 1.3, 0, '#14100a');
    if (Math.sin(t * 3) > 0.45) stroke('#e0525c', 1.3, [h[0] + 12, h[1] + 1, h[0] + 17, h[1] + 1, h[0] + 20, h[1] - 2]);
  }
  function landProps(put, u) {   // every upgrade leaves something to see
    function lv(id) { return st.up[id] | 0; }
    function many(id, most, draw) { for (var i = 0; i < Math.min(most, lv(id)); i++) draw(i, (i * 0.618 + most * 0.13) % 1, (i * 0.7548 + 0.2 + id.length * 0.07) % 1); }
    many('l_soil', 8, function (i, fx, p) { put(fx, p, function (x, y, s) { stroke('#3f7a34', 1.5 * s, [x, y, x + 1 * s, y - 6 * s, x, y - 11 * s]); for (var k = 0; k < 5; k++) oval(x + Math.cos(k * 1.26) * 3 * s, y - 12 * s + Math.sin(k * 1.26) * 3 * s, 2.3 * s, 2.3 * s, 0, i % 2 ? '#fff3c4' : '#f6a6c8'); oval(x, y - 12 * s, 1.8 * s, 1.8 * s, 0, '#e8a020'); }); });
    many('l_shel0', 5, function (i, fx, p) { put(fx, p, function (x, y, s) { oval(x, y, 11 * s, 4 * s, 0, '#6a4527'); oval(x - 2 * s, y - 2.4 * s, 6 * s, 2.6 * s, 0, '#83582f'); }); });
    many('l_feed1', 3, function (i, fx) { put(fx, 0.12, function (x, y, s) { stroke('#5d4026', 3 * s, [x, y, x, y - 14 * s, x, y - 28 * s]); cx.fillStyle = '#b07c48'; cx.fillRect(x - 9 * s, y - 44 * s, 18 * s, 17 * s); cx.fillStyle = '#7a4a2a'; cx.beginPath(); cx.moveTo(x - 12 * s, y - 44 * s); cx.lineTo(x, y - 54 * s); cx.lineTo(x + 12 * s, y - 44 * s); cx.fill(); oval(x, y - 36 * s, 3.6 * s, 3.6 * s, 0, '#2a180c'); }); });
    many('l_shel1', 4, function (i, fx, p) { put(fx, p, function (x, y, s) { oval(x - 9 * s, y - 8 * s, 12 * s, 10 * s, 0, '#2f6a36'); oval(x + 9 * s, y - 9 * s, 13 * s, 11 * s, 0, '#35763c'); oval(x, y - 15 * s, 13 * s, 11 * s, 0, '#3f8844'); for (var k = 0; k < 5; k++) oval(x - 14 * s + k * 7 * s, y - (9 + k % 3 * 5) * s, 1.6 * s, 1.6 * s, 0, '#d8465a'); }); });
    many('l_feed2', 4, function (i, fx, p) { put(fx, p, function (x, y, s) { oval(x, y - 3 * s, 16 * s, 8 * s, 0, '#7d7a72'); oval(x - 3 * s, y - 6 * s, 9 * s, 4 * s, 0, '#a5a195'); }); });
    many('l_shel2', 5, function (i, fx, p) { put(fx, p, function (x, y, s) { for (var k = -4; k <= 4; k++) stroke(k % 2 ? '#9bb44c' : '#7d9c3c', 2 * s, [x + k * 2.4 * s, y, x + k * 3.6 * s, y - 14 * s, x + k * 6 * s, y - (28 - Math.abs(k) * 3) * s]); }); });
    if (lv('l_feed3')) put(0.93, 0.18, function (x, y, s) { var h = (64 + lv('l_feed3') * 3) * s; stroke('#4a3320', 7 * s, [x, y, x - 3 * s, y - h * 0.6, x, y - h]); stroke('#4a3320', 3.4 * s, [x - 1 * s, y - h * 0.62, x - 14 * s, y - h * 0.72, x - 24 * s, y - h * 0.9]); stroke('#4a3320', 3 * s, [x - 1 * s, y - h * 0.8, x + 12 * s, y - h * 0.86, x + 20 * s, y - h]); });
  }
  // Hands every creature and prop to drawTop's far-to-near list.
  function landThings(put, far, B, u, t) {
    moveLand();
    var end = W * 2 - 34 * u;
    function at(fx, p, draw) {
      put(lerp(shoreX(p) + 70 * u, end, fx), p, draw);
    }
    function scaled(x, y, s, dir, draw) { cx.save(); cx.translate(x, y); cx.scale(s * (dir < 0 ? -1 : 1), s); draw(); cx.restore(); }
    landProps(at, u);
    LL.worms.forEach(function (w, i) { at(w.fx, w.p, function (x, y, s) { scaled(x, y, s * 1.25, 1, function () { wormUp(t, i, w.pull, w.down > 0); }); }); });
    LL.birds.forEach(function (b, i) {
      if (b.st === 'gone') return;
      at(b.fx, b.p, function (x, y, s) {
        var air = b.h > 3, hop = !air && b.st === 'idle' ? Math.max(0, Math.sin(t * 6 + i * 2)) * (Math.sin(t * 0.9 + i) > 0.6 ? 5 : 0) : 0;
        oval(x, y + 1 * s, 14 * s, 3.4 * s, 0, 'rgba(6,24,10,.3)');
        var peck = b.st === 'peck' ? (b.t > 1.2 ? (1.7 - b.t) * 2 : 0.55 + Math.sin(t * 14) * 0.12) : 0;
        scaled(x, y - (b.h + hop) * s, s * 1.3, b.dir, function () { birdArt(Math.sin(t * 24 + i), peck, air); });
      });
    });
    LL.snakes.forEach(function (n, i) {
      if (n.gone > 0) return;
      at(n.fx, n.p, function (x, y, s) { oval(x - 4 * s, y + 2 * s, 46 * s, 5 * s, 0, 'rgba(6,24,10,.28)'); scaled(x, y, s * 1.1, n.dir, function () { grassSnake(t + i * 2, n.rest <= 0); }); });
    });
    LL.eagles.forEach(function (e, i) {
      at(e.fx, e.p, function (x, y, s) {
        var sh = clamp(1 - e.h / 200, 0.35, 1), ey = Math.max(y - e.h * s, 34 - viewY());
        oval(x, y + 3 * s, 30 * s * sh, 6 * s * sh, 0, 'rgba(6,24,10,' + (0.3 * sh).toFixed(2) + ')');
        if (e.st === 'carry') scaled(x, ey + 14 * s, s * 0.7, e.dir, function () { cx.rotate(0.35 + Math.sin(t * 9) * 0.15); grassSnake(t * 2, true); });
        scaled(x, ey, s * 2.3, e.dir, function () { if (e.st === 'dive') cx.rotate(0.4 * e.k); eagleArt(e.st === 'dive' ? 0.85 : Math.sin(t * (e.st === 'carry' ? 9 : 3.4) + i)); });
      });
    });
    LL.bits.forEach(function (f) { at(f.fx, f.p, function (x, y, s) { cx.save(); cx.globalAlpha = 1 - f.l / 1.1; oval(x + f.dx * f.l * 1.6 * s, y + (f.dy * f.l + 26 * f.l * f.l - 8) * s, 3.4 * s, 1.4 * s, f.l * 6 + f.dx, f.col); cx.restore(); }); });
  }

  function drawTop(nt) {
    var B = depthPx(); if (B < 1 && sx < 0.001) return;   // the plain pond view
    var open = clamp(B / 30, 0, 1);   // 0: seen from the side, everything stands on the ground line
    var k = clamp(B / (shoreLine() - H * 0.3), 0, 1);
    var far = SURF - B, t = S.motion ? clock : 0, i, x, y, b, end = W * 2 + 40;
    var u = clamp(Math.min(W / 800, H / 620), 0.7, 1.3);
    // hills beyond the far edge
    [[[126, 174, 152], [27, 66, 70], 44, 0.009], [[104, 156, 112], [24, 56, 54], 20, 0.017]].forEach(function (h) {
      cx.fillStyle = mixc(h[0], h[1], nt); cx.beginPath(); cx.moveTo(-20, far + 2);
      for (var x = -20; x <= end; x += 14) cx.lineTo(x, far - k * (h[2] + Math.sin(x * h[3] + h[2]) * h[2] * 0.4) * sc);
      cx.lineTo(end, far + 2); cx.fill();
    });
    if (B >= 1) {
    // water surface
    var wg = cx.createLinearGradient(0, far, 0, SURF);
    wg.addColorStop(0, mixc([134, 196, 204], [30, 70, 90], nt)); wg.addColorStop(1, mixc([62, 164, 180], [18, 62, 80], nt));
    cx.fillStyle = wg; cx.fillRect(-20, far, W * 1.3 + 20, B + 1);
    for (i = 0; i < 26; i++) {
      var p = (i * 0.618 + 0.1) % 1, rx = (i * 0.7548) % 1 * W * 1.1 + Math.sin(t * 0.7 + i) * 6, ry = far + p * B, rl = (8 + 22 * p) * u;
      stroke('rgba(225,248,255,' + (0.14 + 0.2 * p).toFixed(2) + ')', 1.2, [rx - rl, ry, rx, ry - 2, rx + rl, ry]);
    }
    for (i = 0; i < 5; i++) { var lp = [0.2, 0.55, 0.38, 0.72, 0.12][i], lx = W * [0.16, 0.34, 0.58, 0.8, 0.9][i], ls = u * (0.45 + 0.8 * lp); oval(lx, far + lp * B, 30 * ls, 30 * ls * 0.3 * k, 0, mixc([66, 150, 88], [28, 74, 52], nt)); stroke(mixc([44, 110, 66], [18, 52, 38], nt), 1.4, [lx, far + lp * B, lx + 12 * ls, far + lp * B - 2, lx + 27 * ls, far + lp * B - 3 * k]); }
    // one shoreline: sand, then grass
    function ground(off, col) {
      cx.fillStyle = col; cx.beginPath(); cx.moveTo(shoreX(0) + off, far);
      for (var i = 1; i <= 24; i++) cx.lineTo(shoreX(i / 24) + off * (0.5 + 0.5 * i / 24), far + B * i / 24);
      cx.lineTo(end, SURF + 1); cx.lineTo(end, far); cx.fill();
    }
    ground(0, mixc([194, 166, 116], [82, 74, 56], nt));
    var gg = cx.createLinearGradient(0, far, 0, SURF);
    gg.addColorStop(0, mixc([112, 160, 88], [30, 68, 50], nt)); gg.addColorStop(1, mixc([142, 194, 100], [40, 86, 54], nt));
    ground(38 * u, gg);
    }
    // everything standing on the land, drawn far to near
    var things = [], blade = [mixc([74, 126, 62], [34, 78, 52], nt), mixc([70, 134, 56], [54, 112, 70], nt)], tall = 0.35 + 0.65 * k;
    function put(px, p, draw) { things.push({ x: px, p: p, draw: draw }); }
    for (i = 0; i < 110; i++) (function (i) {
      var p = (i * 0.618) % 1, px = lerp(shoreX(p) + 52 * u, end, (i * 0.7548) % 1);
      put(px, p, function (x, y, s) { var sw = Math.sin(t * 1.2 + i) * 3; s *= tall; for (var b = -1; b <= 1; b++) stroke(blade[p > 0.45 ? 1 : 0], 2 * s, [x + b * 3 * s, y, x + b * 7 * s, y - 9 * s, x + b * 11 * s + sw * s, y - (15 + i % 3 * 4) * s]); });
    })(i);
    for (i = 0; i < 11; i++) (function (i) {   // weeds and cattails along the shoreline
      var p = (i + 0.4) / 11.4;
      put(shoreX(p) + (i % 2 ? 30 : 14) * u, p, function (x, y, s) {
        var sw = Math.sin(t + i) * 4, j; s *= tall;
        if (i % 3 !== 1) { stroke(mixc([86, 112, 60], [50, 80, 50], nt), 2.4 * s, [x + 4 * s, y, x + 6 * s, y - 34 * s, x + 8 * s + sw, y - 70 * s]); oval(x + 8 * s + sw * 0.9, y - 62 * s, 4 * s, 11 * s, 0, mixc([120, 76, 40], [82, 54, 34], nt)); }
        for (j = -2; j <= 2; j++) stroke(mixc([52, 128, 66], [44, 104, 66], nt), 2.6 * s, [x + j * 4 * s, y, x + j * 7 * s, y - 24 * s, x + j * 13 * s + sw * s, y - (44 - j * j * 4) * s]);
      });
    })(i);
    landThings(put, far, B, u, t);
    things.sort(function (a, c) { return a.p - c.p; });
    for (i = 0; i < things.length; i++) { b = things[i]; b.draw(b.x, far - 2 * (1 - open) + (6 + b.p * Math.max(0, B - 14)) * open, u * lerp(0.85, 0.5 + 0.65 * b.p, clamp(B / 220, 0, 1))); }
  }
  // One soil for the whole place, pond floor and land alike, so there is no join to see. The texture
  // is a seamless tile anchored to the world.
  var soilTile = null, soilPat = null;
  function makeSoilTile() {
    var S0 = 580, c = document.createElement('canvas'), m, i, seed = 7;
    c.width = c.height = Math.round(S0 * DPR); m = c.getContext('2d'); m.setTransform(c.width / S0, 0, 0, c.height / S0, 0, 0);
    function r(a, b) { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); }
    function wrap(x, y, draw) { for (var dx = -S0; dx <= S0; dx += S0) for (var dy = -S0; dy <= S0; dy += S0) draw(x + dx, y + dy); }
    function blob(col, x, y, rx, ry, rot) { wrap(x, y, function (px, py) { m.fillStyle = col; m.beginPath(); m.ellipse(px, py, rx, ry, rot, 0, 6.28); m.fill(); }); }
    for (i = 0; i < 230; i++) blob(i % 2 ? 'rgba(22,12,4,.3)' : 'rgba(164,118,68,.2)', r(0, S0), r(0, S0), r(7, 26), r(3, 10), r(-0.4, 0.4));   // clods
    for (i = 0; i < 2300; i++) { var col = i % 3 ? 'rgba(16,9,3,.45)' : 'rgba(208,166,110,.3)', w = r(1, 2.6); wrap(r(0, S0), r(0, S0), function (px, py) { m.fillStyle = col; m.fillRect(px, py, w, w * 0.8); }); }
    for (i = 0; i < 66; i++) {   // pebbles, lit from above
      var x = r(0, S0), y = r(0, S0), a = r(2.5, 7), rot = r(-0.5, 0.5);
      blob('rgba(12,7,2,.45)', x + 1, y + 2, a * 1.35, a * 0.85, rot); blob(['#7d6a55', '#5d5348', '#8a7a62'][i % 3], x, y, a * 1.3, a * 0.8, rot); blob('rgba(255,240,210,.22)', x - a * 0.3, y - a * 0.3, a * 0.6, a * 0.25, rot);
    }
    for (i = 0; i < 36; i++) {   // root hairs
      var px0 = r(0, S0), py0 = r(0, S0), ex = r(-16, 16), ey = r(12, 34), bx = r(-12, 12);
      wrap(px0, py0, function (px, py) { m.strokeStyle = 'rgba(206,174,128,.28)'; m.lineWidth = 1; m.beginPath(); m.moveTo(px, py); m.quadraticCurveTo(px + bx, py + ey * 0.5, px + ex, py + ey); m.stroke(); });
    }
    soilTile = c; soilPat = null;
  }
  function floorY(x) { return GY + Math.sin((x + 20) * 0.013) * 5 + Math.sin((x + 20) * 0.047 + 2) * 2.5; }
  function drawSoil() {
    var end = W * 2 + 40, deep = SURF + H * 2.4, edge = shoreX(1), x0 = W * 0.92, x;
    if (!soilTile) makeSoilTile();
    if (!soilPat) { soilPat = cx.createPattern(soilTile, 'repeat'); if (soilPat.setTransform && window.DOMMatrix) soilPat.setTransform(new DOMMatrix().scale(580 / soilTile.width)); }
    function outline() {
      cx.moveTo(-20, floorY(-20)); for (x = -12; x < x0; x += 8) cx.lineTo(x, floorY(x));
      cx.lineTo(x0, floorY(x0)); cx.bezierCurveTo(W * 1.02, GY, W * 1.04, SURF + 10, edge, SURF); cx.lineTo(end, SURF);
    }
    cx.beginPath(); outline(); cx.lineTo(end, deep); cx.lineTo(-20, deep); cx.closePath();
    var g = cx.createLinearGradient(0, SURF, 0, SURF + H * 1.5); g.addColorStop(0, '#7a5531'); g.addColorStop(0.3, '#59391f'); g.addColorStop(0.65, '#34220f'); g.addColorStop(1, '#1b1209');
    cx.fillStyle = g; cx.fill(); cx.fillStyle = soilPat; cx.fill();
    cx.strokeStyle = 'rgba(190,146,92,.55)'; cx.lineWidth = 2; cx.beginPath(); outline(); cx.stroke();   // wet sheen
  }
  function drawFront(nt) {   // the soil past the pond, drawn again so it stands in front of the water
    var end = W * 2 + 40, edge = shoreX(1), i, x;
    cx.save(); cx.beginPath(); cx.rect(W * 0.9, -H, end, H * 5); cx.clip(); drawSoil(); cx.restore();
    // dark topsoil, grass roots, then the lip of the land
    cx.fillStyle = 'rgba(28,18,8,.4)'; cx.beginPath(); cx.moveTo(edge + 26, SURF); cx.lineTo(end, SURF); for (x = end; x > edge + 40; x -= 24) cx.lineTo(x, SURF + 17 + Math.sin(x * 0.05) * 4); cx.fill();
    for (x = edge + 46; x < end; x += 15) stroke('rgba(214,190,140,.42)', 1, [x, SURF + 3, x + Math.sin(x) * 5, SURF + 10, x + Math.sin(x * 1.7) * 7, SURF + 14 + (x % 5) * 3]);
    stroke(mixc([194, 166, 116], [82, 74, 56], nt), 5, [edge, SURF + 1, edge + 20, SURF + 1, edge + 40, SURF + 1]);
    stroke(mixc([168, 214, 120], [52, 106, 70], nt), 5, [edge + 40, SURF + 1, W * 1.6, SURF + 1, end, SURF + 1]);
  }
  // life in the soil: earthworms, an ants' nest and a sleeping snake. The burrows are painted once
  // (like the mud); only the creatures move.
  var burrow = null;
  function track(pts) {   // a smooth path through the points, measured so creatures can walk along it
    var out = [], d = [0], i, k;
    for (i = 0; i < pts.length - 1; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], e = pts[Math.min(pts.length - 1, i + 2)];
      for (k = i ? 1 : 0; k <= 16; k++) {
        var t = k / 16, t2 = t * t, t3 = t2 * t;
        out.push([0.5 * (2 * b[0] + (c[0] - a[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - e[0]) * t2 + (3 * b[0] - a[0] - 3 * c[0] + e[0]) * t3),
                  0.5 * (2 * b[1] + (c[1] - a[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - e[1]) * t2 + (3 * b[1] - a[1] - 3 * c[1] + e[1]) * t3)]);
      }
    }
    for (i = 1; i < out.length; i++) d.push(d[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
    return { p: out, d: d, len: d[d.length - 1] };
  }
  function onTrack(tr, s) {   // [x, y, angle] at distance s along a path
    s = clamp(s, 0, tr.len - 0.01);
    var lo = 0, hi = tr.d.length - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (tr.d[m] <= s) lo = m; else hi = m; }
    var a = tr.p[lo], b = tr.p[hi], k = (s - tr.d[lo]) / (tr.d[hi] - tr.d[lo] || 1);
    return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), Math.atan2(b[1] - a[1], b[0] - a[0])];
  }
  function buildBurrow() {
    var u = clamp(Math.min(W / 800, H / 620), 0.75, 1.35), seed = 11;
    function r(a, b) { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); }
    function X(f) { return W + W * f; } function Y(f) { return SURF + H * f; }
    var B = { u: u, x: W, y: SURF - 24, w: W + 40, h: H * 0.9 };
    var shaft = track([[X(0.52), Y(0)], [X(0.555), Y(0.07)], [X(0.505), Y(0.16)], [X(0.545), Y(0.26)], [X(0.49), Y(0.35)], [X(0.5), Y(0.45)]]);
    var rooms = [   // nursery, store, queen
      { x: X(0.37), y: Y(0.19), rx: 54 * u, ry: 27 * u, from: 0.34 },
      { x: X(0.67), y: Y(0.29), rx: 50 * u, ry: 25 * u, from: 0.56 },
      { x: X(0.37), y: Y(0.46), rx: 62 * u, ry: 31 * u, from: 0.97 }];
    rooms.forEach(function (m) {
      var a = onTrack(shaft, shaft.len * m.from), side = m.x < a[0] ? 1 : -1, ex = m.x + side * m.rx * 0.7, ey = m.y + m.ry * 0.45;
      m.way = track([[a[0], a[1]], [(a[0] + ex) / 2, (a[1] + ey) / 2 + 9 * u], [ex, ey]]); m.at = shaft.len * m.from;
    });
    var snakeWay = track([[X(0.76), Y(0)], [X(0.735), Y(0.12)], [X(0.8), Y(0.27)], [X(0.755), Y(0.41)], [X(0.79), Y(0.54)]]);
    var den = { x: X(0.8), y: Y(0.6), rx: 88 * u, ry: 48 * u };
    var worms = [[[0.1, 0.33], [0.17, 0.29], [0.24, 0.35], [0.3, 0.31]], [[0.57, 0.56], [0.62, 0.5], [0.67, 0.55], [0.7, 0.49]], [[0.86, 0.22], [0.9, 0.29], [0.95, 0.27], [0.985, 0.34]]]
      .map(function (w) { return track(w.map(function (p) { return [X(p[0]), Y(p[1])]; })); });
    var c = document.createElement('canvas'), m;
    c.width = Math.round(B.w * DPR); c.height = Math.round(B.h * DPR); m = c.getContext('2d');
    m.setTransform(DPR, 0, 0, DPR, -W * DPR, -B.y * DPR);
    var holes = [];   // [x, y, radius] circles that together make every burrow, with rough walls
    function dig(tr, rad) { var wob = 0; for (var d = 0; d <= tr.len; d += 2.5) { wob = clamp(wob + r(-0.09, 0.09), -0.22, 0.22); var p = onTrack(tr, d); holes.push([p[0] + r(-0.7, 0.7), p[1] + r(-0.7, 0.7), rad * (1 + wob)]); } }
    dig(shaft, 10 * u); rooms.forEach(function (q) { dig(q.way, 9.5 * u); }); dig(snakeWay, 17 * u); worms.forEach(function (w) { dig(w, 7.5 * u); });
    var blobs = rooms.concat([den]).map(function (q) {
      var pts = [], n = 26, i;
      for (i = 0; i < n; i++) { var a = i / n * 6.283, k = 1 + r(-0.09, 0.09); pts.push([q.x + Math.cos(a) * q.rx * k, q.y + Math.sin(a) * q.ry * k * (Math.sin(a) > 0 ? 0.82 : 1.08)]); }
      return pts;
    });
    function shape(pts, grow, dy, q) {
      m.beginPath();
      for (var i = 0; i <= pts.length; i++) { var p = pts[i % pts.length], n = pts[(i + 1) % pts.length], x = q.x + (p[0] - q.x) * grow, y = q.y + (p[1] - q.y) * grow + dy, nx = q.x + (n[0] - q.x) * grow, ny = q.y + (n[1] - q.y) * grow + dy; if (!i) m.moveTo((x + nx) / 2, (y + ny) / 2); else m.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2); }
      m.fill();
    }
    function layer(col, grow, dy, shrink) {
      m.fillStyle = col; m.beginPath(); holes.forEach(function (h) { var rr = h[2] * shrink + grow; m.moveTo(h[0] + rr, h[1] + dy); m.arc(h[0], h[1] + dy, rr, 0, 6.283); }); m.fill();
      blobs.forEach(function (pts, i) { var q = rooms[i] || den; shape(pts, shrink + grow / q.rx, dy, q); });
    }
    layer('rgba(20,11,4,.35)', 7 * u, 2 * u, 1);      // shadow in the earth around the hole
    layer('#9a6d41', 3.2 * u, 0, 1);                  // packed wall
    layer('#160d05', 0, 0, 1);                        // the dark inside
    layer('#2c1b0d', 0, 3.2 * u, 0.72);               // light falling on the back wall
    layer('#3a2412', 0, 5.4 * u, 0.4);
    // crumbs on the floors, straw in the den
    holes.forEach(function (h, i) { if (i % 3 === 0) { m.fillStyle = r(0, 1) < 0.5 ? '#6b4a2b' : '#8a6238'; m.fillRect(h[0] + r(-h[2], h[2]) * 0.6, h[1] + h[2] * r(0.55, 0.85), r(1, 2.6) * u, r(1, 2) * u); } });
    m.lineCap = 'round';
    for (var i = 0; i < 90; i++) { var sx0 = den.x + r(-0.72, 0.72) * den.rx, sy0 = den.y + den.ry * r(0.34, 0.66) - Math.abs(sx0 - den.x) / den.rx * 9 * u; m.strokeStyle = ['#b89a58', '#8f7640', '#d2b877'][i % 3]; m.lineWidth = 1.3 * u; m.beginPath(); m.moveTo(sx0, sy0); m.quadraticCurveTo(sx0 + r(-9, 9) * u, sy0 + r(-5, 3) * u, sx0 + r(-17, 17) * u, sy0 + r(-4, 4) * u); m.stroke(); }
    function egg(x, y, rx, ry, a, col) { m.fillStyle = col; m.beginPath(); m.ellipse(x, y, rx, ry, a, 0, 6.283); m.fill(); m.fillStyle = 'rgba(255,255,255,.6)'; m.beginPath(); m.ellipse(x - rx * 0.3, y - ry * 0.35, rx * 0.32, ry * 0.25, a, 0, 6.283); m.fill(); }
    [[-64, 30], [-50, 34], [-57, 24]].forEach(function (e) { egg(den.x + e[0] * u, den.y + e[1] * u * 0.9, 8 * u, 10.5 * u, 0.4, '#efe6cc'); });
    var n0 = rooms[0], floor = n0.y + n0.ry * 0.55;
    for (i = 0; i < 16; i++) egg(n0.x + (-30 + (i % 7) * 6.5 + (i > 6 ? 3 : 0) + (i > 12 ? 3 : 0)) * u, floor - (i > 6 ? 5 : 0) * u - (i > 12 ? 4.5 : 0) * u, 3.8 * u, 2.6 * u, r(-0.5, 0.5), '#f6eed6');   // eggs
    for (i = 0; i < 4; i++) {   // grubs
      var gx = n0.x + (14 + i * 9) * u, gy = floor - (i % 2 ? 7 : 1) * u;
      for (var k = 0; k < 5; k++) egg(gx + Math.cos(k * 0.55 + i) * 6 * u, gy + Math.sin(k * 0.55 + i) * 4 * u, (3.6 - Math.abs(k - 2) * 0.5) * u, (3.4 - Math.abs(k - 2) * 0.5) * u, 0, '#efe0bd');
    }
    var st1 = rooms[1];
    for (i = 0; i < 34; i++) { var a = r(-1, 1), col = ['#d9b25c', '#a8c060', '#c98a4a', '#8aa84e'][i % 4]; egg(st1.x + a * st1.rx * 0.6, st1.y + st1.ry * 0.55 - r(0, 1) * (1 - Math.abs(a)) * 15 * u, r(2.6, 4.2) * u, r(1.8, 2.8) * u, r(-1.5, 1.5), col); }
    // the two doorways in the grass, with their spoil heaps
    [[shaft.p[0], 30], [snakeWay.p[0], 36]].forEach(function (o, n) {
      var x = o[0][0], w = o[1] * u;
      m.fillStyle = '#8a6238'; m.beginPath(); m.moveTo(x - w, SURF + 2); m.quadraticCurveTo(x - w * 0.45, SURF - (n ? 9 : 15) * u, x, SURF - (n ? 7 : 12) * u); m.quadraticCurveTo(x + w * 0.45, SURF - (n ? 9 : 15) * u, x + w, SURF + 2); m.fill();
      m.fillStyle = '#160d05'; m.beginPath(); m.ellipse(x, SURF - (n ? 5 : 10) * u, (n ? 15 : 6) * u, (n ? 6 : 3.4) * u, 0, 0, 6.283); m.fill();
      for (i = 0; i < 26; i++) { m.fillStyle = i % 2 ? '#a67c4c' : '#6b4a2b'; m.fillRect(x + r(-1.2, 1.2) * w, SURF - r(-1, 6) * u, 2.4 * u, 2 * u); }
    });
    B.c = c; B.shaft = shaft; B.rooms = rooms; B.den = den; B.worms = worms; B.snakeWay = snakeWay;
    return B;
  }
  function drawWorm(tr, t, i, u) {
    var len = Math.min(tr.len * 0.5, 92 * u), span = tr.len - len - 8 * u, f = (t * (7 + i) * u / span + i * 0.7) % 2, back = f > 1;
    if (back) f = 2 - f;
    var tail = 4 * u + f * span, n = 26, k, p, pts = [];
    for (k = 0; k <= n; k++) {   // bunches up and stretches as it goes
      var q = k / n, s = tail + (q + Math.sin(q * 6.28 - t * 3 * (back ? -1 : 1)) * 0.035) * len;
      p = onTrack(tr, s); var wig = Math.sin(q * 9 - t * 3 + i) * 1.6 * u;
      pts.push([p[0] - Math.sin(p[2]) * wig, p[1] + Math.cos(p[2]) * wig + 1.5 * u, p[2], (back ? 1 - q : q)]);
    }
    function rad(q) { return (q > 0.9 ? 4.6 - (q - 0.9) * 14 : q < 0.25 ? 2.2 + q * 10 : 4.8) * u; }
    for (var pass = 0; pass < 3; pass++) for (k = 0; k <= n; k++) {
      p = pts[k]; var saddle = p[3] > 0.6 && p[3] < 0.74, rr = rad(p[3]);
      if (pass === 0) oval(p[0], p[1], rr + 1.1 * u, rr + 1.1 * u, 0, '#6e302c');
      else if (pass === 1) oval(p[0], p[1], rr, rr, 0, saddle ? '#eaa793' : '#cf726a');
      else if (k % 2 === 0) stroke('rgba(110,40,40,.55)', 0.9 * u, [p[0] + Math.sin(p[2]) * rr * 0.9, p[1] - Math.cos(p[2]) * rr * 0.9, p[0] + Math.cos(p[2]) * 1.6, p[1] + Math.sin(p[2]) * 1.6, p[0] - Math.sin(p[2]) * rr * 0.9, p[1] + Math.cos(p[2]) * rr * 0.9]);
      else oval(p[0], p[1] - rr * 0.42, rr * 0.45, rr * 0.28, p[2], 'rgba(255,214,200,.6)');
    }
    p = pts[back ? 0 : n]; oval(p[0] + Math.cos(p[2]) * (back ? -2 : 2) * u, p[1] - 1.4 * u, 1 * u, 1 * u, 0, '#4a1a18');
  }
  function drawAnt(x, y, ang, ph, u, carry) {
    cx.save(); cx.translate(x, y); if (Math.cos(ang) < 0) { cx.scale(-1, 1); ang = Math.PI - ang; } cx.rotate(ang); cx.scale(u, u);
    function leg(x0, x1, y1, x2, y2, col) { cx.strokeStyle = col; cx.lineWidth = 0.95; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.beginPath(); cx.moveTo(x0, 0.6); cx.lineTo(x1, y1); cx.lineTo(x2, y2); cx.stroke(); }
    for (var side = 0; side < 2; side++) for (var k = -1; k <= 1; k++) {   // far legs first, then near
      var sw = Math.sin(ph + k * 2.1 + side * 3.14) * 2.2, lift = Math.max(0, Math.cos(ph + k * 2.1 + side * 3.14)) * 1.6;
      leg(k * 1.6 + 0.6, k * 4.2 + sw * 0.5, side ? 0.2 : -1.6, k * 6 + sw, 5.4 - lift - side, side ? '#e8a878' : '#8a4a2c');
    }
    oval(-7, -0.6, 5, 3.6, -0.12, '#b9552d'); stroke('rgba(70,24,8,.55)', 0.7, [-8, -3.8, -6.6, -0.6, -8, 2.6]); stroke('rgba(70,24,8,.55)', 0.7, [-5.4, -3.8, -4, -0.6, -5.4, 2.6]);
    oval(-8, -2.2, 2.2, 0.9, -0.2, 'rgba(255,200,160,.55)');
    oval(-1.7, 0.4, 1.1, 1.1, 0, '#8a3a1c'); oval(1.2, -0.2, 3, 2.1, 0, '#c4633a'); oval(5.8, -1, 3.2, 2.9, 0.2, '#b9552d'); oval(5.4, -2.6, 1.3, 0.7, 0, 'rgba(255,200,160,.55)');
    oval(6.8, -1.4, 0.95, 1.1, 0, '#140802');
    var tw = Math.sin(ph * 0.7) * 1.2;
    cx.strokeStyle = '#e8a878'; cx.lineWidth = 0.75; cx.beginPath(); cx.moveTo(7.6, -3); cx.lineTo(9.6, -6.6 + tw); cx.lineTo(13, -5 + tw); cx.moveTo(7, -3.2); cx.lineTo(7.4, -7.4 - tw); cx.lineTo(10.6, -8 - tw); cx.stroke();
    stroke('#5a2410', 1, [8.4, 0.2, 10.4, 0.6, 9.8, 2]);
    if (carry) oval(11.4, 0.6, 2.8, 2.2, 0.4, carry);
    cx.restore();
  }
  function drawSnake(den, t, u) {
    var br = 1 + Math.sin(t * 1.3) * 0.025, n = 340, i, pts = [];
    function at(q) {   // tail (0) to neck (1): a loose coil, then the neck resting on top
      if (q < 0.86) { var v = q / 0.86, a = 2.2 + v * 13.6, rr = 1 - v * 0.62; return [Math.cos(a) * 62 * rr, Math.sin(a) * 27 * rr + 7 - v * 17]; }
      var w = (q - 0.86) / 0.14, a0 = 2.2 + 13.6, x0 = Math.cos(a0) * 62 * 0.38, y0 = Math.sin(a0) * 27 * 0.38 - 10;
      return [(1 - w) * (1 - w) * x0 + 2 * (1 - w) * w * (x0 + 26) + w * w * 50, (1 - w) * (1 - w) * y0 + 2 * (1 - w) * w * -12 + w * w * 8];
    }
    for (i = 0; i <= n; i++) { var q = i / n, p = at(q); pts.push([p[0], p[1], q < 0.3 ? 1.5 + q / 0.3 * 6 : q > 0.9 ? 6.4 : 7.5]); }
    cx.save(); cx.translate(den.x + 4 * u, den.y + 2 * u); cx.scale(u * br, u * br);
    oval(0, 24, 62, 9, 0, 'rgba(0,0,0,.35)');
    function side(k) { var c = pts[k], d = pts[Math.min(n, k + 1)], e = pts[Math.max(0, k - 1)], a = Math.atan2(d[1] - e[1], d[0] - e[0]), nx = -Math.sin(a), ny = Math.cos(a); if (ny < 0) { nx = -nx; ny = -ny; } return [c[0], c[1], c[2], nx, ny, a]; }
    for (var from = 0; from <= n; from += 26) {   // tail first, a stretch at a time, so each turn lies over the one below
      var to = Math.min(n, from + 28), k, c;
      for (k = from; k <= to; k++) { c = pts[k]; oval(c[0], c[1], c[2] + 1.3, c[2] + 1.3, 0, '#22300c'); }
      for (k = Math.max(0, from - 5); k <= to; k++) { c = pts[k]; oval(c[0], c[1], c[2], c[2], 0, '#6d8f36'); }
      for (k = Math.max(0, from - 5); k <= to; k++) { c = side(k); oval(c[0] + c[3] * c[2] * 0.52, c[1] + c[4] * c[2] * 0.52, c[2] * 0.46, c[2] * 0.46, 0, '#c6c77a'); oval(c[0] - c[3] * c[2] * 0.38, c[1] - c[4] * c[2] * 0.38, c[2] * 0.4, c[2] * 0.4, 0, '#85a944'); }
      for (k = from; k <= to; k++) if (k % 16 === 8 && pts[k][2] > 3) { c = side(k); oval(c[0] - c[3] * c[2] * 0.22, c[1] - c[4] * c[2] * 0.22, c[2] * 0.55, c[2] * 0.42, c[5], '#3f561c'); oval(c[0] - c[3] * c[2] * 0.22, c[1] - c[4] * c[2] * 0.22, c[2] * 0.28, c[2] * 0.2, c[5], '#d8c25a'); }
    }
    var h = pts[n];
    if (Math.sin(t * 1.3) > 0.9) { var fl = Math.sin(t * 22) * 1.5; stroke('#e0606c', 1.3, [h[0] + 14, h[1] + 3, h[0] + 19, h[1] + 4, h[0] + 22, h[1] + 3 + fl]); stroke('#e0606c', 1, [h[0] + 22, h[1] + 3 + fl, h[0] + 24, h[1] + 2 + fl, h[0] + 26, h[1] + 1 + fl]); stroke('#e0606c', 1, [h[0] + 22, h[1] + 3 + fl, h[0] + 24, h[1] + 4 + fl, h[0] + 26, h[1] + 6 + fl]); }
    cx.fillStyle = '#7ba13e'; cx.strokeStyle = '#2c3a12'; cx.lineWidth = 1.1;
    cx.beginPath(); cx.moveTo(h[0] - 5, h[1] - 6.5); cx.quadraticCurveTo(h[0] + 8, h[1] - 10, h[0] + 15, h[1] + 1); cx.quadraticCurveTo(h[0] + 17, h[1] + 6, h[0] + 9, h[1] + 7); cx.quadraticCurveTo(h[0], h[1] + 8, h[0] - 5, h[1] + 5); cx.closePath(); cx.fill(); cx.stroke();
    stroke('#d9d98c', 2.2, [h[0] - 3, h[1] + 4.6, h[0] + 5, h[1] + 6, h[0] + 13, h[1] + 4]);
    stroke('#2c3a12', 0.9, [h[0] + 14.6, h[1] + 2.4, h[0] + 8, h[1] + 3.6, h[0] + 1, h[1] + 1.6]);
    stroke('#3f561c', 2.4, [h[0] - 4, h[1] - 3, h[0] + 1, h[1] - 3.6, h[0] + 4, h[1] - 1.6]);
    stroke('#1c2608', 1.4, [h[0] + 4.4, h[1] - 3, h[0] + 7, h[1] - 0.6, h[0] + 10, h[1] - 3]);   // closed eye
    oval(h[0] + 13.4, h[1] - 0.6, 0.8, 0.8, 0, '#1c2608');
    cx.font = '600 14px Fredoka, sans-serif'; cx.textAlign = 'center';
    for (i = 0; i < 2; i++) { var z = (t * 0.35 + i * 0.5) % 1; cx.fillStyle = 'rgba(232,240,255,' + (0.85 * (1 - z)).toFixed(2) + ')'; cx.fillText('z', 48 + z * 14, -10 - z * 22); }
    cx.restore();
  }
  function drawUnder() {
    if (sx <= 0) return;   // nothing lives under the pond
    var t = S.motion ? clock : 0, i, p;
    if (!burrow) burrow = buildBurrow();
    var B = burrow, u = B.u, big = u * 1.25;
    cx.drawImage(B.c, B.x, B.y, B.w, B.h);
    B.worms.forEach(function (w, n) { drawWorm(w, t, n, u); });
    B.rooms.forEach(function (m, n) {
      var floor = m.y + m.ry * 0.55;
      if (n === 2) {   // the queen, much larger, with her helpers
        oval(m.x - 17 * big, floor - 9 * big, 15 * big, 9.5 * big, -0.1, '#a8481f');
        for (i = 0; i < 4; i++) stroke('#e9b070', 1.6 * big, [m.x - (27 - i * 6.4) * big, floor - 16.5 * big, m.x - (24 - i * 6.4) * big, floor - 9 * big, m.x - (27 - i * 6.4) * big, floor - 1.5 * big]);
        drawAnt(m.x + 5 * big, floor - 9 * big, 0, t * 1.4, big * 1.55);
        drawAnt(m.x + (32 + Math.sin(t * 0.9) * 4) * u, floor - 5 * u, Math.PI, t * 8, big);
      } else drawAnt(m.x + Math.sin(t * 0.55 + n * 2) * m.rx * 0.45, floor - (n ? 17 : 13) * u, Math.cos(t * 0.55 + n * 2) > 0 ? 0 : Math.PI, t * 8 + n, big, n ? '#d9b25c' : '#f6eed6');
    });
    for (i = 0; i < 12; i++) {   // workers going to the rooms and back, some carrying food up or down
      var m = B.rooms[i % 3], total = m.at + m.way.len, d = (t * 24 * u + i * total * 0.37) % (total * 2), back = d > total;
      if (back) d = total * 2 - d;
      p = d < m.at ? onTrack(B.shaft, d) : onTrack(m.way, d - m.at);
      drawAnt(p[0], p[1] + 2.5 * u, back ? p[2] + Math.PI : p[2], t * 12 + i * 2, big, !back && i % 3 === 1 ? '#8aa84e' : null);
    }
    drawSnake(B.den, t, u * 1.05);
  }
  var ARROWS = { ArrowRight: [0.25, 0], ArrowLeft: [-0.25, 0], ArrowUp: [0, 0.34], ArrowDown: [0, -0.34] }, held = {};
  function slant(main, other) { var v = Math.abs(main) - Math.abs(other) * 0.25; return v > 0 ? (main < 0 ? -v : v) : 0; }
  document.addEventListener('keyup', function (e) { delete held[e.key]; });
  window.addEventListener('blur', function () { held = {}; });
  document.addEventListener('keydown', function (e) {
    if (!ARROWS[e.key] || !shoreOpen() || !$('#sheet').hidden) return;
    e.preventDefault(); held[e.key] = true;
    var dx = 0, dy = 0; for (var k in held) { dx += ARROWS[k][0]; dy += ARROWS[k][1]; }   // two arrows: diagonal
    var ny = lyT < 0 ? Math.min(0, lyT + dy) : lyT > 0 ? Math.max(0, lyT + dy) : dy;
    moveTo(lyT < 0 && ny < 0 ? sxT : sxT + dx, ny);
  });
  $('#toShore').addEventListener('click', function () { Snd.init(); setLookMode(false); moveTo(1, lyT); });
  $('#toPond').addEventListener('click', function () { setLookMode(false); moveTo(0, 0); });
  $('#digBtn').addEventListener('click', function () { setLookMode(false); moveTo(sxT, lyT > 0.5 ? 0 : 1); });
  $('#lookBtn').addEventListener('click', function () { setLookMode(!lookMode); });
  function drawScene(dt) {
    var night = 0.5 + 0.5 * Math.sin(clock * Math.PI * 2 / 240 + 0.9), nt = clamp((night - 0.3) / 0.4, 0, 1);
    var i, e, k;
    cx.save();
    if (shake > 0.3 && S.motion) cx.translate(rnd(-shake, shake), rnd(-shake, shake));
    var vy = viewY(), wide = shoreOn() ? W * 2 : W, B = depthPx();
    cx.translate(-sx * W, vy);
    // sky
    var g = cx.createLinearGradient(0, 0, 0, SURF);
    g.addColorStop(0, mixc([84, 168, 206], [5, 12, 28], nt)); g.addColorStop(1, mixc([160, 220, 226], [16, 44, 62], nt));
    cx.fillStyle = g; cx.fillRect(-20, -H - CAMX, W * 2 + 40, SURF + H + CAMX);
    for (i = 0; i < stars.length * (wide > W ? 2 : 1); i++) { var s = stars[i % stars.length]; cx.fillStyle = 'rgba(255,255,240,' + (nt * (0.45 + 0.45 * Math.sin(clock * 1.5 + s.ph))).toFixed(2) + ')'; cx.fillRect(s.x + (i >= stars.length ? W : 0), s.y - B, s.r, s.r); }
    var u = (clock / 240) % 1, ox = W * (0.1 + 0.8 * u) + sx * W, oy = SURF * (0.9 - 0.65 * Math.sin(Math.PI * u)) - B, sun = nt < 0.5;
    var og = cx.createRadialGradient(ox, oy, 2, ox, oy, 46 * sc);
    og.addColorStop(0, sun ? 'rgba(255,236,160,.95)' : 'rgba(235,242,255,.9)'); og.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = og; cx.beginPath(); cx.arc(ox, oy, 46 * sc, 0, 6.28); cx.fill();
    cx.fillStyle = sun ? '#fff2b8' : '#f4f7ff'; cx.beginPath(); cx.arc(ox, oy, 12 * sc, 0, 6.28); cx.fill();
    if (shoreOn()) drawTop(nt);
    // water
    var wg = cx.createLinearGradient(0, SURF, 0, H);
    wg.addColorStop(0, mixc([40, 150, 168], [14, 56, 72], nt)); wg.addColorStop(0.55, mixc([14, 84, 104], [7, 34, 44], nt)); wg.addColorStop(1, mixc([6, 40, 52], [3, 16, 22], nt));
    cx.fillStyle = wg; cx.fillRect(-20, SURF, (shoreOn() ? W * 1.25 : W) + 40, H * 2);
    // light shafts (every sunlight upgrade adds one)
    drawShafts(nt);
    // mud (painted once in buildMud, then just copied)
    if (shoreOn()) drawSoil();
    cx.drawImage(mudC, -20, GY - MUD_LIP, W + 40, H - GY + MUD_LIP + 24);
    drawEnvBottom(); drawSnails(dt);
    // reeds at the shore
    cx.lineCap = 'round';
    for (i = 0; i < reeds.length; i++) {
      var rd = reeds[i], sw = S.motion ? Math.sin(clock * 0.8 + rd.ph) * 3 : 0;
      cx.strokeStyle = mixc([30, 70, 52], [8, 22, 20], nt); cx.lineWidth = 2.4 * sc;
      cx.beginPath(); cx.moveTo(rd.x, SURF + 4); cx.quadraticCurveTo(rd.x + rd.lean * 0.5 + sw, SURF - rd.h * 0.5, rd.x + rd.lean + sw * 1.6, SURF - rd.h); cx.stroke();
      if (rd.cat) { cx.fillStyle = mixc([90, 58, 36], [28, 18, 14], nt); cx.fillRect(rd.x + rd.lean + sw * 1.6 - 2, SURF - rd.h - 10 * sc, 4 * sc, 12 * sc); }
    }
    // lily pads: one for every pond-size upgrade
    drawEnvSurface(nt);
    // algae strands, rooted at different depths so the floor has some distance to it
    var strands = ents[0].slice().sort(function (p, q) { return depth(p.ph) - depth(q.ph); });
    for (i = 0; i < strands.length; i++) {
      e = strands[i]; var w2 = S.motion ? Math.sin(clock * 0.9 + e.ph) * 7 : 0, ry = GY + depth(e.ph) * sc;
      cx.fillStyle = 'rgba(14,8,3,.4)'; cx.beginPath(); cx.ellipse(e.x, ry + 1, e.w * 2.4, e.w * 0.8, 0, 0, 6.28); cx.fill();
      cx.strokeStyle = 'rgba(91,209,111,.82)'; cx.lineWidth = e.w; cx.beginPath(); cx.moveTo(e.x, ry);
      cx.quadraticCurveTo(e.x + w2, ry - e.h * 0.5, e.x + w2 * 1.5, ry - e.h); cx.stroke();
      cx.fillStyle = 'rgba(150,255,170,.5)'; cx.beginPath(); cx.arc(e.x + w2 * 1.5, ry - e.h, e.w * 0.9, 0, 6.28); cx.fill();
    }
    drawLife(dt);
    drawMystery();
    // fleas
    for (i = 0; i < ents[1].length; i++) {
      e = ents[1][i]; cx.save(); cx.globalAlpha = clamp(e.fade, 0, 1); cx.translate(e.x, e.y);
      oval(0, 0, 7 * sc, 7 * sc, 0, 'rgba(255,143,94,.14)');
      cx.scale((e.vx < 0 ? -1 : 1) * sc * 0.92, sc * 0.92); fleaArt(e.ph); cx.restore();
    }
    // minnows
    for (i = 0; i < ents[2].length; i++) {
      e = ents[2][i]; var yy = e.y + Math.sin(e.ph * 0.25) * 8, tw = Math.sin(e.ph) * 3.2;
      var gl = e.gulp > 0 ? e.gulp / 0.32 : 0, ch = e.tg ? 1.35 : 1;
      cx.save(); cx.globalAlpha = clamp(e.fade, 0, 1); cx.translate(e.x, yy); cx.scale(e.d * sc * (1 + gl * 0.35), sc * (1 + gl * 0.3));
      minnowArt(tw, ch, gl);
      cx.restore();
    }
    drawPikes(dt);
    drawEnvOrbs();
    // lily pads and frogs
    for (i = 0; i < ents[3].length; i++) {
      e = ents[3][i]; var fx = e.x, fy = e.y, hopk = 0;
      if (e.hop > 0) { hopk = 1 - e.hop / 0.6; fx = e.x + (e.hx - e.x) * hopk; fy = e.y - Math.sin(hopk * 3.14) * 30 * sc; }
      var padx = e.hop > 0 ? e.hx : e.x;
      cx.fillStyle = '#1f5d3a'; cx.beginPath(); cx.ellipse(padx, SURF + 7, 20 * sc, 5.5 * sc, 0, 0, 6.28); cx.fill();
      cx.fillStyle = '#2b7a4b'; cx.beginPath(); cx.ellipse(padx, SURF + 5.5, 18 * sc, 4 * sc, 0, 0, 6.28); cx.fill();
      var air = e.hop > 0 ? Math.sin(hopk * 3.14) : 0, blink = (Math.sin(clock * 0.9 + e.x * 0.37) > 0.985);
      drawFrog(fx, fy + 1.5 * sc, sc * 1.02, e.f, { air: air, gulp: e.gulp > 0 ? e.gulp / 0.3 : 0, open: e.tt > 0 && e.tt < 0.8, blink: blink, ph: clock * 2.2 + e.x });
    }
    // frog tongues
    for (i = 0; i < ents[3].length; i++) {
      e = ents[3][i]; if (!(e.tt > 0)) continue;
      var fs = sc * 1.02, mx = e.x + e.f * 14.5 * fs, my = SURF + 1.5 * sc - 8 * fs, ext = Math.sin(Math.min(1, e.tt) * 3.14), tx2 = mx + (e.tx - mx) * ext, ty2 = my + (e.ty - my) * ext;
      cx.strokeStyle = '#ff7d8e'; cx.lineWidth = 3.4 * fs; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(mx, my); cx.lineTo(tx2, ty2); cx.stroke();
      cx.strokeStyle = '#ffb3be'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(mx, my - 1); cx.lineTo(tx2, ty2 - 1); cx.stroke();
      cx.fillStyle = '#ff5d73'; cx.beginPath(); cx.arc(tx2, ty2, 3.8 * fs, 0, 6.28); cx.fill();
    }
    // herons wading at the water's edge: feet in the shallows, body above the water
    var hs = hq();
    for (i = 0; i < ents[4].length; i++) {
      e = ents[4][i]; if (e.gone) continue;
      var f = e.f, lx = e.x + (e.tx - e.x) * f, stride = e.goal !== null && !e.hunted && S.motion ? Math.sin(e.step) : 0, fy2 = SURF + 13 * hs, by = fy2 - 70 * hs, pr = e.strike > 0 ? 1 - e.strike / 1.0 : 0, sk = e.strike > 0 ? Math.sin(pr * 3.14) : 0;
      var legC = mixc([217, 201, 160], [110, 104, 84], nt);
      cx.save(); cx.translate(e.x, 0); cx.scale(f, 1); cx.translate(-e.x, 0);
      cx.strokeStyle = legC; cx.lineWidth = 1.9 * hs; cx.beginPath(); cx.moveTo(e.x - 3 * hs + stride * 6 * hs, fy2 - Math.max(0, stride) * 5 * hs); cx.lineTo(e.x - 2 * hs, by + 10 * hs); cx.moveTo(e.x + 3 * hs - stride * 6 * hs, fy2 - Math.max(0, -stride) * 5 * hs); cx.lineTo(e.x + 2 * hs, by + 10 * hs); cx.stroke();
      cx.save(); cx.translate(e.x, by); cx.scale(hs, hs); heronBody(); cx.restore();
      for (k = -1; k <= 1; k++) stroke(legC, 1 * hs, [e.x - 3 * hs + stride * 6 * hs, fy2 - Math.max(0, stride) * 5 * hs, e.x + (k * 3 - 2) * hs, fy2 - Math.max(0, stride) * 5 * hs, e.x + (k * 4 + 1) * hs + stride * 6 * hs, fy2 + 1 * hs - Math.max(0, stride) * 5 * hs]);
      var h0x = e.x + 6 * hs, h0y = by - 46 * hs + (S.motion ? Math.sin(e.ph) * 1.5 : 0);
      var hx = h0x + ((e.strike > 0 ? lx : h0x) - h0x) * sk, hy = h0y + ((e.strike > 0 ? Math.max(e.ty, SURF + 8) : h0y) - h0y) * sk;
      var ang = e.strike > 0 ? Math.atan2(hy - by, hx - e.x) * sk * 0.7 : 0;
      cx.strokeStyle = TIERS[4].color; cx.lineWidth = 3.4 * hs; cx.beginPath(); cx.moveTo(e.x + 3 * hs, by - 11 * hs); cx.quadraticCurveTo(e.x - 9 * hs + (hx - h0x) * 0.3, (by - 11 * hs + hy) / 2 - 12 * hs * (1 - sk), hx, hy); cx.stroke();
      cx.save(); cx.translate(hx, hy); cx.rotate(e.strike > 0 ? Math.atan2(e.ty - hy, lx - hx) * sk : 0);
      cx.scale(hs, hs); heronHead();
      cx.restore(); cx.restore();
      // the legs stand in the water: a light wash over the shallows and rings around the feet
      cx.fillStyle = 'rgba(40,140,160,.30)'; cx.fillRect(e.x - 16 * hs, SURF + 1, 32 * hs, fy2 - SURF + 8 * hs);
      cx.strokeStyle = 'rgba(200,240,245,.5)'; cx.lineWidth = 1.2; var rr2 = (S.motion ? (clock * 7 + i * 3) % 9 : 4) + 4;
      cx.beginPath(); cx.ellipse(e.x, fy2 + 2, rr2 * hs * 1.2, rr2 * hs * 0.4, 0, 0, 6.28); cx.stroke();
    }
    drawSkaters(dt);
    // bubbles + particles (under the surface line)
    if (S.motion && Math.random() < dt * 2.2 && !titleOn || (titleOn && Math.random() < dt * 1.5)) parts.push({ k: 'b', x: rnd(0, W), y: GY - rnd(0, 20), vx: rnd(-6, 6), vy: -rnd(18, 42), l: 0, m: rnd(3, 7), r: rnd(1.5, 4), c: '' });
    if (st.event === 'rain' && st.eventT > 0 && S.motion) for (k = 0; k < 2; k++) parts.push({ k: 'r', x: rnd(0, W), y: -10, vx: -40, vy: rnd(420, 620), l: 0, m: 2, r: 1, c: '' });
    for (i = parts.length - 1; i >= 0; i--) {
      var q = parts[i]; q.l += dt;
      if (q.l >= q.m) { parts.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.k === 's') { if (q.w && q.y >= SURF) { ripples.push({ x: q.x, y: SURF + 3, r: 2, a: 0.45, rain: 1 }); parts.splice(i, 1); continue; } q.vy += 260 * dt; q.vx *= 0.985; cx.globalAlpha = 1 - q.l / q.m; cx.fillStyle = q.c; cx.beginPath(); cx.arc(q.x, q.y, q.r, 0, 6.28); cx.fill(); cx.globalAlpha = 1; }
      else if (q.k === 'b') { q.x += Math.sin(clock * 3 + q.m) * 0.3; if (q.y < SURF) { parts.splice(i, 1); continue; } cx.strokeStyle = 'rgba(200,245,255,.35)'; cx.lineWidth = 1; cx.beginPath(); cx.arc(q.x, q.y, q.r, 0, 6.28); cx.stroke(); }
      else { cx.strokeStyle = 'rgba(190,225,255,.45)'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(q.x, q.y); cx.lineTo(q.x + q.vx * 0.03, q.y - 11); cx.stroke(); if (q.y > SURF) { ripples.push({ x: q.x, y: SURF + 3, r: 2, a: 0.4, rain: 1 }); parts.splice(i, 1); } }
    }
    // surface line
    cx.strokeStyle = 'rgba(190,240,245,.5)'; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(-10, SURF);
    for (var x = 0; x <= (shoreOn() ? shoreX(1) : W + 20); x += 18) cx.lineTo(x, SURF + (S.motion ? Math.sin(x * 0.045 + clock * 1.3) * 1.4 : 0));
    cx.stroke();
    // eagles in the sky
    for (i = 0; i < ents[5].length; i++) {
      e = ents[5][i];
      var ep2 = eaglePos(e, i), ex = ep2.x, ey = ep2.y, dir = ep2.dir, fl = S.motion ? Math.sin(clock * 5 + i) : 0.2;
      var big = sc * (1.15 + (ep2.p > 0 ? 0.65 * Math.sin(ep2.p * 3.14) : 0));
      if (ep2.p > 0.3) fl = ep2.p < 0.45 ? 1 : fl;
      if (e.ate && e.dive > 0) miniCritter(4, ex, ey + 22 * big, big * 1.25, 0.5 * dir);
      cx.save(); cx.translate(ex, ey); cx.scale(dir * big, big);
      if (ep2.p > 0.25) { cx.strokeStyle = '#ffcf5a'; cx.lineWidth = 1.4; cx.beginPath(); cx.moveTo(-2, 2); cx.lineTo(0, 8); cx.lineTo(3, 9); cx.moveTo(2, 2); cx.lineTo(4, 7); cx.lineTo(7, 8); cx.stroke(); }
      eagleArt(fl);
      cx.restore();
    }
    if (shoreOn()) { drawFront(nt); drawUnder(); }
    // ambient night fireflies
    if (nt > 0.35) {
      for (i = 0; i < amb.length; i++) {
        var af = amb[i], ax = af.x + Math.sin(clock * af.sp + af.ph) * 30, ay = af.y + Math.cos(clock * af.sp * 1.3 + af.ph) * 10, aa = nt * (0.35 + 0.35 * Math.sin(clock * 2 + af.ph));
        cx.fillStyle = 'rgba(255,230,140,' + aa.toFixed(2) + ')'; cx.beginPath(); cx.arc(ax, ay, 2.2 * sc, 0, 6.28); cx.fill();
        cx.fillStyle = 'rgba(255,230,140,' + (aa * 0.25).toFixed(2) + ')'; cx.beginPath(); cx.arc(ax, ay, 7 * sc, 0, 6.28); cx.fill();
      }
    }
    // firefly bonus
    if (ff) {
      var pulse = 0.65 + 0.35 * Math.sin(clock * 6), rr = 30 * sc * (0.8 + 0.3 * pulse);
      var fg2 = cx.createRadialGradient(ff.x, ff.y, 1, ff.x, ff.y, rr);
      fg2.addColorStop(0, 'rgba(255,236,150,1)'); fg2.addColorStop(0.35, 'rgba(255,208,77,.55)'); fg2.addColorStop(1, 'rgba(255,208,77,0)');
      cx.fillStyle = fg2; cx.beginPath(); cx.arc(ff.x, ff.y, rr, 0, 6.28); cx.fill();
      cx.fillStyle = '#fff6c8'; cx.beginPath(); cx.arc(ff.x, ff.y, 3.2 * sc, 0, 6.28); cx.fill();
    }
    // event tint
    if (st.eventT > 0) {
      cx.fillStyle = st.event === 'bloom' ? 'rgba(70,220,110,.11)' : st.event === 'drought' ? 'rgba(210,170,90,.13)' : 'rgba(20,50,80,.16)';
      cx.fillRect(-20, -H - CAMX, wide + 40, H * 3 + CAMX);
    }
    drawTrail(dt);
    // ripples + floating text
    for (i = ripples.length - 1; i >= 0; i--) {
      var rp = ripples[i]; rp.r += (rp.big ? 260 : rp.rain ? 24 : 80) * dt; rp.a -= (rp.big ? 0.8 : rp.rain ? 1.2 : 1.0) * dt;
      if (rp.a <= 0) { ripples.splice(i, 1); continue; }
      cx.strokeStyle = 'rgba(255,232,170,' + rp.a.toFixed(2) + ')'; cx.lineWidth = rp.big ? 4 : 1.8;
      cx.beginPath(); cx.ellipse(rp.x, rp.y, rp.r, rp.r * (rp.big ? 0.6 : 0.42), 0, 0, 6.28); cx.stroke();
    }
    cx.font = '400 22px "Lilita One","Trebuchet MS",sans-serif'; cx.textAlign = 'center';
    for (i = floats.length - 1; i >= 0; i--) {
      var f = floats[i]; f.y -= 40 * dt; f.a -= 0.85 * dt;
      if (f.a <= 0) { floats.splice(i, 1); continue; }
      cx.globalAlpha = Math.min(1, f.a); cx.lineWidth = 4; cx.strokeStyle = '#4b2f00'; cx.strokeText(f.t, f.x, f.y); cx.fillStyle = '#ffd04d'; cx.fillText(f.t, f.x, f.y); cx.globalAlpha = 1;
    }
    cx.restore();
    // vignette
    var vg = cx.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,8,12,.55)');
    cx.fillStyle = vg; cx.fillRect(0, 0, W, H);
  }

  /* ---------- input on the pond ---------- */
  function stir(x, y) {
    if (Ads.busy) return;
    var now = performance.now(); combo = now - lastStir < 700 ? combo + 1 : 0; lastStir = now;
    var wet = st.eventT > 0 && (st.event === 'bloom' || st.event === 'rain');
    var gain = Math.max(1, 0.05 * currentIncome()) * (wet ? 3 : 1);
    addBio(gain); st.clicks++;
    ripples.push({ x: x, y: Math.max(y, SURF + 6), r: 4, a: 0.85 }); if (ripples.length > 24) ripples.shift();
    floatText(x, y - 10, '+' + fmt(gain)); spark(x, y, 6, '#ffe9a0'); scatter(x, y);
    if (st.clicks <= 12) splash(x, y);
    Snd.init(); Snd.stir(combo); buzz(6); bumpBank();
    if (st.eventT > 0 && st.event === 'drought' && ++st.cool >= COOL) {
      var r = Math.max(300, currentIncome() * 120); addBio(r); st.event = ''; st.eventT = 0;
      toast('You cooled the pond!', 'The hot day is over. +' + fmt(r) + ' biomass', 'pond'); Snd.goal(); spark(x, y, 24, '#9fe8ff');
    }
    refresh();
  }
  var drag = null, touches = {};
  function toWorld(ev) { var r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) }; }
  function inWorld(p) { return { x: p.x + sx * W, y: p.y - viewY() }; }
  // only the water stirs; dragging the sky, the soil or the land moves the camera instead
  function isWater(x, y) { return !shoreOpen() || (y >= SURF - 6 && x <= waterX()); }
  function twoMid() { var k = Object.keys(touches); return { x: (touches[k[0]].x + touches[k[1]].x) / 2, y: (touches[k[0]].y + touches[k[1]].y) / 2 }; }
  function startPan(id, p) { drag = { id: id, x0: p.x, y0: p.y, lx: p.x, ly: p.y, cam0: cam, sx0: sxT, ly0: lyT, mode: 'move' }; }
  cv.addEventListener('pointerdown', function (ev) {
    if (titleOn) return;
    var p = toWorld(ev), w = inWorld(p), x = w.x, y = w.y;
    touches[ev.pointerId] = p;
    try { cv.setPointerCapture(ev.pointerId); } catch (e) {}
    if (shoreOpen() && Object.keys(touches).length === 2) { startPan('two', twoMid()); return; }
    if (shoreOpen() && lookMode) { startPan(ev.pointerId, p); return; }
    drag = { id: ev.pointerId, x0: p.x, y0: p.y, lx: p.x, ly: p.y, cam0: cam, sx0: sxT, ly0: lyT, mode: '' };
    sweepDist = 0;
    if (ff && Math.hypot(ff.x - x, ff.y - y) < 48 * sc) { catchFirefly(); return; }
    if (mf && !mf.got && Math.pow((mf.x - x) / (mf.kind.len * 0.62 * sc), 2) + Math.pow((mf.y - y) / (36 * sc), 2) < 1) { catchMystery(); return; }
    if (!isWater(x, y)) { if (shoreOpen()) drag.mode = 'move'; return; }
    stir(x, y);
  });
  cv.addEventListener('pointermove', function (ev) {
    var p = toWorld(ev);
    if (touches[ev.pointerId]) touches[ev.pointerId] = p;
    if (!drag) return;
    if (drag.id === 'two') { if (Object.keys(touches).length < 2) return; p = twoMid(); }
    else if (drag.id !== ev.pointerId) return;
    var dx = p.x - drag.x0, dy = p.y - drag.y0;
    if (drag.mode === 'move') {
      // Both ways at once. A little slant is ignored, so a sideways swipe doesn't tilt the ground.
      var ny = drag.ly0 + slant(dy, dx) / (H * 0.45); if (drag.ly0 < 0) ny = Math.min(0, ny); else if (drag.ly0 > 0) ny = Math.max(0, ny);
      moveTo(drag.ly0 < 0 && ny < 0 ? drag.sx0 : drag.sx0 - slant(dx, dy) / W, ny); sx = sxT; ly = lyT; return;
    }
    if (!drag.mode) {
      if (Math.hypot(dx, dy) < 12) return;
      // without the shore, a mostly upward or downward drag still scrolls a tall pond
      drag.mode = !shoreOn() && camMax() > 0 && Math.abs(dy) > Math.abs(dx) * 1.2 ? 'pan' : 'sweep';
      if (drag.mode === 'sweep') { strokeId++; var f = inWorld({ x: drag.x0, y: drag.y0 }); addTrail(f.x, f.y); }
    }
    if (drag.mode === 'pan') { camT = clamp(drag.cam0 + dy, 0, camMax()); cam = camT; return; }
    // fast moves arrive bundled; the in-between positions keep the curve round
    var all = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
    for (var i = 0; i < all.length - 1; i++) { var q = inWorld(toWorld(all[i])); addTrail(q.x, q.y); }
    var w = inWorld(p); addTrail(w.x, w.y);
    if (w.x <= waterX()) sweep(w.x, w.y, p.x - drag.lx, p.y - drag.ly);
    drag.lx = p.x; drag.ly = p.y;
  });
  // Dragging through the water: the faster you move, the faster it stirs (up to about 11 a second)
  function sweep(x, y, mx, my) {
    if (y < SURF - 6 || Ads.busy) return;
    var len = Math.hypot(mx, my); if (!len) return;
    sweepDist += len;
    if (S.motion) {
      if (Math.random() < 0.3) parts.push({ k: 'b', x: x + rnd(-9, 9), y: y + rnd(-9, 9), vx: rnd(-14, 14), vy: -rnd(18, 44), l: 0, m: rnd(0.7, 1.6), r: rnd(1.2, 3.2), c: '' });
      current(x, y, mx / len, my / len);
    }
    if (sweepDist >= 40 && performance.now() - lastStir >= 90) { sweepDist = 0; stir(x, y); }
  }
  function addTrail(x, y) {
    if (!S.motion || y < SURF) return;
    var last = trail[trail.length - 1];
    if (last && last.s === strokeId && Math.hypot(x - last.x, y - last.y) < 4) return;
    trail.push({ x: x, y: y, l: 0, s: strokeId }); if (trail.length > 90) trail.shift();
  }
  function current(x, y, ux, uy) {
    var reach = 70 * sc, i, e;
    for (i = 0; i < ents[1].length; i++) { e = ents[1][i]; if (Math.hypot(e.x - x, e.y - y) < reach) { e.vx = ux * 60; e.vy = uy * 60; e.dash = Math.max(e.dash || 0, 0.35); } }
    for (i = 0; i < ents[2].length; i++) { e = ents[2][i]; if (Math.hypot(e.x - x, e.y - y) < reach) { e.x += ux * 3; e.y = clamp(e.y + uy * 3, SURF + 22, GY - 30); } }
  }
  var TRAIL_LIFE = 0.3;
  function drawTrail(dt) {
    for (var i = trail.length - 1; i >= 0; i--) { trail[i].l += dt; if (trail[i].l > TRAIL_LIFE) trail.splice(i, 1); }
    var from = 0;
    for (i = 1; i <= trail.length; i++) if (i === trail.length || trail[i].s !== trail[from].s) { ribbon(trail.slice(from, i)); from = i; }
  }
  // one filled shape that tapers to a point, so there are no joints or overlapping dots
  function ribbon(pts) {
    if (pts.length < 2) return;
    var line = [], i, j;
    for (i = 0; i < pts.length - 1; i++) {   // Catmull-Rom curve through the pointer positions
      var a = pts[i - 1] || pts[i], b = pts[i], c = pts[i + 1], d = pts[i + 2] || c;
      var n = Math.max(1, Math.ceil(Math.hypot(c.x - b.x, c.y - b.y) / 8));
      for (j = i ? 1 : 0; j <= n; j++) {
        var t = j / n, t2 = t * t, t3 = t2 * t;
        line.push({
          x: 0.5 * (2 * b.x + (c.x - a.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (3 * b.x - a.x - 3 * c.x + d.x) * t3),
          y: 0.5 * (2 * b.y + (c.y - a.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (3 * b.y - a.y - 3 * c.y + d.y) * t3),
          l: b.l + (c.l - b.l) * t
        });
      }
    }
    var left = [], right = [], head = 0, hw = 0;
    for (i = 0; i < line.length; i++) {
      var p = line[i], q = line[Math.min(i + 1, line.length - 1)], o = line[Math.max(i - 1, 0)];
      var ang = Math.atan2(q.y - o.y, q.x - o.x), k = Math.max(0, 1 - p.l / TRAIL_LIFE), w = 7 * k * Math.min(1, i / 6);
      left.push({ x: p.x + Math.sin(ang) * w, y: p.y - Math.cos(ang) * w });
      right.push({ x: p.x - Math.sin(ang) * w, y: p.y + Math.cos(ang) * w });
      head = ang; hw = w;
    }
    var tip = line[line.length - 1];
    cx.fillStyle = 'rgba(190,240,255,.32)'; cx.beginPath(); cx.moveTo(left[0].x, left[0].y);
    for (i = 1; i < left.length; i++) cx.lineTo(left[i].x, left[i].y);
    cx.arc(tip.x, tip.y, hw, head - Math.PI / 2, head + Math.PI / 2);
    for (i = right.length - 1; i >= 0; i--) cx.lineTo(right[i].x, right[i].y);
    cx.closePath(); cx.fill();
  }
  function endDrag(ev) { delete touches[ev.pointerId]; if (drag && (drag.id === ev.pointerId || drag.id === 'two')) drag = null; }
  cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
  var wheelAt = 0, wheelHeld = false;
  cv.addEventListener('wheel', function (ev) {
    if (shoreOpen()) { ev.preventDefault(); var side = ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX, up = ev.shiftKey ? 0 : ev.deltaY;
      var rs = side; side = slant(side, up); up = slant(up, rs);
      var now = performance.now(), ny = lyT - up / 500; if (now - wheelAt > 250) wheelHeld = false; wheelAt = now;
      if ((lyT < 0 && ny >= 0) || (lyT > 0 && ny <= 0)) { ny = 0; wheelHeld = true; } else if (wheelHeld) ny = lyT;
      moveTo(lyT < 0 && ny < 0 ? sxT : sxT + side / 700, ny); return; }
    if (camMax() <= 0 || shoreOn()) return; ev.preventDefault(); camT = clamp(camT - ev.deltaY * 0.6, 0, camMax());
  }, { passive: false });
  function spawnFirefly() { var d = Math.random() < 0.5 ? 1 : -1; ff = { x: d > 0 ? -20 : W + 20, y: rnd(SURF + 40, GY - 60), vx: d * rnd(40, 70), base: 0, t: 0, life: 16, ph: rnd(0, 6.28) }; ff.base = ff.y; Snd.event(); toast('A firefly drifts by', 'Catch it before it leaves!', 'spark'); }
  function moveFirefly(dt) {
    if (!ff) return; ff.t += dt; ff.life -= dt; ff.x += ff.vx * dt; ff.y = ff.base + Math.sin(ff.t * 1.7 + ff.ph) * 46;
    if (ff.life <= 0 || ff.x < -40 || ff.x > W + 40) { ff = null; ffNext = rnd(50, 100); }
  }
  function catchFirefly() {
    var inc = currentIncome(); st.fireflies++;
    if (Math.random() < 0.65) { var g = Math.max(40, inc * rnd(45, 100)); addBio(g); floatText(ff.x, ff.y - 12, '+' + fmt(g)); toast('Firefly gift', '+' + fmt(g) + ' biomass', 'spark'); }
    else { st.buffT = Math.max(st.buffT, 20); st.buffMult = 4; toast('Feeding frenzy!', 'Production \u00d74 for 20 seconds', 'spark'); }
    spark(ff.x, ff.y, 30, '#ffe27a'); Snd.init(); Snd.firefly(); ff = null; ffNext = rnd(70, 130); bumpBank(); refresh();
  }
  // Mystery fish: a big dark shape in the background. Tapping it shows what it was.
  var FISH = [
    { id: 'catfish', name: 'a catfish', odds: 0.55, pay: 1, len: 130, tall: 22, color: '#7d9078', fin: '#53664f', belly: '#dcd9bd', ink: 'rgba(22,32,24,.65)' },
    { id: 'eel', name: 'an eel', odds: 0.3, pay: 1.5, len: 180, tall: 10, color: '#8a9444', fin: '#59622a', belly: '#e8df8e', ink: 'rgba(30,34,8,.6)' },
    { id: 'carp', name: 'a golden carp', odds: 0.15, pay: 3, len: 115, tall: 30, color: '#ffad2e', fin: '#e8690c', belly: '#ffedb0', ink: 'rgba(130,52,0,.6)' }
  ];
  function spawnMystery() {
    var r = Math.random(), k = 0;
    while (k < FISH.length - 1 && r > FISH[k].odds) r -= FISH[k++].odds;
    var d = Math.random() < 0.5 ? 1 : -1, len = FISH[k].len * sc;
    mf = { kind: FISH[k], d: d, x: d > 0 ? -len : W + len, y: rnd(SURF + 70, Math.max(SURF + 80, GY - 90)), v: Math.max(55, W / 13), t: 0, got: false, fade: 1 };
    Snd.event(); toast('Something big is swimming by', 'Tap the dark shape to see what it is.', 'minnow');
  }
  function moveMystery(dt) {
    if (!mf) return;
    mf.t += dt; mf.x += mf.d * mf.v * (mf.got ? 4 : 1) * dt; if (mf.got) mf.fade -= dt * 0.8;
    if (mf.fade <= 0 || mf.x < -2 * mf.kind.len * sc || mf.x > W + 2 * mf.kind.len * sc) { mf = null; mfNext = rnd(60, 110); }
  }
  function catchMystery() {
    var k = mf.kind, g = Math.max(60, currentIncome() * rnd(60, 90)) * k.pay, first = !st.seen[k.id];
    mf.got = true; addBio(g); st.seen[k.id] = 1; if (first) $('#bMenu').classList.add('fresh');
    floatText(mf.x, mf.y - 24, '+' + fmt(g));
    toast('It was ' + k.name + '!', '+' + fmt(g) + ' biomass' + (first ? ' \u00b7 new in your journal' : ''), 'minnow');
    spark(mf.x, mf.y, 30, k.color); Snd.init(); Snd.firefly(); buzz([20, 30, 40]); bumpBank(); refresh();
  }
  function drawMystery() {
    if (!mf) return;
    var k = mf.kind, L = k.len, T = k.tall, eel = k.id === 'eel', got = mf.got, i, x;
    var wave = function (x) { return S.motion ? Math.sin(mf.t * 4 + x * 0.05) * (eel ? 7 : 3) * (0.5 - x / L) : 0; };
    var half = function (x) { return T * Math.pow(Math.sin(Math.PI * (0.015 + clamp((L / 2 - x) / L, 0, 1) * 0.94)), 0.6); };
    var top = function (x) { return wave(x) - half(x); }, bot = function (x) { return wave(x) + half(x) * 0.8; };
    var body = got ? k.color : '#020b10', fin = got ? k.fin : '#03111a';
    var ink = got ? k.ink : 'rgba(140,205,230,.3)';   // dark fish: just enough line to hint at what it is
    function shape(pts, fill) {
      cx.beginPath(); cx.moveTo(pts[0], pts[1]);
      for (var n = 2; n < pts.length; n += 4) cx.quadraticCurveTo(pts[n], pts[n + 1], pts[n + 2], pts[n + 3]);
      cx.closePath(); cx.fillStyle = fill; cx.fill(); cx.strokeStyle = ink; cx.lineWidth = 0.9; cx.stroke();
    }
    function line(x1, y1, qx, qy, x2, y2, w) { cx.strokeStyle = ink; cx.lineWidth = w || 1; cx.beginPath(); cx.moveTo(x1, y1); cx.quadraticCurveTo(qx, qy, x2, y2); cx.stroke(); }
    cx.save(); cx.globalAlpha = clamp(mf.fade, 0, 1) * (got ? 1 : 0.86); cx.translate(mf.x, mf.y); cx.scale(mf.d * sc, sc); cx.lineCap = 'round'; cx.lineJoin = 'round';
    var tx = -L / 2, ty = wave(tx), flap = S.motion ? Math.sin(mf.t * 5) * 3 : 0;
    // back and belly fins sit behind the body
    if (eel) { shape([L * 0.05, top(L * 0.05), -L * 0.2, top(-L * 0.2) - 9, tx, ty, -L * 0.2, bot(-L * 0.2) + 8, -L * 0.05, bot(-L * 0.05)], fin); }
    else {
      shape([L * 0.12, top(L * 0.12) + 2, -L * 0.02, top(0) - T * 0.85, -L * 0.2, top(-L * 0.2) - T * 0.35, -L * 0.16, top(-L * 0.16), -L * 0.22, top(-L * 0.22) + 3], fin);
      shape([-L * 0.18, bot(-L * 0.18) - 2, -L * 0.24, bot(-L * 0.24) + T * 0.6, -L * 0.36, bot(-L * 0.36) + T * 0.35, -L * 0.3, bot(-L * 0.3), -L * 0.3, bot(-L * 0.3) - 3], fin);
      for (i = 0; i < 4; i++) line(L * (0.05 - i * 0.055), top(L * (0.05 - i * 0.055)), L * (0.02 - i * 0.055), top(0) - T * 0.3, L * (-0.03 - i * 0.052), top(0) - T * (0.5 - i * 0.07), 0.7);
    }
    // tail with rays
    var tw = eel ? T * 0.9 : T;
    shape([tx + 8, ty - 3, tx - tw * 0.4, ty - tw * 0.5, tx - tw * 1.05, ty - tw * 0.85 + flap, tx - tw * 0.5, ty + flap * 0.3, tx - tw * 1.05, ty + tw * 0.85 + flap, tx - tw * 0.4, ty + tw * 0.5, tx + 8, ty + 3], fin);
    for (i = -2; i <= 2; i++) line(tx + 2, ty + i, tx - tw * 0.4, ty + i * tw * 0.2, tx - tw * 0.85, ty + i * tw * 0.3 + flap, 0.7);
    // body
    cx.beginPath();
    for (i = 0; i <= 24; i++) { x = L / 2 - L * i / 24; cx.lineTo(x, top(x)); }
    for (i = 24; i >= 0; i--) { x = L / 2 - L * i / 24; cx.lineTo(x, bot(x)); }
    cx.closePath();
    var fill = body;
    if (got) { fill = cx.createLinearGradient(0, -T, 0, T * 0.8); fill.addColorStop(0, k.fin); fill.addColorStop(0.45, k.color); fill.addColorStop(1, k.belly); }
    cx.fillStyle = fill; cx.fill(); cx.strokeStyle = ink; cx.lineWidth = 1.1; cx.stroke();
    cx.save(); cx.clip();
    if (k.id === 'carp') {   // rows of scales
      for (var r = -2; r <= 2; r++) for (x = -L * 0.4 + (r & 1) * 5; x < L * 0.2; x += 10) { var sy = wave(x) + r * T * 0.3; cx.strokeStyle = ink; cx.lineWidth = 0.8; cx.beginPath(); cx.arc(x, sy, 5.2, Math.PI * 0.55, Math.PI * 1.45); cx.stroke(); }
    } else if (k.id === 'catfish') {   // blotched skin
      cx.fillStyle = got ? 'rgba(35,48,38,.45)' : 'rgba(140,205,230,.1)';
      for (i = 0; i < 16; i++) { x = -L * 0.42 + (i * 47 % 82) / 82 * L * 0.62; cx.beginPath(); cx.ellipse(x, wave(x) - T * 0.55 + (i * 29 % 17) / 17 * T * 0.7, 2.2 + i % 3, 1.4 + i % 2, 0.3, 0, 6.28); cx.fill(); }
    }
    cx.restore();
    // side line
    cx.setLineDash([3, 3]); line(L * 0.22, wave(L * 0.22), 0, wave(0) + 2, -L * 0.42, wave(-L * 0.42)); cx.setLineDash([]);
    // gill cover and slits
    var gx = L / 2 - L * (eel ? 0.17 : 0.25);
    line(gx + 4, top(gx) + half(gx) * 0.25, gx - (eel ? 6 : 11), wave(gx), gx + 3, bot(gx) - half(gx) * 0.2, 1.6);
    if (!eel) line(gx + 10, top(gx) + half(gx) * 0.45, gx - 1, wave(gx) + 1, gx + 9, bot(gx) - half(gx) * 0.35, 0.8);
    // side fin, gently rowing
    var px = gx - 6, py = wave(gx) + T * 0.3;
    shape([px, py, px - T * 0.5, py + T * 0.1, px - T * (eel ? 1.6 : 1), py + T * (eel ? 1.2 : 0.75) + flap, px - T * 0.2, py + T * 0.7, px + 3, py + 3], fin);
    // mouth, eye, whiskers
    var nx = L / 2, ex = L / 2 - L * (eel ? 0.08 : 0.12), ey = wave(ex) - half(ex) * 0.28;
    line(nx - 1, wave(nx) + 1, nx - 7, wave(nx) + 4, nx - (eel ? 13 : 12), wave(nx) + 3, 1.3);
    if (k.id === 'catfish') {
      cx.strokeStyle = got ? k.color : '#020b10';
      [[-2, 20, -6, 30, 4], [4, 18, 8, 24, 22], [0, 10, 12, 8, 24]].forEach(function (w, n) { var sway = S.motion ? Math.sin(mf.t * 3 + n) * 2 : 0; cx.lineWidth = n === 2 ? 1.4 : 2; cx.beginPath(); cx.moveTo(nx - 5, wave(nx) + w[0]); cx.quadraticCurveTo(nx + w[1], wave(nx) + w[2], nx + w[3], wave(nx) + w[4] + sway); cx.stroke(); });
      cx.strokeStyle = ink; cx.lineWidth = 0.6; cx.beginPath(); cx.moveTo(nx - 5, wave(nx) - 2); cx.quadraticCurveTo(nx + 20, wave(nx) - 6, nx + 30, wave(nx) + 4); cx.stroke();
    }
    var er = eel ? 2.6 : 4;
    if (got) { cx.fillStyle = '#f6f1d0'; cx.beginPath(); cx.arc(ex, ey, er, 0, 6.28); cx.fill(); cx.fillStyle = '#10222a'; cx.beginPath(); cx.arc(ex + 0.8, ey, er * 0.6, 0, 6.28); cx.fill(); cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(ex + 1.6, ey - 1, er * 0.22, 0, 6.28); cx.fill(); }
    else { cx.fillStyle = 'rgba(190,240,255,.25)'; cx.beginPath(); cx.arc(ex, ey, er * 2, 0, 6.28); cx.fill(); cx.fillStyle = '#d8f6ff'; cx.beginPath(); cx.arc(ex, ey, er * 0.7, 0, 6.28); cx.fill(); }
    cx.restore();
  }
  function startEvent() {
    var ids = ['bloom', 'rain', 'bloom', 'rain', 'drought'], id = ids[Math.floor(Math.random() * ids.length)], ev = EVENTS[id];
    st.event = id; st.eventT = ev.secs; st.cool = 0; Snd.event();
    toast(ev.name, ev.text + '. ' + (id === 'drought' ? 'Stir ' + COOL + ' times to cool it.' : 'Stirs collect \u00d73 while it lasts.'), 'pond', 5000);
  }

  /* ---------- chart ---------- */
  var chartC = $('#chart'), ccx = chartC.getContext('2d');
  function drawChart() {
    if ($('#menu').hidden || $('#mStats').hidden) return;
    var w = chartC.clientWidth || 320, h = chartC.clientHeight || 150, d = Math.min(2, window.devicePixelRatio || 1);
    if (chartC.width !== Math.round(w * d)) { chartC.width = Math.round(w * d); chartC.height = Math.round(h * d); }
    ccx.setTransform(d, 0, 0, d, 0, 0); ccx.clearRect(0, 0, w, h);
    var L = 32, B = 16, T = 6, R = 6, pw = w - L - R, ph = h - T - B, mx = 1, t, i;
    hist.forEach(function (a) { a.forEach(function (v) { if (v != null && v > mx) mx = v; }); });
    mx = Math.ceil(mx); var sy = mx > 12 ? 4 : mx > 6 ? 2 : 1;
    ccx.font = '10px "DM Mono",monospace'; ccx.textAlign = 'right'; ccx.textBaseline = 'middle';
    for (var g = 0; g <= mx; g += sy) {
      var y = T + ph - (g / mx) * ph; ccx.strokeStyle = 'rgba(160,232,238,.14)'; ccx.lineWidth = 1; ccx.beginPath(); ccx.moveTo(L, y); ccx.lineTo(w - R, y); ccx.stroke();
      ccx.fillStyle = '#7fa8ad'; ccx.fillText(g === 0 ? '1' : '1e' + g, L - 4, y);
    }
    ccx.textBaseline = 'alphabetic';
    for (t = 0; t < NT; t++) {
      var a = hist[t]; if (a.length < 2) continue;
      ccx.strokeStyle = TIERS[t].color; ccx.lineWidth = 2; ccx.lineJoin = 'round'; ccx.beginPath(); var started = false;
      for (i = 0; i < a.length; i++) {
        if (a[i] == null) continue;
        var xx = L + pw * (1 - (a.length - 1 - i) / 179), yy = T + ph - (a[i] / mx) * ph;
        if (!started) { ccx.moveTo(xx, yy); started = true; } else ccx.lineTo(xx, yy);
      }
      ccx.stroke();
    }
  }

  /* ---------- clock ---------- */
  var last = Date.now(), tAcc = 0, saveAcc = 0, pendingAway = null;
  function away(secs) {
    var cap = offlineCap(st), use = Math.min(secs, cap), gained = fastForward(st, use);
    if (use >= 30 || pendingAway) pendingAway = { secs: use + (pendingAway ? pendingAway.secs : 0), gained: gained + (pendingAway ? pendingAway.gained : 0) };
    resetHist();
    if (!titleOn && !document.hidden) flushAway();
  }
  function flushAway() {
    if (!pendingAway) return; var m = Math.round(pendingAway.secs / 60);
    toast('Welcome back!', 'Away for ' + (m >= 90 ? (m / 60).toFixed(1) + ' hours' : m + ' min') + '. The pond earned ' + fmt(pendingAway.gained) + ' biomass.', 'pond', 8000);
    pendingAway = null;
  }
  function second() {
    var p = derive(st), eq = equilibrium(p, st.tiers), i;
    for (i = 0; i < NT; i++) { hist[i].push(i < st.tiers ? Math.log10(st.N[i] + 1) : null); if (hist[i].length > 180) hist[i].shift(); }
    if (!snapN || st.time - snapT >= 3) {
      if (snapN) for (i = 0; i < NT; i++) rates[i] = Math.log((st.N[i] + 1) / (snapN[i] + 1)) / Math.max(1, st.time - snapT);
      snapN = st.N.slice(); snapT = st.time;
    }
    if (st.tiers >= 3 && eq.limit === null) st.stableT += 1; else st.stableT = 0;
    var whole = st.tiers >= 6 && st.snails && st.snailMode > 0 && st.pike && st.pikeMode > 0 && eq.limit === null && st.S >= 1;
    for (i = 0; whole && i < NT; i++) if (st.N[i] < 1) whole = false;
    st.fullT = whole ? st.fullT + 1 : 0;
    if (!titleOn) {
      checkDaily(); checkGoals(); checkAch(); checkChallenges(); checkJournal(false);
      evNext -= 1; ffNext -= 1; mfNext -= 1;
      if (mfNext <= 0 && !mf) spawnMystery();
      if (evNext <= 0) { if (!st.eventT && st.tiers >= 2) startEvent(); evNext = rnd(160, 300); }
      if (ffNext <= 0 && !ff) spawnFirefly();
    }
    refresh(); drawChart();
  }
  function tick() {
    var now = Date.now(), dt = (now - last) / 1000; last = now;
    if (dt <= 0 || Ads.busy) return;
    if (dt > 4) { away(dt); refresh(); return; }
    step(st, derive(st), dt);
    tAcc += dt; saveAcc += dt;
    if (tAcc >= 1) { tAcc = 0; second(); }
    if (saveAcc >= 10) { saveAcc = 0; save(); }
  }
  var lastF = performance.now();
  var nextF = 0, lastInput = performance.now();
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, function () { lastInput = performance.now(); }, { passive: true, capture: true }); });
  function frame(now) {
    // high-refresh screens would otherwise redraw 144-165 times a second
    var gap = 1000 / (now - lastInput < 15000 || jar ? 60 : 30);
    if (now < nextF - 2) { requestAnimationFrame(frame); return; }
    nextF = now - nextF > gap ? now + gap : nextF + gap;
    var dt = Math.min(0.1, (now - lastF) / 1000); lastF = now; clock += dt;
    if (shake > 0) shake = Math.max(0, shake - 22 * dt);
    if (!titleOn) { /* camera limits follow the jar too */ }
    var cmx = camMax(); camT = clamp(camT, 0, cmx); if (!(drag && drag.moved)) cam += (camT - cam) * Math.min(1, dt * 9); cam = clamp(cam, 0, cmx);
    if (!lookSeen && !shoreOn() && cmx > 0) { lookSeen = 1; try { localStorage.setItem('tinyEcosystem.look', '1'); } catch (e) {} setTimeout(function () { toast('Look up!', 'Drag the pond down (or scroll up) to see above the water', 'pond'); }, 1200); }
    if (!document.hidden) { paintCoach(); if (!titleOn) { envSync(true); envStep(dt); jarStep(dt); } syncEnts(); moveEnts(dt); moveFirefly(dt); moveMystery(dt); predation(dt); moveShoreCam(dt); drawScene(dt); paintShoreUI(); drawJar(); paintJournal(); }
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) save();
    else { tick(); if (!titleOn) flushAway(); }
    if (Snd.ctx) { try { if (document.hidden) Snd.ctx.suspend(); else if (S.sound) Snd.ctx.resume(); } catch (e) {} }
  });
  window.addEventListener('pagehide', save);
  window.addEventListener('resize', function () { sizeScene(); drawChart(); });

  /* ---------- boot ---------- */
  function start(d) {
    loadSettings();
    var raw = (d && d.save) ? (function () { try { return JSON.parse(d.save); } catch (e) { return null; } })() : readSave();
    st = sanitize(raw); backfillJournal();
    buildHUD(); sizeScene(); resetHist(); envReset();
    var secs = raw && raw.saved ? (Date.now() - st.saved) / 1000 : 0;
    if (secs > 20) away(secs);
    last = Date.now();
    var had = st.earnedAll > 0 || st.clicks > 0;
    initAds();
    initPlayTime();
    $('#playBtn').textContent = had ? 'Continue' : 'Play';
    if (had) $('#titleSub').textContent = (st.evolutions ? 'Evolution ' + st.evolutions + ' \u00b7 ' : '') + TIERS[st.tiers - 1].name + ' \u00b7 ' + fmt(st.earnedAll) + ' biomass earned';
    refresh(); drawChart();
    setInterval(tick, 200);
    requestAnimationFrame(frame);
    function enter(instant) {
      titleOn = false; $('#title').classList.add('gone'); $('#hud').hidden = false;
      if (instant) $('#title').hidden = true; else setTimeout(function () { $('#title').hidden = true; }, 700);
      sizeScene(); checkDaily(); refresh();
      flushAway();
      // a returning player on a new day is shown the gift
      if (had && dailyOpen() && giftReady() && st.dayLast) openSheet('daily');
    }
    $('#playBtn').addEventListener('click', function () { Snd.init(); Snd.apply(); enter(false); });
    if (!had) {
      enter(true);
      // browsers only allow sound after the first tap
      window.addEventListener('pointerdown', function () { Snd.init(); Snd.apply(); }, { once: true, capture: true });
    }
    if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(function () { return { save: JSON.stringify(st) }; });
  }
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start({});
})();
