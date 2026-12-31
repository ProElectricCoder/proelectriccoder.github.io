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
// Snails are a side branch of the web: they graze algae alongside the fleas, and frogs eat them alongside minnows.
// The player picks how many to keep. a: algae intake per snail, frog: frog digestion bonus from the richer diet,
// shell: how much of the frogs' hunting pressure gets through to a snail.
const SNAIL = { cost: 1e9, value: 20, m: 0.030, c: 12, shell: 0.15, color: '#d9a066',
  modes: [{ name: 'None', a: 0, e: 0, frog: 1 }, { name: 'Some', a: 1.2, e: 0.06, frog: 1.04 }, { name: 'Many', a: 3.6, e: 0.026, frog: 1.08 }] };
// The pike is a second side branch: a big hunter that takes minnows and frogs before herons get the chance.
// Visitors come to see it, so the whole pond earns more. q: extra death rate it causes, bonus: income multiplier.
// Hiding places for minnows and frogs also shelter them from the pike (each level leaves `shelter` of the risk).
const PIKE = { cost: 3e9, needEvo: 2, shelter: 0.8,
  modes: [{ name: 'None', q: 0, bonus: 1 }, { name: 'One', q: 0.008, bonus: 1.4 }, { name: 'Two', q: 0.045, bonus: 2.2 }] };
function pikeMode(st) { return st.pike && st.tiers >= 4 ? PIKE.modes[st.pikeMode | 0] || PIKE.modes[0] : PIKE.modes[0]; }
// The bonus needs something for the pike to hunt.
function pikeBonus(p, N) { return N[2] >= 1 && N[3] >= 1 ? p.pb : 1; }
// The land beside the pond has its own food chain: worms, birds that eat them, snakes that eat birds,
// and eagles that eat snakes. It opens once the pond has evolved twice and pays into the same biomass.
const LAND = [
  { id: 'worm',  name: 'Worms',  color: '#f08a8a', value: 2,     unlock: 5e4,  blurb: 'They turn dead leaves into soil. Everything on land starts here.' },
  { id: 'bird',  name: 'Birds',  color: '#6fc3ff', value: 40,    unlock: 5e6,  blurb: 'They pull worms out of the ground.' },
  { id: 'snake', name: 'Snakes', color: '#a6d65a', value: 700,   unlock: 5e8,  blurb: 'Quiet hunters in the grass. Birds are dinner.' },
  { id: 'eagle', name: 'Eagles', color: '#e8a860', value: 14000, unlock: 3e10, blurb: 'They circle overhead and carry snakes away.' },
];
const NL = LAND.length, LAND_EVO = 2;
const LUPS = [
  { id: 'l_soil',  tier: 0, name: 'Rich soil',    verb: '+60% room for worms', base: 4e4, max: 10 },
  { id: 'l_shel0', tier: 0, name: 'Deep burrows', verb: 'Birds catch worms 20% harder', base: 6e4, max: 8 },
  { id: 'l_feed1', tier: 1, name: 'Nest boxes',   verb: '+12% food turned into birds', base: 3e6, max: 10 },
  { id: 'l_shel1', tier: 1, name: 'Thorn bushes', verb: 'Snakes catch birds 20% harder', base: 4e6, max: 8 },
  { id: 'l_feed2', tier: 2, name: 'Warm rocks',   verb: '+12% food turned into snakes', base: 3e8, max: 10 },
  { id: 'l_shel2', tier: 2, name: 'Tall grass',   verb: 'Eagles catch snakes 20% harder', base: 4e8, max: 8 },
  { id: 'l_feed3', tier: 3, name: 'High perch',   verb: '+12% food turned into eagles', base: 2e10, max: 10 },
];
function landParams(st) {
  const L = id => st.up[id] | 0, a = [0, 0.30, 0.26, 0.22], m = [0, 0.050, 0.040, 0.035];
  const p = { K0: K0 * Math.pow(1.6, L('l_soil')) * Math.pow(1.5, st.tr.water | 0), r0: R0, a: a, m: m, e: [0], c: [0] };
  for (let i = 1; i < NL; i++) {
    p.e[i] = 0.30 * Math.pow(1.12, L('l_feed' + i)) * Math.pow(1.05, st.tr.metab | 0);
    p.c[i] = [0, 1, 6, 8][i] * Math.pow(1.2, L('l_shel' + (i - 1)));
  }
  return p;
}
function landStep(st, p, income, dt) {
  const n = st.land, N = st.L, I = [0, 0, 0, 0, 0];
  for (let i = 1; i < n; i++) I[i] = p.a[i] * N[i] * (N[i - 1] / (N[i - 1] + p.c[i] * N[i] + 1e-12));
  const d = [p.r0 * N[0] * (1 - N[0] / p.K0) - I[1] + 0.002];
  for (let i = 1; i < n; i++) d[i] = p.e[i] * I[i] - p.m[i] * N[i] - I[i + 1] + 0.002;
  let gain = 0;
  for (let i = 0; i < n; i++) { gain += LAND[i].value * N[i]; N[i] = Math.max(0, N[i] + d[i] * dt); }
  return gain * income * dt;
}
// Where the land settles with the first n species on it, solved from the top down.
function landEquilibrium(p, n) {
  const out = { N: [0, 0, 0, 0], top: -1, limit: null };
  for (let top = n - 1; top >= 0; top--) {
    const k = [0, 0, 0, 0];
    let pressure = 0, ok = true, bad = -1;
    for (let i = top; i >= 1; i--) {
      const need = p.m[i] + pressure, ratio = p.e[i] * p.a[i] / need;
      if (ratio <= 1) { ok = false; bad = i; break; }
      k[i] = (ratio - 1) / p.c[i];
      pressure = need / p.e[i] * k[i];
    }
    if (ok && pressure >= p.r0) { ok = false; bad = 0; }
    if (!ok) { if (out.limit === null) out.limit = bad; continue; }
    out.N[0] = p.K0 * (1 - pressure / p.r0);
    for (let i = 1; i <= top; i++) out.N[i] = out.N[i - 1] * k[i];
    out.top = top;
    if (top === n - 1) out.limit = null;
    return out;
  }
  return out;
}
function landIncome(st, income) { let s = 0; for (let i = 0; i < (st.land | 0); i++) s += LAND[i].value * st.L[i]; return s * income; }
function landOpen(st) { return (st.evolutions | 0) >= LAND_EVO; }
function unlockLand(st) {
  const i = st.land;
  if (!landOpen(st) || i >= NL || st.bio < LAND[i].unlock) return false;
  st.bio -= LAND[i].unlock; st.land++;
  st.L[i] = Math.max(st.L[i], i ? st.L[i - 1] * 0.03 : 30, 2);
  return true;
}
function landCost(id, level) { return LUPS.find(u => u.id === id).base * Math.pow(2.2, level); }
function landMax(st, id) { return LUPS.find(u => u.id === id).max + (st.tr.reach | 0); }
function buyLand(st, id) {
  const lv = st.up[id] | 0, c = landCost(id, lv);
  if (lv >= landMax(st, id) || st.bio < c) return false;
  st.bio -= c; st.up[id] = lv + 1;
  return true;
}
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
UPGRADES.push({ id: 'pond', tier: -1, name: 'Pond size', verb: '+60% algae capacity', base: 50, growth: 2.2, max: 14 });
UPGRADES.push({ id: 'sun',  tier: -1, name: 'Sunlight', verb: '+25% algae regrowth', base: 45, growth: 2.2, max: 8 });
const TIER_COST = [1, 1, 100, 2e4, 2e6, 2e7];
for (let i = 0; i < NT; i++) {
  if (i < NT - 1) UPGRADES.push({ id: 'shel' + i, tier: i, kind: 'shel', verb: 'Predators catch ' + TIERS[i].short + ' 20% harder' + (i === 2 || i === 3 ? ', and pike do too' : ''), base: 40 * TIER_COST[i] + 20, growth: 2.2, max: 8 });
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
    snails: 0, snailMode: 0, S: 0,
    land: 0, L: [0, 0, 0, 0],   // the food chain beside the pond
    pike: 0, pikeMode: 0,
    ch: {},                 // finished challenges (kept across evolutions)
    seen: {},               // journal entries discovered
    fullT: 0,               // seconds with the whole web, snails and pike included, staying fed
    buffT: 0, buffMult: 1,  // firefly frenzy
    event: '', eventT: 0,   // pond event in progress
    cool: 0,                // stirs made during a hot day
    dayLast: 0, streak: 0,  // daily gift: the day it was last taken, and days in a row
    dgDay: 0, dgBase: 0, dgNeed: 0, dgDone: 0, adAt: 0, // today's goal
  };
  st.N[0] = 4;
  UPGRADES.forEach(u => { st.up[u.id] = 0; });
  TRAITS.forEach(t => { st.tr[t.id] = 0; });
  LUPS.forEach(u => { st.up[u.id] = 0; });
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
    income: (1 + 0.25 * (st.tr.hardy | 0)) * (1 + 0.02 * achCount(st)) * (st.buffT > 0 ? st.buffMult : 1),
  };
  p.imm = 0.002;   // a trickle of newcomers so nothing is ever mathematically extinct
  for (let i = 1; i < NT; i++) {
    const b = BASE[i];
    p.a[i] = b.a;
    p.e[i] = b.e * Math.pow(1.12, L('eff' + i)) * Math.pow(1.05, st.tr.metab | 0);
    p.m[i] = b.m * Math.pow(0.92, L('vit' + i));
    p.c[i] = b.c * Math.pow(1.2, L('shel' + (i - 1)));
  }
  const sm = st.snails && st.tiers >= 4 ? SNAIL.modes[st.snailMode | 0] || SNAIL.modes[0] : SNAIL.modes[0];
  p.sA = sm.a; p.sE = sm.e;
  p.e[3] *= sm.frog;
  const pm = pikeMode(st);
  p.q = zeros(); p.q[2] = pm.q * Math.pow(PIKE.shelter, L('shel2')); p.q[3] = pm.q * Math.pow(PIKE.shelter, L('shel3')); p.pb = pm.bonus;
  if (st.land) p.l = landParams(st);
  return p;
}

// Steady state of the food chain, solved from the top tier downward.
// limit: the tier that fails first when every unlocked tier is attempted (0 = algae grazed away)
// margin: how close it is to surviving (>= 1 means fine, below 1 is the shortfall)
function equilibrium(p, tiers) {
  const out = { N: zeros(), S: 0, top: 0, limit: null, margin: Infinity };
  for (let top = tiers - 1; top >= 0; top--) {
    const k = zeros();
    let pressure = 0, frogPressure = 0, ok = true, bad = -1, margin = Infinity;
    for (let i = top; i >= 1; i--) {
      const need = p.m[i] + pressure + p.q[i];
      const ratio = p.e[i] * p.a[i] / need;
      if (ratio <= 1) { ok = false; bad = i; margin = ratio; break; }
      k[i] = (ratio - 1) / p.c[i];
      pressure = need / p.e[i] * k[i];       // loss rate imposed on the tier below
      if (i === 3) frogPressure = pressure;
    }
    let kS = 0, snailGraze = 0;
    if (ok && p.sA > 0) {
      const ratio = p.sE * p.sA / (SNAIL.m + frogPressure * SNAIL.shell);
      if (ratio > 1) { kS = (ratio - 1) / SNAIL.c; snailGraze = p.sA * kS / (1 + SNAIL.c * kS); }
    }
    const graze = pressure + snailGraze;
    if (ok && graze >= p.r0) { ok = false; bad = 0; margin = p.r0 / graze; }   // algae grazed to nothing
    if (!ok) { if (out.limit === null) { out.limit = bad; out.margin = margin; } continue; }
    const N = zeros();
    N[0] = p.K0 * (1 - graze / p.r0);
    out.S = kS * N[0];
    for (let i = 1; i <= top; i++) N[i] = (N[i - 1] + (i === 3 ? out.S : 0)) * k[i];
    out.N = N; out.top = top;
    if (top === tiers - 1) out.limit = null;
    return out;
  }
  return out;
}

function incomeOf(p, N, S) {
  let s = SNAIL.value * (S || 0);
  for (let i = 0; i < NT; i++) s += TIERS[i].value * N[i];
  return s * p.income * pikeBonus(p, N);
}

// One simulation step. Mutates st.N. Returns biomass earned.
// Long steps are split so fast regrowth (high sunlight) stays numerically stable.
function step(st, p, dt) {
  const rate = Math.max(p.r0, 0.5);
  const parts = Math.max(1, Math.ceil(rate * dt / 0.25));
  let gain = 0;
  for (let k = 0; k < parts; k++) gain += stepOnce(st, p, dt / parts);
  if (st.land) {
    const g = landStep(st, p.l || landParams(st), p.income, dt);
    st.bio += g; st.earned += g; st.earnedAll += g; gain += g;
  }
  if (st.buffT > 0) { st.buffT -= dt; if (st.buffT <= 0) { st.buffT = 0; st.buffMult = 1; } }
  if (st.eventT > 0) { st.eventT -= dt; if (st.eventT <= 0) { st.eventT = 0; st.event = ''; } }
  return gain;
}

function stepOnce(st, p, dt) {
  const n = st.tiers, N = st.N;
  const I = zeros(); I.push(0);   // I[i] = food eaten by tier i per second
  const S = st.S || 0;
  for (let i = 1; i < n; i++) {
    const P = N[i - 1] + (i === 3 ? S : 0), X = N[i];
    const f = P / (P + p.c[i] * X + 1e-12);
    I[i] = p.a[i] * X * f;
  }
  const d = zeros();
  d[0] = p.r0 * N[0] * (1 - N[0] / p.K0) - I[1] + p.imm;
  for (let i = 1; i < n; i++) d[i] = p.e[i] * I[i] - p.m[i] * N[i] - I[i + 1] + p.imm - p.q[i] * N[i];
  // the side branch: frog meals are shared between minnows and snails
  let snailIncome = 0;
  if (p.sA > 0) {
    const share = n > 3 ? S / (N[2] + S + 1e-12) : 0;
    const eaten = p.sA * S * N[0] / (N[0] + SNAIL.c * S + 1e-12);
    d[0] -= eaten;
    if (n > 3) d[2] += I[3] * share;
    snailIncome = SNAIL.value * S;
    st.S = Math.max(0, S + (p.sE * eaten - SNAIL.m * S - I[3] * share * SNAIL.shell + p.imm) * dt);
  } else st.S = 0;
  let gain = snailIncome;
  for (let i = 0; i < n; i++) {
    gain += TIERS[i].value * N[i];
    let v = N[i] + d[i] * dt;
    if (v < 0) v = 0;
    N[i] = v;
  }
  gain *= p.income * pikeBonus(p, N) * dt;
  st.bio += gain; st.earned += gain; st.earnedAll += gain;
  st.time += dt; st.timeAll += dt;
  return gain;
}

function evoGain(st) {
  const x = st.earned / 1e10;
  return x < 1 ? 0 : Math.floor(2 * Math.pow(x, 0.2));
}
// Biomass needed in one run for the next evolution point.
function nextPointAt(gain) { return Math.max(1, Math.pow((gain + 1) / 2, 5)) * 1e10; }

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

function buySnails(st) {
  if (st.snails || st.tiers < 4 || st.bio < SNAIL.cost) return false;
  st.bio -= SNAIL.cost; st.snails = 1; setSnails(st, 1);
  return true;
}
function setSnails(st, mode) {
  if (!st.snails) return;
  st.snailMode = mode;
  st.S = mode === 0 ? 0 : Math.max(st.S, st.N[2] * 0.05, 5);
}

// How one snail setting would turn out in the long run.
function snailOutlook(st, mode) {
  const keep = st.snails, keepMode = st.snailMode;
  st.snails = 1; st.snailMode = mode;
  const p = derive(st), e = equilibrium(p, st.tiers);
  st.snails = keep; st.snailMode = keepMode;
  return { income: incomeOf(p, e.N, e.S), top: e.top, S: e.S };
}

function buyUp(st, id) {
  if (st.up[id] >= maxLevel(st, id)) return false;
  const c = upCost(id, st.up[id]);
  if (st.bio < c) return false;
  st.bio -= c; st.up[id]++;
  return true;
}

function canPike(st) { return st.tiers >= 4 && (st.evolutions | 0) >= PIKE.needEvo; }
function buyPike(st) {
  if (st.pike || !canPike(st) || st.bio < PIKE.cost) return false;
  st.bio -= PIKE.cost; st.pike = 1; st.pikeMode = 1;
  return true;
}
function setPike(st, mode) { if (st.pike) st.pikeMode = mode; }
// How one pike setting would turn out half an hour from now. Simulated on a copy, because the
// steady-state solver misses the case where a weakened tier gets hunted out.
function pikeOutlook(st, mode) {
  const s = JSON.parse(JSON.stringify(st));
  s.pike = 1; s.pikeMode = mode; s.buffT = 0; s.eventT = 0; s.event = '';
  const p = derive(s);
  for (let k = 0; k < 1800; k++) step(s, p, 1);
  let top = s.tiers - 1;
  while (top > 0 && s.N[top] < 1) top--;
  return { income: incomeOf(p, s.N, s.S), top: top };
}

// What would income and survival be if one upgrade level were added?
function preview(st, id) {
  const p0 = derive(st);
  const e0 = equilibrium(p0, st.tiers);
  const i0 = incomeOf(p0, e0.N, e0.S);
  st.up[id]++;
  const p1 = derive(st);
  st.up[id]--;
  const e1 = equilibrium(p1, st.tiers);
  const i1 = incomeOf(p1, e1.N, e1.S);
  return { before: i0, after: i1, top0: e0.top, top1: e1.top, margin0: e0.margin, margin1: e1.margin, limit0: e0.limit };
}

if (typeof module !== 'undefined') module.exports = { LAND, NL, LAND_EVO, LUPS, landParams, landEquilibrium, landIncome, landOpen, unlockLand, buyLand, landCost, PIKE, buyPike, setPike, pikeOutlook, canPike, SNAIL, buySnails, setSnails, snailOutlook, TIERS, NT, BASE, UPGRADES, UP, TRAITS, TR, EVENTS, newState, afterEvolve, derive, equilibrium, incomeOf, step, evoGain, nextPointAt, offlineCap, fastForward, unlockTier, canUnlock, buyUp, upCost, traitCost, preview, maxLevel, achCount, R0, K0 };
