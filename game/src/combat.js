// Emberfall Wardens — combat mathematics: hit/damage previews with human-readable
// reasons, damage application through wards and armor, status bookkeeping.
// The preview is the contract: what the panel promises is what resolveStrike rolls.

import { terrainAt, isFlanked, manhattan } from './board.js';
import { STATUS } from './data.js';

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Deterministic-friendly RNG (mulberry32). The campaign seeds it once; screenshots and
// play-tests can reseed through the debug hook for reproducible staging.
export function makeRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hasStatus(unit, id) {
  return (unit.status[id] || 0) > 0;
}

export function applyStatus(unit, id, rounds) {
  unit.status[id] = Math.max(unit.status[id] || 0, rounds);
}

export function statusList(unit) {
  const out = [];
  for (const id of Object.keys(STATUS)) {
    if (id === 'shield') {
      if (unit.shield > 0) out.push({ id, label: 'WRD ' + unit.shield, ...STATUS[id] });
    } else if (hasStatus(unit, id)) {
      out.push({ id, label: STATUS[id].icon + ' ' + unit.status[id], ...STATUS[id] });
    }
  }
  return out;
}

export function effectiveArmor(unit) {
  return unit.armor + (hasStatus(unit, 'guard') ? 3 : 0);
}

export function effectiveMove(unit) {
  return hasStatus(unit, 'slow') ? Math.max(2, Math.floor(unit.move / 2)) : unit.move;
}

// Full preview of one strike. opts: { power, pierce, abilityName, noCounter }
// Returns hit %, damage band, crit %, the list of modifiers (for the UI to explain
// itself), and the counterattack the defender would make if it survives.
export function previewStrike(map, units, attacker, defender, opts = {}) {
  const power = opts.power ?? 1;
  const reasons = [];
  let hit = attacker.hit;
  reasons.push(['Base accuracy', attacker.hit]);

  const atkTerrain = terrainAt(map, attacker.x, attacker.y);
  const defTerrain = terrainAt(map, defender.x, defender.y);
  const dist = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  const ranged = dist > 1;

  if (atkTerrain.high && !defTerrain.high) {
    hit += 15;
    reasons.push(['High ground', 15]);
  }
  if (defTerrain.high && !atkTerrain.high && ranged) {
    hit -= 10;
    reasons.push(['Target on a rise', -10]);
  }
  if (ranged && defTerrain.cover > 0 && !opts.pierce) {
    hit -= defTerrain.cover;
    reasons.push([defTerrain.name + ' cover', -defTerrain.cover]);
  }
  if (ranged && defTerrain.cover > 0 && opts.pierce) {
    reasons.push(['Piercing: cover ignored', 0]);
  }
  const flanked = dist === 1 && isFlanked(units, attacker, defender);
  if (flanked) {
    hit += 10;
    reasons.push(['Flanking ally', 10]);
  }
  if (hasStatus(defender, 'mark')) {
    hit += 15;
    reasons.push(['Flare-Marked', 15]);
  }
  if (hasStatus(attacker, 'slow')) {
    hit -= 10;
    reasons.push(['Hex-Slowed', -10]);
  }

  let raw = attacker.dmg * power;
  if (atkTerrain.high && !defTerrain.high) raw += 2;
  if (flanked) raw += 2;
  if (hasStatus(defender, 'mark')) raw += 2;
  const armor = opts.pierce ? 0 : effectiveArmor(defender);
  const mid = Math.max(1, Math.round(raw) - armor);
  const dmgLo = Math.max(1, mid - 1);
  const dmgHi = mid + 1;
  const crit = attacker.crit + (attacker.nextCrit ? 100 : 0);

  let counter = null;
  if (!opts.noCounter && defender.alive && defender.dmg > 0) {
    const [lo, hi] = defender.range;
    const counterRange = hi > 1 && defTerrain.high ? hi + 1 : hi;
    if (dist >= lo && dist <= counterRange) {
      counter = {
        hit: clamp(defender.hit - 10, 5, 95),
        dmg: Math.max(1, Math.round(defender.dmg * 0.7) - effectiveArmor(attacker)),
        weapon: defender.weapon,
      };
    }
  }

  return {
    hit: clamp(Math.round(hit), 5, 98),
    dmgLo, dmgHi, dmgMid: mid,
    crit: clamp(crit, 0, 100),
    reasons, flanked, ranged, counter,
    lethal: dmgLo >= defender.hp + defender.shield,
    likelyLethal: dmgHi >= defender.hp + defender.shield,
  };
}

// Apply damage through ward shield first. Returns { dealt, absorbed, killed }.
export function dealDamage(unit, amount) {
  let remaining = amount;
  let absorbed = 0;
  if (unit.shield > 0) {
    absorbed = Math.min(unit.shield, remaining);
    unit.shield -= absorbed;
    remaining -= absorbed;
  }
  unit.hp -= remaining;
  const killed = unit.hp <= 0 && unit.alive;
  if (unit.hp <= 0) {
    unit.hp = 0;
    unit.alive = false;
  }
  return { dealt: remaining, absorbed, killed };
}

export function healUnit(unit, amount) {
  const before = unit.hp;
  unit.hp = Math.min(unit.maxHp, unit.hp + amount);
  return unit.hp - before;
}

// Roll one strike against its preview. Returns an outcome the caller animates/logs:
// { hit, crit, damage, absorbed, killed, missReason }
export function rollStrike(rng, preview) {
  const roll = Math.floor(rng() * 100) + 1;
  if (roll > preview.hit) {
    const worst = preview.reasons.filter((r) => r[1] < 0).sort((a, b) => a[1] - b[1])[0];
    return {
      hit: false, crit: false, damage: 0, absorbed: 0, killed: false, roll,
      missReason: worst ? worst[0].toLowerCase() : 'a desperate dodge',
    };
  }
  const crit = rng() * 100 < preview.crit;
  let damage = preview.dmgLo + Math.floor(rng() * (preview.dmgHi - preview.dmgLo + 1));
  if (crit) damage = Math.round(damage * 1.5);
  return { hit: true, crit, damage, roll, missReason: null };
}
