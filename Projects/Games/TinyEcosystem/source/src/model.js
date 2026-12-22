'use strict';
/* ===== Tiny Ecosystem: pure model (no DOM). Tested in Node, inlined into the page. ===== */

// Six trophic tiers. Each tier eats the one below it.
const TIERS = [
  { id: 'algae',  name: 'Algae',       short: 'algae',   color: '#5bd16f', value: 0.04,  unlock: 0,     blurb: 'Sunlight in, green out. Everything else lives off this.' },
  { id: 'fleas',  name: 'Water fleas', short: 'fleas',   color: '#ff8f5e', value: 0.5,   unlock: 80,    blurb: 'Tiny grazers. They keep the algae from clogging the pond.' },
  { id: 'minnow', name: 'Minnows',     short: 'minnows', color: '#58b4ff', value: 7,     unlock: 2e5,   blurb: 'Silver schools that hunt fleas. The first real money.' },
  { id: 'frog',   name: 'Frogs',       short: 'frogs',   color: '#b4e34a', value: 110,   unlock: 3e8,   blurb: 'Ambush hunters. They need a fat minnow population.' },
  { id: 'heron',  name: 'Herons',      short: 'herons',  color: '#eee8d6', value: 1900,  unlock: 6e9,   blurb: 'Patient waders at the water\u2019s edge. Hungry and valuable.' },
  { id: 'eagle',  name: 'Eagles',      short: 'eagles',  color: '#e8a860', value: 45000, unlock: 8e10,  needEvo: 1, blurb: 'Sky hunters that only visit an evolved pond.' },
];
const NT = TIERS.length;
function zeros() { const a = []; for (let i = 0; i < NT; i++) a.push(0); return a; }

// Base biology of consumers (tiers 1..NT-1).
// a: max intake per predator per second, e: conversion of food to offspring,
// m: death rate per second, c: crowding (how much predators get in each other's way).
const BASE = [
  null,
  { a: 0.30, e: 0.30, m: 0.050, c: 1.0 },
  { a: 0.26, e: 0.30, m: 0.040, c: 1.0 },
  { a: 0.22, e: 0.30, m: 0.035, c: 1.0 },
  { a: 0.20, e: 0.30, m: 0.030, c: 1.0 },
  { a: 0.18, e: 0.30, m: 0.025, c: 1.2 },
];
const R0 = 0.30;   // algae regrowth per second
const K0 = 100;    // algae carrying capacity of the starting pond

// Upgrades. cost(level) = base * growth^level
const UPGRADES = [];
UPGRADES.push({ id: 'pond', tier: -1, name: 'Pond size', verb: '+60% algae capacity', base: 20, growth: 2.2, max: 14 });
UPGRADES.push({ id: 'sun',  tier: -1, name: 'Sunlight', verb: '+25% algae regrowth', base: 45, growth: 2.2, max: 8 });
const TIER_COST = [1, 1, 100, 2e4, 2e6, 2e7];
for (let i = 0; i < NT; i++) {
  if (i < NT - 1) UPGRADES.push({ id: 'shel' + i, tier: i, kind: 'shel', verb: 'Predators catch ' + TIERS[i].short + ' 20% harder', base: 40 * TIER_COST[i] + 20, growth: 2.2, max: 8 });
  if (i >= 1) {
    UPGRADES.push({ id: 'eff' + i, tier: i, kind: 'eff', verb: '+12% food turned into ' + TIERS[i].short, base: 30 * TIER_COST[i] + 30, growth: 2.2, max: 10 });
    UPGRADES.push({ id: 'vit' + i, tier: i, kind: 'vit', verb: '8% fewer ' + TIERS[i].short + ' die', base: 35 * TIER_COST[i] + 30, growth: 2.2, max: 10 });
  }
}
const UP = {};
UPGRADES.forEach(u => { UP[u.id] = u; });

// Evolution traits (permanent, bought with evolution points).
const TRAITS = [
  { id: 'hardy',   name: 'Hardy genes',     desc: '+25% biomass income per level', base: 1, step: 1, max: 40 },
  { id: 'metab',   name: 'Fast metabolism', desc: '+5% digestion for every consumer', base: 2, step: 1, max: 12 },
  { id: 'water',   name: 'Rich water',      desc: '+50% starting pond capacity', base: 2, step: 2, max: 12 },
  { id: 'seed',    name: 'Head start',      desc: 'Begin each run with more tiers already living', base: 4, step: 6, max: 3 },
  { id: 'reach',   name: 'Deep roots',      desc: '+1 maximum level on every pond upgrade', base: 3, step: 3, max: 8 },
  { id: 'patient', name: 'Slow sleepers',   desc: '+4 hours of offline progress', base: 3, step: 3, max: 6 },
];
const TR = {};
TRAITS.forEach(t => { TR[t.id] = t; });

// Pond events (temporary). mult values are applied in derive().
const EVENTS = {
  bloom:   { name: 'Algae bloom', text: 'Algae regrow twice as fast', r0: 2, K0: 1, secs: 45 },
  rain:    { name: 'Spring rain', text: 'The pond holds 30% more', r0: 1, K0: 1.3, secs: 45 },
  drought: { name: 'Hot day',     text: 'The sun bakes the pond: 20% smaller', r0: 1, K0: 0.8, secs: 30 },
};

function maxLevel(st, id) { return UP[id].max + (st.tr.reach | 0); }
function upCost(id, level) { const u = UP[id]; return u.base * Math.pow(u.growth, level); }
function traitCost(id, level) { const t = TR[id]; return t.base + t.step * level; }
function achCount(st) { let n = 0; for (const k in st.ach) if (st.ach[k]) n++; return n; }

function newState() {
  const st = {
    v: 2,
    bio: 6,                 // biomass (currency)
    earned: 0,              // earned this run
    earnedAll: 0,
    tiers: 1,               // how many tiers are unlocked
    N: zeros(),             // populations
    up: {},                 // upgrade levels
    tr: {},                 // trait levels
    ep: 0,                  // spare evolution points
    evolutions: 0,
    time: 0,                // seconds played this run
    timeAll: 0,
    saved: Date.now(),
    clicks: 0,
    fireflies: 0,
    bestInc: 0,
    stableT: 0,             // seconds with every unlocked tier surviving
    ach: {},                // earned trophies
    obj: 0,                 // objectives completed
    buffT: 0, buffMult: 1,  // firefly frenzy
    event: '', eventT: 0,   // pond event in progress
  };
  st.N[0] = 4;
  UPGRADES.forEach(u => { st.up[u.id] = 0; });
  TRAITS.forEach(t => { st.tr[t.id] = 0; });
  return st;
}

function afterEvolve(st) {
  const extra = st.tr.seed | 0;
  st.tiers = 1 + extra;
  const p = derive(st);
  st.N = zeros();
  st.N[0] = p.K0 * 0.05;
  for (let i = 1; i < st.tiers; i++) st.N[i] = st.N[i - 1] * 0.2;
  return st;
}

// Turn state into live parameters.
function derive(st) {
  const L = id => st.up[id] | 0;
  const ev = EVENTS[st.event] && st.eventT > 0 ? EVENTS[st.event] : null;
  const p = {
    K0: K0 * Math.pow(1.6, L('pond')) * Math.pow(1.5, st.tr.water | 0) * (ev ? ev.K0 : 1),
    r0: R0 * Math.pow(1.25, L('sun')) * (ev ? ev.r0 : 1),
    a: zeros(), e: zeros(), m: zeros(), c: zeros(),
    income: Math.pow(1.25, st.tr.hardy | 0) * (1 + 0.02 * achCount(st)) * (st.buffT > 0 ? st.buffMult : 1),
  };
  p.imm = 0.002;   // a trickle of newcomers so nothing is ever mathematically extinct
  for (let i = 1; i < NT; i++) {
    const b = BASE[i];
    p.a[i] = b.a;
    p.e[i] = b.e * Math.pow(1.12, L('eff' + i)) * Math.pow(1.05, st.tr.metab | 0);
    p.m[i] = b.m * Math.pow(0.92, L('vit' + i));
    p.c[i] = b.c * Math.pow(1.2, L('shel' + (i - 1)));
  }
  return p;
}

// Steady state of the food chain, solved from the top tier downward.
// limit: the tier that fails first when every unlocked tier is attempted (0 = algae grazed away)
// margin: how close it is to surviving (>= 1 means fine, below 1 is the shortfall)
function equilibrium(p, tiers) {
  const out = { N: zeros(), top: 0, limit: null, margin: Infinity };
  for (let top = tiers - 1; top >= 0; top--) {
    const k = zeros();
    let pressure = 0, ok = true, bad = -1, margin = Infinity;
    for (let i = top; i >= 1; i--) {
      const need = p.m[i] + pressure;
      const ratio = p.e[i] * p.a[i] / need;
      if (ratio <= 1) { ok = false; bad = i; margin = ratio; break; }
      k[i] = (ratio - 1) / p.c[i];
      pressure = need / p.e[i] * k[i];       // loss rate imposed on the tier below
    }
    if (ok && pressure >= p.r0) { ok = false; bad = 0; margin = p.r0 / pressure; }   // algae grazed to nothing
    if (!ok) { if (out.limit === null) { out.limit = bad; out.margin = margin; } continue; }
    const N = zeros();
    N[0] = p.K0 * (1 - pressure / p.r0);
    for (let i = 1; i <= top; i++) N[i] = N[i - 1] * k[i];
    out.N = N; out.top = top;
    if (top === tiers - 1) out.limit = null;
    return out;
  }
  return out;
}

function incomeOf(p, N) {
  let s = 0;
  for (let i = 0; i < NT; i++) s += TIERS[i].value * N[i];
  return s * p.income;
}

// One simulation step. Mutates st.N. Returns biomass earned.
// Long steps are split so fast regrowth (high sunlight) stays numerically stable.
function step(st, p, dt) {
  const rate = Math.max(p.r0, 0.5);
  const parts = Math.max(1, Math.ceil(rate * dt / 0.25));
  let gain = 0;
  for (let k = 0; k < parts; k++) gain += stepOnce(st, p, dt / parts);
  if (st.buffT > 0) { st.buffT -= dt; if (st.buffT <= 0) { st.buffT = 0; st.buffMult = 1; } }
  if (st.eventT > 0) { st.eventT -= dt; if (st.eventT <= 0) { st.eventT = 0; st.event = ''; } }
  return gain;
}

function stepOnce(st, p, dt) {
  const n = st.tiers, N = st.N;
  const I = zeros(); I.push(0);   // I[i] = food eaten by tier i per second
  for (let i = 1; i < n; i++) {
    const P = N[i - 1], X = N[i];
    const f = P / (P + p.c[i] * X + 1e-12);
    I[i] = p.a[i] * X * f;
  }
  const d = zeros();
  d[0] = p.r0 * N[0] * (1 - N[0] / p.K0) - I[1] + p.imm;
  for (let i = 1; i < n; i++) d[i] = p.e[i] * I[i] - p.m[i] * N[i] - I[i + 1] + p.imm;
  let gain = 0;
  for (let i = 0; i < n; i++) {
    gain += TIERS[i].value * N[i];
    let v = N[i] + d[i] * dt;
    if (v < 0) v = 0;
    N[i] = v;
  }
  gain *= p.income * dt;
  st.bio += gain; st.earned += gain; st.earnedAll += gain;
  st.time += dt; st.timeAll += dt;
  return gain;
}

function evoGain(st) {
  const x = st.earned / 1e10;
  return x < 1 ? 0 : Math.floor(Math.pow(x, 0.5));
}

function offlineCap(st) { return (8 + 4 * (st.tr.patient | 0)) * 3600; }

// Fast-forward. Runs at dt=1s (rates are small enough to stay stable).
function fastForward(st, seconds) {
  let p = derive(st);
  const before = st.bio;
  const steps = Math.min(Math.floor(seconds), 3600 * 24);
  for (let s = 0; s < steps; s++) {
    if (s % 30 === 0 || st.buffT > 0 || st.eventT > 0) p = derive(st);
    step(st, p, 1);
  }
  return st.bio - before;
}

function canUnlock(st) {
  const i = st.tiers;
  if (i >= NT) return false;
  const t = TIERS[i];
  return !(t.needEvo && (st.evolutions | 0) < t.needEvo);
}

function unlockTier(st) {
  const i = st.tiers;
  if (!canUnlock(st)) return false;
  const cost = TIERS[i].unlock;
  if (st.bio < cost) return false;
  st.bio -= cost;
  st.tiers++;
  st.N[i] = Math.max(st.N[i], st.N[i - 1] * 0.03, 2);
  return true;
}

function buyUp(st, id) {
  if (st.up[id] >= maxLevel(st, id)) return false;
  const c = upCost(id, st.up[id]);
  if (st.bio < c) return false;
  st.bio -= c; st.up[id]++;
  return true;
}

// What would income and survival be if one upgrade level were added?
function preview(st, id) {
  const p0 = derive(st);
  const e0 = equilibrium(p0, st.tiers);
  const i0 = incomeOf(p0, e0.N);
  st.up[id]++;
  const p1 = derive(st);
  st.up[id]--;
  const e1 = equilibrium(p1, st.tiers);
  const i1 = incomeOf(p1, e1.N);
  return { before: i0, after: i1, top0: e0.top, top1: e1.top, margin0: e0.margin, margin1: e1.margin, limit0: e0.limit };
}

if (typeof module !== 'undefined') module.exports = { TIERS, NT, BASE, UPGRADES, UP, TRAITS, TR, EVENTS, newState, afterEvolve, derive, equilibrium, incomeOf, step, evoGain, offlineCap, fastForward, unlockTier, canUnlock, buyUp, upCost, traitCost, preview, maxLevel, achCount, R0, K0 };
