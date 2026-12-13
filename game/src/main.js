// Emberfall Wardens — game state, input, turn flow and campaign progression.
// Rules live in board.js / combat.js / ai.js; drawing lives in render.js / screens.js.
// This file wires them together: select -> move -> attack/ability -> enemy phase ->
// victory, boon, next mission. Fully offline; all art and sound are generated in code.

import { MISSIONS, HEROES, CLASSES, ABILITIES, BOONS, enemyName } from './data.js';
import {
  movementRange, pathTo, terrainAt, unitAt, inRange, manhattan,
  tilesInSquare, tilesInRadius, adjacentUnits, nearestFreeTile, isStandable, key,
} from './board.js';
import {
  makeRng, previewStrike, rollStrike, dealDamage, healUnit,
  applyStatus, hasStatus, effectiveMove,
} from './combat.js';
import { planEnemyActivation } from './ai.js';
import { ensureAudio, toggleMute, sfx } from './audio.js';
import {
  STAGE_W, STAGE_H, tileCenter, tileAtPixel, drawBackdrop, drawBoard, drawBanner,
} from './render.js';
import {
  drawTopBar, drawSidePanel, drawBottomBar, drawTitleScreen,
  drawBriefing, drawHelp, drawBoonChoice, drawEndScreen,
} from './screens.js';

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
canvas.width = STAGE_W;
canvas.height = STAGE_H;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let unitSeq = 0;

function freshCampaignHeroes() {
  return HEROES.map((h) => {
    const cls = CLASSES[h.cls];
    return {
      cls: h.cls, name: h.name, color: h.color, title: h.title,
      maxHp: cls.hp, hp: cls.hp, move: cls.move, dmg: cls.dmg, hit: cls.hit,
      armor: cls.armor, crit: cls.crit, range: [...cls.range], weapon: cls.weapon,
      abilities: [...cls.abilities], wardStart: 0, cdReduction: 0,
    };
  });
}

const G = {
  screen: 'title', // title | briefing | battle | boon | victory | defeat
  helpOpen: false,
  briefingIndex: 0,
  missionIndex: 0,
  mission: MISSIONS[0],
  map: MISSIONS[0].map,
  units: [],
  round: 1,
  phase: 'player', // player | enemy | over
  selected: null,
  hoverUnit: null,
  hoverTile: null,
  hoverPath: null,
  hoverCost: null,
  hoverButton: null,
  cursor: { x: 1, y: 4 },
  mode: 'idle', // idle | attack | ability
  pendingAbility: null,
  moveTiles: null,
  targetTiles: null,
  areaTiles: null,
  preview: null,
  mouse: { x: -99, y: -99 },
  buttons: [],
  log: [],
  stats: { shots: 0, hits: 0, kills: 0, damageDealt: 0, damageTaken: 0, healing: 0 },
  particles: [],
  floaters: [],
  projectiles: [],
  rings: [],
  banner: null,
  shakeUntil: 0,
  busy: false,
  muted: false,
  rng: makeRng(20261213),
  boonChoices: [],
  endSummary: { line: '', mvp: null },
  campaign: {
    heroes: freshCampaignHeroes(),
    cleared: [],
    nextMission: 0,
    boons: [],
    unlockedAll: false,
  },
};

function logLine(text) {
  G.log.push(text);
  if (G.log.length > 80) G.log.splice(0, G.log.length - 80);
}

function showBanner(text, sub, color) {
  const now = performance.now();
  G.banner = { text, sub, color, start: now, until: now + 1500 };
}

function burst(tileX, tileY, color, count = 16, speed = 1) {
  const c = tileCenter(tileX, tileY);
  const now = performance.now();
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const v = (0.4 + Math.random()) * speed;
    G.particles.push({
      x: c.x, y: c.y - 8, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 0.6,
      grav: 0.55, r: 2 + Math.random() * 3, color, start: now, life: 550 + Math.random() * 450,
    });
  }
}

function floater(unit, text, color, size = 19) {
  const c = tileCenter(unit.rx, unit.ry);
  G.floaters.push({ x: c.x, y: c.y - 44, text, color, size, start: performance.now(), life: 1250 });
}

function ringFx(tileX, tileY, color, r1 = 52) {
  const c = tileCenter(tileX, tileY);
  G.rings.push({ x: c.x, y: c.y, r0: 8, r1, color, start: performance.now(), life: 520 });
}

async function projectileFx(from, to, color, arc = 46) {
  const a = tileCenter(from.rx, from.ry);
  const b = tileCenter(to.rx, to.ry);
  const dur = 260 + manhattan(from.x, from.y, to.x, to.y) * 55;
  G.projectiles.push({ x0: a.x, y0: a.y - 14, x1: b.x, y1: b.y - 14, arc, color, start: performance.now(), dur });
  await sleep(dur);
}

// ---------------------------------------------------------------- mission setup

function makeUnit(spec, side, x, y) {
  const cls = CLASSES[spec.cls];
  return {
    id: ++unitSeq,
    cls: spec.cls, name: spec.name, title: spec.title || null, color: spec.color || null,
    silhouette: cls.silhouette, side, x, y, rx: x, ry: y,
    hp: spec.hp ?? cls.hp, maxHp: spec.maxHp ?? cls.hp,
    move: spec.move ?? cls.move, dmg: spec.dmg ?? cls.dmg, hit: spec.hit ?? cls.hit,
    armor: spec.armor ?? cls.armor, crit: spec.crit ?? cls.crit,
    range: spec.range ? [...spec.range] : [...cls.range],
    weapon: spec.weapon || cls.weapon,
    abilities: spec.abilities ? [...spec.abilities] : [...cls.abilities],
    ap: 2, shield: spec.wardStart || 0, status: {}, cds: {},
    alive: true, kills: 0, damageDealt: 0, nextCrit: false, hasMoved: false,
    cdReduction: spec.cdReduction || 0, flashUntil: 0,
  };
}

function startMission(index, opts = {}) {
  const mission = MISSIONS[index];
  G.missionIndex = index;
  G.mission = mission;
  G.map = mission.map;
  G.round = 1;
  G.phase = 'player';
  G.screen = 'battle';
  G.mode = 'idle';
  G.pendingAbility = null;
  G.preview = null;
  G.hoverUnit = null;
  G.busy = false;
  G.particles = [];
  G.floaters = [];
  G.projectiles = [];
  G.rings = [];
  G.stats = { shots: 0, hits: 0, kills: 0, damageDealt: 0, damageTaken: 0, healing: 0 };
  G.log = [];
  G.rng = makeRng(20261213 + index * 7919 + G.campaign.boons.length * 104729);

  const units = [];
  G.campaign.heroes.forEach((hero, i) => {
    const [x, y] = mission.heroes[i];
    const carried = opts.carryHp ? Math.max(Math.ceil(hero.maxHp / 2), hero.hp) : hero.maxHp;
    const unit = makeUnit({ ...hero, hp: Math.min(hero.maxHp, carried) }, 'hero', x, y);
    units.push(unit);
  });
  const nameCounts = {};
  mission.enemies.forEach((e) => {
    const n = nameCounts[e.cls] || 0;
    nameCounts[e.cls] = n + 1;
    units.push(makeUnit({ cls: e.cls, name: enemyName(e.cls, n) }, 'enemy', e.at[0], e.at[1]));
  });
  if (mission.lanternAt) {
    units.push(makeUnit({ cls: 'lantern', name: 'Great Lantern' }, 'objective', mission.lanternAt[0], mission.lanternAt[1]));
  }
  G.units = units;
  G.selected = units.find((u) => u.side === 'hero');
  G.cursor = { x: G.selected.x, y: G.selected.y };
  logLine(mission.name + ' — ' + mission.objectiveText);
  logLine('Your move. Blue tiles are movement; hover an enemy to preview a shot.');
  showBanner('ROUND 1', mission.objectiveText, '#ffe9a8');
  refreshSelection();
}

// ---------------------------------------------------------------- selection & previews

function heroesAlive() { return G.units.filter((u) => u.alive && u.side === 'hero'); }
function enemiesAlive() { return G.units.filter((u) => u.alive && u.side === 'enemy'); }

function abilityTargets(user, abilityId) {
  const ab = ABILITIES[abilityId];
  const tiles = [];
  if (ab.kind === 'strike' || ab.kind === 'hex' || ab.kind === 'mark') {
    for (const u of enemiesAlive()) {
      if (inRange(G.map, user.x, user.y, u.x, u.y, ab.range)) tiles.push({ x: u.x, y: u.y, unit: u });
    }
  } else if (ab.kind === 'heal' || ab.kind === 'cleanse' || ab.kind === 'ward') {
    for (const u of heroesAlive()) {
      if (inRange(G.map, user.x, user.y, u.x, u.y, ab.range)) tiles.push({ x: u.x, y: u.y, unit: u });
    }
  } else if (ab.kind === 'blast') {
    for (let y = 0; y < G.map.length; y++) {
      for (let x = 0; x < G.map[0].length; x++) {
        if (inRange(G.map, user.x, user.y, x, y, ab.range) && terrainAt(G.map, x, y).moveCost !== Infinity) {
          tiles.push({ x, y });
        }
      }
    }
  } else if (ab.kind === 'blink') {
    for (let y = 0; y < G.map.length; y++) {
      for (let x = 0; x < G.map[0].length; x++) {
        const d = manhattan(user.x, user.y, x, y);
        if (d >= ab.range[0] && d <= ab.range[1] && isStandable(G.map, G.units, x, y, user)) tiles.push({ x, y });
      }
    }
  } else if (ab.kind === 'sweep' || ab.kind === 'slam') {
    for (const u of adjacentUnits(G.units, user.x, user.y, user.side === 'hero' ? 'enemy' : 'hero')) {
      tiles.push({ x: u.x, y: u.y, unit: u });
    }
  }
  return tiles;
}

function refreshSelection() {
  G.moveTiles = null;
  G.targetTiles = null;
  G.areaTiles = null;
  G.hoverPath = null;
  G.hoverCost = null;
  const sel = G.selected;
  if (!sel || !sel.alive || G.phase !== 'player') return;
  if (G.mode === 'idle' && sel.ap > 0) {
    G.moveTiles = movementRange(G.map, G.units, sel, effectiveMove(sel));
    G.targetTiles = enemiesAlive()
      .filter((u) => inRange(G.map, sel.x, sel.y, u.x, u.y, sel.range))
      .map((u) => ({ x: u.x, y: u.y, unit: u }));
  } else if (G.mode === 'attack' && sel.ap > 0) {
    G.targetTiles = enemiesAlive()
      .filter((u) => inRange(G.map, sel.x, sel.y, u.x, u.y, sel.range))
      .map((u) => ({ x: u.x, y: u.y, unit: u }));
  } else if (G.mode === 'ability' && G.pendingAbility && sel.ap > 0) {
    const ab = ABILITIES[G.pendingAbility];
    const targets = abilityTargets(sel, G.pendingAbility);
    if (ab.kind === 'blast' || ab.kind === 'blink') {
      G.areaTiles = targets;
    } else {
      G.targetTiles = targets;
    }
    if (ab.kind === 'sweep') G.areaTiles = tilesInRadius(sel.x, sel.y, 1).filter((t) => !(t.x === sel.x && t.y === sel.y));
  }
  updateHoverPreview();
}

function selectUnit(unit, silent = false) {
  if (!unit || unit.side !== 'hero' || !unit.alive) return;
  G.selected = unit;
  G.mode = 'idle';
  G.pendingAbility = null;
  G.cursor = { x: unit.x, y: unit.y };
  if (!silent) sfx.select();
  refreshSelection();
}

function selectNextHero() {
  const ready = heroesAlive().filter((u) => u.ap > 0);
  if (!ready.length) {
    G.selected = heroesAlive()[0] || G.selected;
    refreshSelection();
    return;
  }
  const idx = ready.indexOf(G.selected);
  selectUnit(ready[(idx + 1) % ready.length], true);
}

function updateHoverPreview() {
  G.preview = null;
  G.hoverPath = null;
  G.hoverCost = null;
  if (G.screen !== 'battle' || !G.hoverTile) return;
  const sel = G.selected;
  const hovered = unitAt(G.units, G.hoverTile.x, G.hoverTile.y);
  G.hoverUnit = hovered && hovered !== sel ? hovered : (G.hoverUnit && G.hoverUnit.alive ? G.hoverUnit : null);
  if (!sel || !sel.alive || G.phase !== 'player' || sel.ap <= 0 || G.busy) return;

  if (G.mode === 'ability' && G.pendingAbility) {
    const ab = ABILITIES[G.pendingAbility];
    if (ab.kind === 'blast') {
      const valid = (G.areaTiles || []).some((t) => t.x === G.hoverTile.x && t.y === G.hoverTile.y);
      if (valid) {
        G.areaTiles = tilesInSquare(G.hoverTile.x, G.hoverTile.y, ab.radius);
        G.blastCenter = { ...G.hoverTile };
      }
      return;
    }
    if ((ab.kind === 'strike' || ab.kind === 'hex') && hovered && hovered.side === 'enemy'
      && inRange(G.map, sel.x, sel.y, hovered.x, hovered.y, ab.range)) {
      G.preview = {
        attacker: sel, defender: hovered, abilityName: ab.name,
        data: previewStrike(G.map, G.units, sel, hovered, { power: ab.power, pierce: ab.pierce }),
      };
    }
    return;
  }

  // Idle / attack mode: path preview on blue tiles, shot preview on enemies in range.
  if (G.mode === 'idle' && G.moveTiles) {
    const node = G.moveTiles.get(key(G.hoverTile.x, G.hoverTile.y));
    if (node && (node.x !== sel.x || node.y !== sel.y)) {
      G.hoverPath = pathTo(node);
      G.hoverCost = node.cost;
    }
  }
  if (hovered && hovered.side === 'enemy' && inRange(G.map, sel.x, sel.y, hovered.x, hovered.y, sel.range)) {
    G.preview = {
      attacker: sel, defender: hovered, abilityName: sel.weapon,
      data: previewStrike(G.map, G.units, sel, hovered, {}),
    };
  }
}

// ---------------------------------------------------------------- actions

async function animateMove(unit, path) {
  sfx.move();
  for (const step of path) {
    const fromX = unit.rx;
    const fromY = unit.ry;
    const steps = 7;
    for (let i = 1; i <= steps; i++) {
      unit.rx = fromX + (step.x - fromX) * (i / steps);
      unit.ry = fromY + (step.y - fromY) * (i / steps);
      await sleep(16);
    }
    unit.x = step.x;
    unit.y = step.y;
    unit.rx = step.x;
    unit.ry = step.y;
  }
}

async function moveSelectedTo(node) {
  const sel = G.selected;
  const path = pathTo(node);
  if (!path.length) return;
  G.busy = true;
  sel.ap -= 1;
  sel.hasMoved = true;
  G.preview = null;
  await animateMove(sel, path);
  logLine(`${sel.name} moves to ${terrainAt(G.map, sel.x, sel.y).name}.`);
  G.busy = false;
  await afterAction(sel);
}

function onDeath(unit, killer) {
  burst(unit.x, unit.y, unit.side === 'enemy' ? '#ff7a4d' : '#ffd678', 26, 1.4);
  ringFx(unit.x, unit.y, unit.side === 'enemy' ? '#ff5a4d' : '#ffd678', 60);
  floater(unit, 'FALLEN', '#e8483f', 20);
  sfx.death();
  if (killer) killer.kills += 1;
  if (unit.side === 'enemy') G.stats.kills += 1;
  logLine(`${unit.name} falls${killer ? ' to ' + killer.name : ''}.`);
}

// One strike with full feedback. Returns the roll outcome.
async function strikeSequence(attacker, defender, opts = {}) {
  const preview = previewStrike(G.map, G.units, attacker, defender, opts);
  const dist = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  if (dist > 1) {
    if (attacker.cls === 'archer' || attacker.cls === 'wraith') sfx.bow();
    else sfx.fire();
    const color = attacker.side === 'hero' ? '#ffe9a8' : '#ff8a7a';
    await projectileFx(attacker, defender, color, attacker.cls === 'mage' || attacker.cls === 'cultist' ? 60 : 30);
  } else {
    sfx.sword();
    await sleep(140);
  }
  const outcome = rollStrike(G.rng, preview);
  if (attacker.side === 'hero') {
    G.stats.shots += 1;
    if (outcome.hit) G.stats.hits += 1;
  }
  attacker.nextCrit = false;
  if (!outcome.hit) {
    sfx.miss();
    floater(defender, 'MISS', '#bfe0ff', 18);
    logLine(`${attacker.name} misses ${defender.name} (${preview.hit}% — ${outcome.missReason}).`);
    return outcome;
  }
  const result = dealDamage(defender, outcome.damage);
  defender.flashUntil = performance.now() + 320;
  attacker.damageDealt += result.dealt;
  if (attacker.side === 'hero') G.stats.damageDealt += result.dealt;
  if (defender.side === 'hero') G.stats.damageTaken += result.dealt;
  if (outcome.crit) sfx.crit();
  else sfx.hit();
  burst(defender.x, defender.y, outcome.crit ? '#ffd94d' : '#ff8a5c', outcome.crit ? 24 : 15, 1.1);
  floater(defender, (outcome.crit ? 'CRIT ' : '') + '-' + outcome.damage, outcome.crit ? '#ffd94d' : '#ffffff', outcome.crit ? 24 : 20);
  if (result.absorbed > 0) floater(defender, 'ward absorbs ' + result.absorbed, '#9fe8c9', 13);
  logLine(`${attacker.name} hits ${defender.name} for ${outcome.damage}${outcome.crit ? ' (critical!)' : ''}. ${defender.name} HP ${defender.hp}/${defender.maxHp}.`);
  if (result.killed) {
    onDeath(defender, attacker);
    return outcome;
  }
  // Counterattack.
  if (preview.counter && attacker.alive && !opts.noCounter) {
    await sleep(260);
    logLine(`${defender.name} counterattacks!`);
    const counterPreview = previewStrike(G.map, G.units, defender, attacker, { power: 0.7, noCounter: true });
    counterPreview.hit = preview.counter.hit;
    if (manhattan(defender.x, defender.y, attacker.x, attacker.y) > 1) {
      await projectileFx(defender, attacker, '#ffb35c', 30);
    }
    const counterRoll = rollStrike(G.rng, counterPreview);
    if (counterRoll.hit) {
      const counterResult = dealDamage(attacker, counterRoll.damage);
      attacker.flashUntil = performance.now() + 320;
      if (attacker.side === 'hero') G.stats.damageTaken += counterResult.dealt;
      sfx.hit();
      burst(attacker.x, attacker.y, '#ff8a5c', 12, 1);
      floater(attacker, '-' + counterRoll.damage, '#ff9a8a', 18);
      logLine(`Counter hits ${attacker.name} for ${counterRoll.damage}. HP ${attacker.hp}/${attacker.maxHp}.`);
      if (counterResult.killed) onDeath(attacker, defender);
    } else {
      sfx.miss();
      floater(attacker, 'COUNTER MISSED', '#bfe0ff', 14);
      logLine(`The counter misses (${preview.counter.hit}%).`);
    }
  }
  return outcome;
}

async function abilitySequence(user, abilityId, targetUnit, targetTile) {
  const ab = ABILITIES[abilityId];
  user.ap -= ab.ap;
  if (ab.cd > 0) user.cds[abilityId] = Math.max(1, ab.cd - (user.cdReduction || 0));
  G.mode = 'idle';
  G.pendingAbility = null;
  G.preview = null;
  logLine(`${user.name} uses ${ab.name}.`);

  if (ab.kind === 'strike' || ab.kind === 'hex') {
    const outcome = await strikeSequence(user, targetUnit, { power: ab.power, pierce: ab.pierce });
    if (ab.kind === 'hex' && outcome.hit && targetUnit.alive) {
      applyStatus(targetUnit, 'slow', 2);
      floater(targetUnit, 'SLOWED', '#7fd4ff', 15);
      logLine(`${targetUnit.name} is Hex-Slowed.`);
    }
  } else if (ab.kind === 'mark') {
    sfx.bow();
    await projectileFx(user, targetUnit, '#ffd94d', 70);
    applyStatus(targetUnit, 'mark', 2);
    burst(targetUnit.x, targetUnit.y, '#ffd94d', 18, 0.8);
    floater(targetUnit, 'MARKED', '#ffd94d', 17);
    logLine(`${targetUnit.name} is Flare-Marked: +15% to hit, +2 damage against it.`);
  } else if (ab.kind === 'blast') {
    sfx.fire();
    G.shakeUntil = performance.now() + 350;
    const tiles = tilesInSquare(targetTile.x, targetTile.y, ab.radius);
    ringFx(targetTile.x, targetTile.y, '#ff7a33', 110);
    for (const t of tiles) burst(t.x, t.y, '#ff7a33', 10, 1.3);
    await sleep(320);
    const victims = G.units.filter((u) => u.alive && u !== user && tiles.some((t) => t.x === u.x && t.y === u.y));
    for (const victim of victims) {
      const preview = previewStrike(G.map, G.units, user, victim, { power: ab.power, noCounter: true });
      const outcome = rollStrike(G.rng, preview);
      if (user.side === 'hero') {
        G.stats.shots += 1;
        if (outcome.hit) G.stats.hits += 1;
      }
      if (!outcome.hit) {
        floater(victim, 'MISS', '#bfe0ff', 16);
        logLine(`Cinders miss ${victim.name} (${preview.hit}%).`);
        continue;
      }
      const result = dealDamage(victim, outcome.damage);
      victim.flashUntil = performance.now() + 320;
      user.damageDealt += result.dealt;
      if (user.side === 'hero' && victim.side === 'enemy') G.stats.damageDealt += result.dealt;
      if (victim.side === 'hero') G.stats.damageTaken += result.dealt;
      floater(victim, '-' + outcome.damage, '#ffb35c', 20);
      logLine(`${victim.name} is caught in the Cinderfall for ${outcome.damage}. HP ${victim.hp}/${victim.maxHp}.`);
      if (result.killed) onDeath(victim, user);
      else {
        applyStatus(victim, 'burn', 2);
        floater(victim, 'BURNING', '#ff7a33', 14);
      }
      await sleep(160);
    }
    if (!victims.length) logLine('The cinders fall on empty ground.');
  } else if (ab.kind === 'sweep' || ab.kind === 'slam') {
    sfx.sword();
    if (ab.kind === 'slam') {
      G.shakeUntil = performance.now() + 400;
      ringFx(user.x, user.y, '#ff5a4d', 96);
    }
    ringFx(user.x, user.y, '#ffe9a8', 72);
    await sleep(240);
    const foes = adjacentUnits(G.units, user.x, user.y, user.side === 'hero' ? 'enemy' : 'hero');
    for (const foe of foes) {
      const preview = previewStrike(G.map, G.units, user, foe, { power: ab.power, noCounter: true });
      const outcome = rollStrike(G.rng, preview);
      if (user.side === 'hero') {
        G.stats.shots += 1;
        if (outcome.hit) G.stats.hits += 1;
      }
      if (!outcome.hit) {
        floater(foe, 'MISS', '#bfe0ff', 16);
        logLine(`${ab.name} misses ${foe.name} (${preview.hit}%).`);
        continue;
      }
      const result = dealDamage(foe, outcome.damage);
      foe.flashUntil = performance.now() + 320;
      user.damageDealt += result.dealt;
      if (user.side === 'hero') G.stats.damageDealt += result.dealt;
      if (foe.side === 'hero') G.stats.damageTaken += result.dealt;
      floater(foe, '-' + outcome.damage, '#ffffff', 20);
      logLine(`${ab.name} hits ${foe.name} for ${outcome.damage}. HP ${foe.hp}/${foe.maxHp}.`);
      if (result.killed) onDeath(foe, user);
      else if (ab.kind === 'slam') {
        applyStatus(foe, 'stun', 1);
        floater(foe, 'STUNNED', '#c9a7ff', 15);
      }
      await sleep(170);
    }
    if (!foes.length) logLine(`${ab.name} finds no one in reach.`);
  } else if (ab.kind === 'heal' || ab.kind === 'cleanse') {
    sfx.heal();
    burst(targetUnit.x, targetUnit.y, '#8fe0ff', 20, 0.7);
    ringFx(targetUnit.x, targetUnit.y, '#8fe0ff', 56);
    if (ab.kind === 'cleanse') {
      for (const id of ['burn', 'stun', 'slow']) delete targetUnit.status[id];
      floater(targetUnit, 'CLEANSED', '#8fe0ff', 15);
    }
    const healed = healUnit(targetUnit, ab.amount);
    if (user.side === 'hero') G.stats.healing += healed;
    floater(targetUnit, '+' + healed + ' HP', '#58c96b', 20);
    logLine(`${targetUnit.name} mends ${healed} HP (${targetUnit.hp}/${targetUnit.maxHp}).`);
    await sleep(320);
  } else if (ab.kind === 'ward') {
    sfx.ward();
    targetUnit.shield += ab.amount;
    if (abilityId === 'bulwark') applyStatus(targetUnit, 'guard', 2);
    burst(targetUnit.x, targetUnit.y, '#9fe8c9', 18, 0.7);
    ringFx(targetUnit.x, targetUnit.y, '#9fe8c9', 56);
    floater(targetUnit, 'WARD ' + targetUnit.shield, '#9fe8c9', 16);
    logLine(`${targetUnit.name} is Warded for ${targetUnit.shield}${abilityId === 'bulwark' ? ' and Guarding (+3 armor)' : ''}.`);
    await sleep(320);
  } else if (ab.kind === 'blink') {
    sfx.blink();
    burst(user.x, user.y, user.color || '#c9a7ff', 20, 0.9);
    await sleep(180);
    user.x = targetTile.x;
    user.y = targetTile.y;
    user.rx = targetTile.x;
    user.ry = targetTile.y;
    burst(user.x, user.y, user.color || '#c9a7ff', 20, 0.9);
    if (abilityId === 'shadowstep') {
      user.nextCrit = true;
      floater(user, 'NEXT HIT CRITS', '#c9a7ff', 14);
    }
    logLine(`${user.name} reappears at ${terrainAt(G.map, user.x, user.y).name}.`);
    await sleep(200);
  } else if (ab.kind === 'summon') {
    sfx.fire();
    const spot = nearestFreeTile(G.map, G.units, user.x, user.y);
    if (spot) {
      const hound = makeUnit({ cls: 'hound', name: 'Ash Hound' }, 'enemy', spot.x, spot.y);
      hound.ap = 0; // acts from next round
      G.units.push(hound);
      burst(spot.x, spot.y, '#ff7a33', 26, 1.2);
      ringFx(spot.x, spot.y, '#ff7a33', 60);
      floater(hound, 'RISES!', '#ff7a33', 16);
      logLine('An Ash Hound claws its way out of the cinders!');
    }
    await sleep(360);
  }
}

async function attackSelected(target) {
  const sel = G.selected;
  G.busy = true;
  sel.ap -= 1;
  G.mode = 'idle';
  G.preview = null;
  await strikeSequence(sel, target, {});
  G.busy = false;
  await afterAction(sel);
}

async function useAbilityOn(abilityId, targetUnit, targetTile) {
  const sel = G.selected;
  G.busy = true;
  await abilitySequence(sel, abilityId, targetUnit, targetTile);
  G.busy = false;
  await afterAction(sel);
}

// Landing hazards, beacon checks, end conditions, auto-advance selection.
async function afterAction(unit) {
  if (unit && unit.alive && unit.side === 'hero') {
    const t = terrainAt(G.map, unit.x, unit.y);
    if (t.hazard && unit.justMoved) {
      const result = dealDamage(unit, t.hazard);
      applyStatus(unit, 'burn', 2);
      floater(unit, 'EMBER VENT -' + t.hazard, '#ff7a33', 15);
      burst(unit.x, unit.y, '#ff7a33', 14, 1);
      logLine(`${unit.name} ends on an ember vent: ${t.hazard} damage and Burning.`);
      if (result.killed) onDeath(unit, null);
    }
    unit.justMoved = false;
    if (G.mission.objective === 'beacon' && t.shrine && unit.alive) {
      return endMission(true, `${unit.name} lights the beacon! The tide-fleet will see it by dawn.`);
    }
  }
  if (checkEndConditions()) return;
  if (G.phase === 'player') {
    if (!G.selected || !G.selected.alive || G.selected.ap <= 0) selectNextHero();
    else refreshSelection();
  }
}

function checkEndConditions() {
  if (G.phase === 'over') return true;
  const lantern = G.units.find((u) => u.side === 'objective');
  if (lantern && !lantern.alive) {
    endMission(false, 'The Great Lantern shatters. The valley goes dark.');
    return true;
  }
  if (!heroesAlive().length) {
    endMission(false, 'Every Warden has fallen. The ash keeps the valley — this time.');
    return true;
  }
  if (G.mission.objective === 'rout' && !enemiesAlive().length) {
    endMission(true, 'The ford is yours. The lantern road is open again.');
    return true;
  }
  if (G.mission.objective === 'boss' && !G.units.some((u) => u.alive && u.cls === 'tyrant')) {
    endMission(true, 'Vharok collapses into cooling ash. Somewhere, a lantern relights itself.');
    return true;
  }
  if (G.mission.objective === 'beacon' && !enemiesAlive().length) {
    endMission(true, 'The guard is broken and the beacon flares to life.');
    return true;
  }
  return false;
}

function endMission(won, line) {
  if (G.phase === 'over') return;
  G.phase = 'over';
  G.busy = false;
  G.preview = null;
  const heroes = G.units.filter((u) => u.side === 'hero');
  const mvp = [...heroes].sort((a, b) => (b.kills - a.kills) || (b.damageDealt - a.damageDealt))[0];
  G.endSummary = {
    line,
    mvp: mvp && (mvp.kills > 0 || mvp.damageDealt > 0)
      ? `${mvp.name} (${mvp.kills} kills, ${mvp.damageDealt} damage)` : null,
  };
  // Carry hero HP back into the campaign roster.
  heroes.forEach((u, i) => { G.campaign.heroes[i].hp = u.hp; });
  if (won) {
    sfx.victory();
    const firstClear = !G.campaign.cleared.includes(G.mission.id);
    if (firstClear) G.campaign.cleared.push(G.mission.id);
    G.campaign.nextMission = Math.min(MISSIONS.length - 1, Math.max(G.campaign.nextMission, G.missionIndex + 1));
    if (firstClear && G.missionIndex < MISSIONS.length - 1) {
      const start = (G.missionIndex * 3) % BOONS.length;
      G.boonChoices = [0, 1, 2].map((i) => BOONS[(start + i * 3) % BOONS.length]);
      G.screen = 'boon';
      return;
    }
    G.screen = 'victory';
  } else {
    sfx.defeat();
    G.screen = 'defeat';
  }
}

function applyBoon(boon) {
  G.campaign.boons.push(boon.name);
  for (const hero of G.campaign.heroes) {
    if (boon.apply === 'hp') { hero.maxHp += 6; hero.hp = Math.min(hero.maxHp, hero.hp + 6); }
    if (boon.apply === 'dmg') hero.dmg += 2;
    if (boon.apply === 'move') hero.move += 1;
    if (boon.apply === 'hit') hero.hit += 8;
    if (boon.apply === 'armor') hero.armor += 1;
    if (boon.apply === 'crit') hero.crit += 10;
    if (boon.apply === 'ward') hero.wardStart += 8;
    if (boon.apply === 'cd') hero.cdReduction += 1;
    if (boon.apply === 'heal') hero.hp = hero.hp > 0 ? hero.maxHp : Math.ceil(hero.maxHp / 2);
  }
  sfx.boon();
  G.briefingIndex = Math.min(MISSIONS.length - 1, G.missionIndex + 1);
  G.screen = 'briefing';
}

// ---------------------------------------------------------------- phase flow

function startOfPhase(side) {
  for (const unit of G.units) {
    if (!unit.alive || unit.side !== side) continue;
    // Cooldowns tick down at the start of the owner's phase.
    for (const id of Object.keys(unit.cds)) {
      unit.cds[id] = Math.max(0, unit.cds[id] - 1);
    }
    // Guarding expires as its owner's new phase begins (it covered the enemy phase).
    if (hasStatus(unit, 'guard')) delete unit.status.guard;
    // Burning ticks; tide water douses it.
    const t = terrainAt(G.map, unit.x, unit.y);
    if (hasStatus(unit, 'burn')) {
      if (G.map[unit.y][unit.x] === '~') {
        delete unit.status.burn;
        floater(unit, 'DOUSED', '#8fe0ff', 14);
        logLine(`The tide douses ${unit.name}'s Burning.`);
      } else {
        const result = dealDamage(unit, 3);
        floater(unit, 'BURN -3', '#ff7a33', 16);
        burst(unit.x, unit.y, '#ff7a33', 10, 0.8);
        logLine(`${unit.name} burns for 3. HP ${unit.hp}/${unit.maxHp}.`);
        unit.status.burn -= 1;
        if (unit.status.burn <= 0) delete unit.status.burn;
        if (result.killed) onDeath(unit, null);
      }
    }
    if (t.shrine && side === 'hero' && unit.alive && unit.hp < unit.maxHp) {
      const healed = healUnit(unit, 3);
      if (healed > 0) {
        floater(unit, 'SHRINE +' + healed, '#ffd678', 14);
        G.stats.healing += healed;
      }
    }
    unit.ap = hasStatus(unit, 'stun') ? 1 : 2;
    if (hasStatus(unit, 'stun')) {
      floater(unit, 'STUNNED — 1 AP', '#c9a7ff', 13);
      delete unit.status.stun;
    }
    unit.hasMoved = false;
    unit.justMoved = false;
    // Remaining timed statuses decay.
    for (const id of ['mark', 'slow']) {
      if (hasStatus(unit, id)) {
        unit.status[id] -= 1;
        if (unit.status[id] <= 0) delete unit.status[id];
      }
    }
  }
}

async function endTurn() {
  if (G.phase !== 'player' || G.busy || G.screen !== 'battle') return;
  G.busy = true;
  G.mode = 'idle';
  G.pendingAbility = null;
  G.preview = null;
  G.phase = 'enemy';
  refreshSelection();
  sfx.enemyTurn();
  showBanner('ASH PHASE', 'The enemy moves…', '#ff8a7a');
  logLine('— Ash phase —');
  await sleep(950);
  startOfPhase('enemy');
  G.focusCount = {};
  if (checkEndConditions()) { G.busy = false; return; }

  for (const enemy of [...G.units]) {
    if (G.phase === 'over') break;
    if (!enemy.alive || enemy.side !== 'enemy' || enemy.ap <= 0) continue;
    G.selected = null;
    const plan = planEnemyActivation(G, enemy);
    if (plan.path.length && enemy.ap >= 2) {
      enemy.ap -= 1;
      enemy.hasMoved = true;
      await animateMove(enemy, plan.path);
    }
    if (!enemy.alive) continue;
    if (plan.action.type === 'attack' && plan.action.target.alive && enemy.ap > 0) {
      enemy.ap -= 1;
      G.focusCount[plan.action.target.id] = (G.focusCount[plan.action.target.id] || 0) + 1;
      await strikeSequence(enemy, plan.action.target, {});
    } else if (plan.action.type === 'ability' && enemy.ap > 0) {
      if (plan.action.target) {
        G.focusCount[plan.action.target.id] = (G.focusCount[plan.action.target.id] || 0) + 1;
      }
      await abilitySequence(enemy, plan.action.abilityId, plan.action.target, plan.action.tile || { x: enemy.x, y: enemy.y });
    } else {
      enemy.ap = 0;
      logLine(`${enemy.name} prowls closer.`);
      await sleep(220);
    }
    if (checkEndConditions()) break;
    await sleep(240);
  }
  G.busy = false;
  if (G.phase === 'over') return;

  G.round += 1;
  // Reinforcements arrive at the start of their round.
  for (const wave of G.mission.reinforcements || []) {
    if (wave.round === G.round) {
      for (const e of wave.list) {
        if (!unitAt(G.units, e.at[0], e.at[1])) {
          const unit = makeUnit({ cls: e.cls, name: enemyName(e.cls, G.round) }, 'enemy', e.at[0], e.at[1]);
          G.units.push(unit);
          burst(e.at[0], e.at[1], '#ff7a33', 20, 1);
          floater(unit, 'REINFORCEMENT', '#ff8a7a', 13);
        }
      }
      logLine('More ash-spawn pour in from the dark!');
      showBanner('REINFORCEMENTS', 'Hold the lantern!', '#ff8a7a');
      await sleep(900);
    }
  }
  if (G.mission.objective === 'survive' && G.round > G.mission.surviveRounds) {
    endMission(true, 'Dawn breaks over Hollowmere. The Great Lantern still burns — because you held.');
    return;
  }
  G.phase = 'player';
  startOfPhase('hero');
  if (checkEndConditions()) return;
  sfx.turn();
  showBanner('ROUND ' + G.round, G.mission.objectiveText, '#ffe9a8');
  logLine(`— Round ${G.round}: your turn —`);
  selectNextHero();
}

// ---------------------------------------------------------------- input

function handleButton(id) {
  ensureAudio();
  if (id === 'help' || id === 'howto') { G.helpOpen = true; return; }
  if (id === 'closeHelp') { G.helpOpen = false; return; }
  if (id === 'mute') { G.muted = toggleMute(); return; }
  if (id.startsWith('mission:')) {
    G.briefingIndex = Number(id.split(':')[1]);
    G.screen = 'briefing';
    sfx.select();
    return;
  }
  if (id === 'continue') {
    if (G.campaign.cleared.length >= MISSIONS.length) {
      G.campaign = { heroes: freshCampaignHeroes(), cleared: [], nextMission: 0, boons: [], unlockedAll: false };
      G.briefingIndex = 0;
    } else {
      G.briefingIndex = G.campaign.nextMission;
    }
    G.screen = 'briefing';
    sfx.select();
    return;
  }
  if (id === 'backTitle') { G.screen = 'title'; G.phase = 'player'; sfx.select(); return; }
  if (id === 'begin') { startMission(G.briefingIndex, { carryHp: G.campaign.boons.length > 0 }); sfx.turn(); return; }
  if (id === 'retry') { startMission(G.missionIndex, {}); return; }
  if (id === 'nextMission') { G.briefingIndex = Math.min(MISSIONS.length - 1, G.missionIndex + 1); G.screen = 'briefing'; return; }
  if (id === 'playAgain') {
    G.campaign = { heroes: freshCampaignHeroes(), cleared: [], nextMission: 0, boons: [], unlockedAll: false };
    G.screen = 'title';
    return;
  }
  if (id.startsWith('boon:')) {
    applyBoon(G.boonChoices[Number(id.split(':')[1])]);
    return;
  }
  if (G.screen !== 'battle' || G.busy) return;
  if (id === 'endTurn') { endTurn(); return; }
  if (id === 'retreat') { G.screen = 'title'; G.phase = 'player'; return; }
  const sel = G.selected;
  if (!sel || G.phase !== 'player') return;
  if (id === 'attack') {
    const targets = enemiesAlive().filter((u) => inRange(G.map, sel.x, sel.y, u.x, u.y, sel.range));
    if (!targets.length) {
      sfx.deny();
      logLine(`${sel.name} has no enemy in ${sel.weapon} range — move closer or use an ability.`);
      return;
    }
    G.mode = G.mode === 'attack' ? 'idle' : 'attack';
    G.pendingAbility = null;
    sfx.select();
    refreshSelection();
    return;
  }
  if (id === 'wait') {
    sel.ap = 0;
    logLine(`${sel.name} waits, watching the ash.`);
    sfx.select();
    afterAction(sel);
    return;
  }
  if (id.startsWith('ability:')) {
    const abilityId = id.split(':')[1];
    if (G.mode === 'ability' && G.pendingAbility === abilityId) {
      G.mode = 'idle';
      G.pendingAbility = null;
      refreshSelection();
      return;
    }
    const targets = abilityTargets(sel, abilityId);
    if (!targets.length) {
      sfx.deny();
      logLine(`${ABILITIES[abilityId].name} has no valid target from here.`);
      return;
    }
    G.mode = 'ability';
    G.pendingAbility = abilityId;
    sfx.select();
    refreshSelection();
  }
}

function handleTileClick(tile) {
  if (G.screen !== 'battle' || G.busy || G.phase !== 'player') return;
  const clicked = unitAt(G.units, tile.x, tile.y);
  const sel = G.selected;

  if (G.mode === 'ability' && G.pendingAbility && sel && sel.ap > 0) {
    const ab = ABILITIES[G.pendingAbility];
    if (ab.kind === 'blast') {
      const valid = abilityTargets(sel, G.pendingAbility).some((t) => t.x === tile.x && t.y === tile.y);
      if (valid) { useAbilityOn(G.pendingAbility, null, tile); return; }
    } else if (ab.kind === 'blink') {
      const valid = abilityTargets(sel, G.pendingAbility).some((t) => t.x === tile.x && t.y === tile.y);
      if (valid) { useAbilityOn(G.pendingAbility, null, tile); return; }
    } else if (ab.kind === 'sweep') {
      const adjacent = adjacentUnits(G.units, sel.x, sel.y, 'enemy');
      if (adjacent.length && (clicked && adjacent.includes(clicked) || (tile.x === sel.x && tile.y === sel.y))) {
        useAbilityOn(G.pendingAbility, null, tile);
        return;
      }
    } else if (clicked) {
      const valid = abilityTargets(sel, G.pendingAbility).some((t) => t.unit === clicked);
      if (valid) { useAbilityOn(G.pendingAbility, clicked, tile); return; }
    }
    sfx.deny();
    return;
  }

  if (clicked && clicked.side === 'hero') {
    selectUnit(clicked);
    return;
  }
  if (sel && sel.alive && sel.ap > 0 && clicked && clicked.side === 'enemy'
    && inRange(G.map, sel.x, sel.y, clicked.x, clicked.y, sel.range)) {
    attackSelected(clicked);
    return;
  }
  if (sel && sel.alive && sel.ap > 0 && G.mode === 'idle' && G.moveTiles) {
    const node = G.moveTiles.get(key(tile.x, tile.y));
    if (node && (node.x !== sel.x || node.y !== sel.y)) {
      sel.justMoved = true;
      moveSelectedTo(node);
      return;
    }
  }
  if (clicked) {
    G.hoverUnit = clicked;
    sfx.select();
    return;
  }
  G.mode = 'idle';
  G.pendingAbility = null;
  refreshSelection();
}

function canvasPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (STAGE_W / rect.width),
    y: (event.clientY - rect.top) * (STAGE_H / rect.height),
  };
}

canvas.addEventListener('pointermove', (event) => {
  const pos = canvasPos(event);
  G.mouse = pos;
  const tile = tileAtPixel(pos.x, pos.y);
  if (tile && (!G.hoverTile || tile.x !== G.hoverTile.x || tile.y !== G.hoverTile.y)) {
    G.hoverTile = tile;
    if (G.screen === 'battle' && G.phase === 'player') G.cursor = { ...tile };
    // Blast area preview must reset to the full target set before recomputing.
    if (G.mode === 'ability' && G.pendingAbility && ABILITIES[G.pendingAbility].kind === 'blast' && G.selected) {
      G.areaTiles = abilityTargets(G.selected, G.pendingAbility);
    }
    updateHoverPreview();
  } else if (!tile) {
    G.hoverTile = null;
    G.preview = null;
    G.hoverPath = null;
  }
});

canvas.addEventListener('pointerdown', (event) => {
  ensureAudio();
  const pos = canvasPos(event);
  G.mouse = pos;
  if (event.button === 2) {
    G.mode = 'idle';
    G.pendingAbility = null;
    G.helpOpen = false;
    refreshSelection();
    return;
  }
  const btn = [...G.buttons].reverse().find((b) =>
    !b.disabled && pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h);
  if (btn) {
    handleButton(btn.id);
    return;
  }
  const tile = tileAtPixel(pos.x, pos.y);
  if (tile) {
    G.hoverTile = tile;
    G.cursor = { ...tile };
    updateHoverPreview();
    handleTileClick(tile);
  }
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('keydown', (event) => {
  ensureAudio();
  const k = event.key.toLowerCase();
  if (k === 'h') { G.helpOpen = !G.helpOpen; return; }
  if (k === 'm') { G.muted = toggleMute(); return; }
  if (k === 'escape') {
    if (G.helpOpen) G.helpOpen = false;
    else { G.mode = 'idle'; G.pendingAbility = null; refreshSelection(); }
    return;
  }
  if (G.screen !== 'battle' || G.helpOpen) return;
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k]) {
    event.preventDefault();
    const [dx, dy] = moves[k];
    G.cursor = {
      x: Math.max(0, Math.min(11, G.cursor.x + dx)),
      y: Math.max(0, Math.min(8, G.cursor.y + dy)),
    };
    G.hoverTile = { ...G.cursor };
    if (G.mode === 'ability' && G.pendingAbility && ABILITIES[G.pendingAbility].kind === 'blast' && G.selected) {
      G.areaTiles = abilityTargets(G.selected, G.pendingAbility);
    }
    updateHoverPreview();
    return;
  }
  if (k === 'enter') { handleTileClick({ ...G.cursor }); return; }
  if (k === 'tab') {
    event.preventDefault();
    if (G.phase === 'player' && !G.busy) selectNextHero();
    return;
  }
  if (k === ' ') {
    event.preventDefault();
    endTurn();
    return;
  }
  if (k === '1') handleButton('attack');
  if (k === '2' && G.selected?.abilities[0]) handleButton('ability:' + G.selected.abilities[0]);
  if (k === '3' && G.selected?.abilities[1]) handleButton('ability:' + G.selected.abilities[1]);
  if (k === '4') handleButton('wait');
});

// ---------------------------------------------------------------- render loop

function pruneEffects(now) {
  G.particles = G.particles.filter((p) => now - p.start < p.life);
  G.floaters = G.floaters.filter((f) => now - f.start < f.life);
  G.projectiles = G.projectiles.filter((p) => now - p.start < p.dur + 40);
  G.rings = G.rings.filter((r) => now - r.start < r.life);
}

function draw(now) {
  G.buttons = [];
  G.hoverButton = null;
  pruneEffects(now);
  // Smooth unit render positions toward their tiles (movement animates rx/ry directly).
  for (const unit of G.units) {
    if (Math.abs(unit.rx - unit.x) > 0.001 && !G.busy) unit.rx += (unit.x - unit.rx) * 0.25;
    if (Math.abs(unit.ry - unit.y) > 0.001 && !G.busy) unit.ry += (unit.y - unit.ry) * 0.25;
  }

  if (G.screen === 'title') {
    drawTitleScreen(ctx, G, now);
  } else if (G.screen === 'briefing') {
    drawBriefing(ctx, G, now);
  } else if (G.screen === 'boon') {
    drawBoonChoice(ctx, G, now);
  } else if (G.screen === 'victory' || G.screen === 'defeat') {
    drawEndScreen(ctx, G, now);
  } else {
    drawBackdrop(ctx, now);
    drawBoard(ctx, G, now);
    drawTopBar(ctx, G, now);
    drawSidePanel(ctx, G, now);
    drawBottomBar(ctx, G, now);
    drawBanner(ctx, G, now);
  }
  if (G.helpOpen) drawHelp(ctx, G, now);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// Small harmless debug/staging hook: lets automated play-tests and screenshot staging
// drive the real game (same functions the buttons call) and read live state.
window.__emberfall = {
  state: G,
  startMission,
  selectUnit,
  refreshSelection,
  updateHoverPreview,
  endTurn,
  handleButton,
  handleTileClick,
  tileCenter,
};
