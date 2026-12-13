// Emberfall Wardens — board geometry: terrain lookup, movement ranges (Dijkstra over
// terrain costs), path reconstruction, line of sight and weapon-range queries.
// Pure functions over a mission map + unit list; no rendering, no state mutation.

import { BOARD_W, BOARD_H, TERRAIN } from './data.js';

export const key = (x, y) => x + ',' + y;
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < BOARD_W && y < BOARD_H;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

export function terrainAt(map, x, y) {
  if (!inBoard(x, y)) return TERRAIN['#'];
  return TERRAIN[map[y][x]] || TERRAIN['.'];
}

export function unitAt(units, x, y) {
  return units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

// Tiles a unit may stand on: passable terrain and not occupied by another living unit.
export function isStandable(map, units, x, y, self) {
  if (!inBoard(x, y)) return false;
  if (!Number.isFinite(terrainAt(map, x, y).moveCost)) return false;
  const occ = unitAt(units, x, y);
  return !occ || occ === self;
}

// Dijkstra from the unit's tile. Enemies block passage entirely; allies may be passed
// through but not stopped on. Returns a Map key -> {x, y, cost, prev} for every tile
// reachable within `budget` movement points (the start tile included at cost 0).
export function movementRange(map, units, unit, budget) {
  const dist = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, prev: null };
  dist.set(key(unit.x, unit.y), start);
  const frontier = [start];
  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost);
    const cur = frontier.shift();
    if (cur.cost > dist.get(key(cur.x, cur.y)).cost) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBoard(nx, ny)) continue;
      const t = terrainAt(map, nx, ny);
      if (!Number.isFinite(t.moveCost)) continue;
      const occ = unitAt(units, nx, ny);
      if (occ && occ !== unit && occ.side !== unit.side) continue; // enemies body-block
      const cost = cur.cost + t.moveCost;
      if (cost > budget) continue;
      const k = key(nx, ny);
      const known = dist.get(k);
      if (!known || cost < known.cost) {
        const node = { x: nx, y: ny, cost, prev: cur };
        dist.set(k, node);
        frontier.push(node);
      }
    }
  }
  // Allies can be passed through but the unit cannot end its move sharing a tile.
  for (const [k, node] of dist) {
    const occ = unitAt(units, node.x, node.y);
    if (occ && occ !== unit) dist.delete(k);
  }
  return dist;
}

// Reconstruct the tile-by-tile path to a movementRange node (start tile excluded).
export function pathTo(node) {
  const path = [];
  let cur = node;
  while (cur && cur.prev) {
    path.unshift({ x: cur.x, y: cur.y });
    cur = cur.prev;
  }
  return path;
}

// Bresenham line between tile centres; intermediate ruin tiles break sight.
// Adjacent tiles always see each other.
export function hasLineOfSight(map, ax, ay, bx, by) {
  let x = ax;
  let y = ay;
  const dx = Math.abs(bx - ax);
  const dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 64; guard++) {
    if (x === bx && y === by) return true;
    if (!(x === ax && y === ay) && terrainAt(map, x, y).blocksLos) return false;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
  return true;
}

// Effective [min, max] range for a weapon/ability from a tile: standing on a Lantern
// Rise extends any ranged (max > 1) reach by one.
export function effectiveRange(map, x, y, range) {
  const bonus = range[1] > 1 && terrainAt(map, x, y).high ? 1 : 0;
  return [range[0], range[1] + bonus];
}

export function inRange(map, fromX, fromY, toX, toY, range) {
  const [lo, hi] = effectiveRange(map, fromX, fromY, range);
  const d = manhattan(fromX, fromY, toX, toY);
  if (d < lo || d > hi) return false;
  if (d > 1 && !hasLineOfSight(map, fromX, fromY, toX, toY)) return false;
  return true;
}

// Every tile inside a Manhattan radius (for blast / slam previews).
export function tilesInRadius(cx, cy, radius) {
  const out = [];
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (inBoard(x, y) && manhattan(cx, cy, x, y) <= radius) out.push({ x, y });
    }
  }
  return out;
}

// Square area (Chebyshev) — Cinderfall's 3x3.
export function tilesInSquare(cx, cy, radius) {
  const out = [];
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (inBoard(x, y)) out.push({ x, y });
    }
  }
  return out;
}

// Is `target` flanked by `attacker`'s side? True when another living ally of the
// attacker stands adjacent to the target on a different side than the attacker.
export function isFlanked(units, attacker, target) {
  return units.some((u) =>
    u.alive && u !== attacker && u.side === attacker.side && u.side !== 'objective'
    && manhattan(u.x, u.y, target.x, target.y) === 1
    && !(u.x === attacker.x && u.y === attacker.y));
}

export function adjacentUnits(units, x, y, side) {
  return units.filter((u) => u.alive && u.side === side && manhattan(u.x, u.y, x, y) === 1);
}

// Nearest free tile to (x, y) — used when the Tyrant summons a hound.
export function nearestFreeTile(map, units, x, y) {
  for (let r = 1; r <= 3; r++) {
    for (const t of tilesInRadius(x, y, r)) {
      if (manhattan(x, y, t.x, t.y) === r && isStandable(map, units, t.x, t.y, null)) return t;
    }
  }
  return null;
}
