// Emberfall Wardens — enemy AI. For one enemy activation it searches every reachable
// tile crossed with every legal action (basic attack, class ability, or waiting) and
// scores the result: expected damage, kill pressure, target priority, the safety of
// the tile it ends on (cover, high ground, hazards), and keeping ranged units out of
// melee. Deterministic tie-breaking keeps replays and tests stable.

import { movementRange, pathTo, terrainAt, manhattan, inRange, adjacentUnits } from './board.js';
import { previewStrike, effectiveMove, hasStatus } from './combat.js';
import { ABILITIES } from './data.js';

const TARGET_WEIGHT = { medic: 1.3, mage: 1.2, archer: 1.15, skirmisher: 1.05, warden: 0.85, lantern: 1.25 };

function targetWeight(G, target) {
  let w = TARGET_WEIGHT[target.cls] || 1;
  if (target.cls === 'lantern' && G.mission.objective !== 'survive') w = 0.4;
  // Finish wounded heroes: a kill removes 2 AP from the player's round.
  const missing = 1 - target.hp / target.maxHp;
  w += missing * 0.55;
  return w;
}

function tileSafety(G, unit, x, y) {
  const t = terrainAt(G.map, x, y);
  let score = 0;
  score += t.cover * 0.06; // charwood / shrine cover vs the archer and mage
  if (t.high) score += 2.2; // high ground: hit, range and damage
  if (t.hazard) score -= 6; // do not end the turn standing in an ember vent
  const heroes = G.units.filter((u) => u.alive && u.side === 'hero');
  const nearest = Math.min(...heroes.map((h) => manhattan(x, y, h.x, h.y)), 99);
  const rangedClass = unit.range[1] > 1;
  if (rangedClass && nearest <= 1) score -= 4.5; // snipers hate being hugged
  if (rangedClass && nearest === 2) score += 1.0;
  // Standing next to Mira invites a Cinderfall; spread out a little.
  const mage = heroes.find((h) => h.cls === 'mage');
  if (mage && manhattan(x, y, mage.x, mage.y) <= 2) score -= 1.2;
  return score;
}

function strikeScore(G, unit, fromX, fromY, target, opts) {
  const ghost = { ...unit, x: fromX, y: fromY };
  const preview = previewStrike(G.map, G.units, ghost, target, opts);
  const expected = (preview.hit / 100) * preview.dmgMid * targetWeight(G, target);
  let score = expected * 2.4;
  if (preview.dmgMid >= target.hp + target.shield) score += 14; // likely kill
  else if (preview.dmgHi >= target.hp + target.shield) score += 6;
  if (preview.counter) score -= (preview.counter.hit / 100) * preview.counter.dmg * 1.1;
  // Spread the pain: each ash-spawn that already hit this target this phase makes the
  // next one look elsewhere, so focus fire punishes overextension without deleting a
  // hero before the player can react.
  score -= ((G.focusCount && G.focusCount[target.id]) || 0) * 3.5;
  return score;
}

// Plan one full activation (optional move + one action). The caller animates it.
// Returns { path, dest, action } where action is one of:
//   { type: 'attack', target } | { type: 'ability', abilityId, target, tile } | { type: 'wait' }
export function planEnemyActivation(G, unit) {
  const heroesAndLantern = G.units.filter((u) => u.alive && (u.side === 'hero' || u.side === 'objective'));
  const canMove = unit.ap >= 2 || (unit.ap >= 1 && !unit.hasMoved);
  const budget = canMove ? effectiveMove(unit) : 0;
  const range = movementRange(G.map, G.units, unit, budget);

  let best = null;
  const consider = (score, node, action) => {
    const moved = node.x !== unit.x || node.y !== unit.y;
    const total = score + tileSafety(G, unit, node.x, node.y) - (moved ? 0.15 : 0);
    if (!best || total > best.score + 0.0001) {
      best = { score: total, node, action };
    }
  };

  for (const node of range.values()) {
    const { x, y } = node;
    // Basic attacks from this tile.
    for (const target of heroesAndLantern) {
      if (inRange(G.map, x, y, target.x, target.y, unit.range)) {
        consider(strikeScore(G, unit, x, y, target, {}), node, { type: 'attack', target });
      }
    }
    // Class abilities.
    for (const abilityId of unit.abilities) {
      if ((unit.cds[abilityId] || 0) > 0) continue;
      const ab = ABILITIES[abilityId];
      if (ab.kind === 'strike' || ab.kind === 'hex') {
        for (const target of heroesAndLantern) {
          if (target.side !== 'hero') continue;
          if (!inRange(G.map, x, y, target.x, target.y, ab.range)) continue;
          let s = strikeScore(G, unit, x, y, target, { power: ab.power, pierce: ab.pierce });
          if (ab.kind === 'hex' && !hasStatus(target, 'slow')) s += 3.2; // slow is worth real AP
          if (abilityId === 'lunge') s += 1.0;
          consider(s, node, { type: 'ability', abilityId, target });
        }
      } else if (ab.kind === 'slam') {
        const adjacent = adjacentUnits(G.units, x, y, 'hero');
        if (adjacent.length >= 2 || (adjacent.length === 1 && adjacent[0].hp <= unit.dmg)) {
          let s = adjacent.length * 9 + 4; // damage + stun on each
          consider(s, node, { type: 'ability', abilityId, tile: { x, y } });
        }
      } else if (ab.kind === 'ward') {
        if (unit.shield === 0 && unit.hp < unit.maxHp * 0.65) {
          consider(5.5, node, { type: 'ability', abilityId, target: unit });
        }
      } else if (ab.kind === 'summon') {
        const hounds = G.units.filter((u) => u.alive && u.cls === 'hound').length;
        if (hounds < 2) consider(8.5, node, { type: 'ability', abilityId, tile: { x, y } });
      }
    }
    // Advancing without a shot: value closing distance to the nearest hero (or the
    // lantern in a hold-the-shrine mission), so the ash always presses the attack.
    const focus = G.mission.objective === 'survive' && unit.cls !== 'wraith'
      ? heroesAndLantern
      : heroesAndLantern.filter((u) => u.side === 'hero');
    const nearest = Math.min(...focus.map((t) => manhattan(x, y, t.x, t.y)), 99);
    consider(6 - nearest * 1.15, node, { type: 'wait' });
  }

  if (!best) return { path: [], dest: { x: unit.x, y: unit.y }, action: { type: 'wait' } };
  return {
    path: pathTo(best.node),
    dest: { x: best.node.x, y: best.node.y },
    action: best.action,
    score: best.score,
  };
}
