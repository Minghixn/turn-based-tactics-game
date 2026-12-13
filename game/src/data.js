// Emberfall Wardens — static game data: terrain, unit classes, abilities, missions and boons.
// Everything the rules layer needs to know about *what exists*; board.js and combat.js decide
// what those things do. No rendering and no DOM live in this file.

export const BOARD_W = 12;
export const BOARD_H = 9;

// Terrain keyed by the single character used in mission map strings.
//   moveCost  action points of movement spent entering the tile (Infinity = impassable)
//   cover     hit-chance penalty for a ranged shot whose target stands here
//   high      high ground: bonus hit chance and +1 range for ranged weapons
//   blocksLos ruins and standing stones break line of sight for ranged attacks
export const TERRAIN = {
  '.': { name: 'Ashen Plain', moveCost: 1, cover: 0, high: false, blocksLos: false, blurb: 'Open ground. No cover, no mercy.' },
  F: { name: 'Charwood', moveCost: 2, cover: 25, high: false, blocksLos: false, blurb: 'Burnt pines. Ranged shots at a unit here suffer -25% to hit. Slow to cross.' },
  H: { name: 'Lantern Rise', moveCost: 2, cover: 0, high: true, blocksLos: false, blurb: 'High ground: +15% to hit, +1 range with ranged weapons, +2 damage downhill.' },
  '~': { name: 'Tide Channel', moveCost: 2, cover: 0, high: false, blocksLos: false, blurb: 'Cold black water. Slow going, and it douses Burning at turn start.' },
  '#': { name: 'Fallen Ruin', moveCost: Infinity, cover: 0, high: false, blocksLos: true, blurb: 'Broken masonry. Impassable, and it blocks line of sight.' },
  E: { name: 'Ember Vent', moveCost: 1, cover: 0, high: false, blocksLos: false, hazard: 3, blurb: 'A crack in the world. Ending a turn here deals 3 damage and sets you Burning.' },
  S: { name: 'Lantern Shrine', moveCost: 1, cover: 10, high: false, blocksLos: false, shrine: true, blurb: 'Sacred light. +10 cover, and heroes who start their turn here mend 3 HP.' },
  B: { name: 'Old Bridge', moveCost: 1, cover: 0, high: false, blocksLos: false, blurb: 'Weathered planks over the channel. The only dry crossing.' },
};

// Status effects. `tick` damage happens at the start of the owner's side's phase.
export const STATUS = {
  burn: { name: 'Burning', icon: 'BRN', color: '#ff7a33', blurb: 'Takes 3 damage at the start of its phase.' },
  mark: { name: 'Flare-Marked', icon: 'MRK', color: '#ffd94d', blurb: 'Attackers gain +15% to hit and +2 damage against it.' },
  stun: { name: 'Stunned', icon: 'STN', color: '#c9a7ff', blurb: 'Loses 1 action point this phase.' },
  slow: { name: 'Hex-Slowed', icon: 'SLW', color: '#7fd4ff', blurb: 'Movement halved this phase.' },
  shield: { name: 'Warded', icon: 'WRD', color: '#9fe8c9', blurb: 'A ward absorbs damage before HP does.' },
  guard: { name: 'Guarding', icon: 'GRD', color: '#e8d9a0', blurb: '+3 armor until its next phase.' },
};

// Ability definitions. kind drives combat.js / ai.js resolution:
//   strike  single-target damage with a hit roll      blast  area damage around a tile
//   heal    restore HP to an ally                     ward   grant shield points
//   mark    apply Flare-Marked                        cleanse remove bad statuses, small heal
//   blink   teleport the user                         sweep  damage every adjacent enemy
//   hex     damage + Slow                             slam   boss area attack around itself
export const ABILITIES = {
  bulwark: { name: 'Bulwark Oath', icon: 'BLW', kind: 'ward', ap: 1, cd: 2, range: [0, 1], amount: 9, desc: 'Ward yourself or an adjacent ally for 9 and grant Guarding (+3 armor).' },
  sweep: { name: 'Sweeping Arc', icon: 'SWP', kind: 'sweep', ap: 1, cd: 3, range: [1, 1], power: 0.8, desc: 'Strike every adjacent enemy for 80% weapon damage. No counterattacks.' },
  flare: { name: 'Flare Mark', icon: 'FLR', kind: 'mark', ap: 1, cd: 2, range: [1, 5], desc: 'Mark an enemy: your squad gains +15% to hit and +2 damage against it for 2 rounds.' },
  pierce: { name: 'Piercing Shot', icon: 'PRC', kind: 'strike', ap: 1, cd: 3, range: [2, 5], power: 1.35, pierce: true, desc: 'A shot that ignores cover and armor, dealing 135% weapon damage.' },
  cinderfall: { name: 'Cinderfall', icon: 'CND', kind: 'blast', ap: 1, cd: 3, range: [1, 4], radius: 1, power: 0.95, desc: 'Call down cinders on a 3x3 area: 95% damage and Burning. Friendly fire applies!' },
  blink: { name: 'Ember Blink', icon: 'BLK', kind: 'blink', ap: 1, cd: 3, range: [1, 3], desc: 'Step through the ember veil to any tile within 3. Does not provoke counters.' },
  mend: { name: 'Tide Mend', icon: 'MND', kind: 'heal', ap: 1, cd: 0, range: [0, 3], amount: 11, desc: 'Restore 11 HP to an ally within 3 tiles.' },
  purify: { name: 'Purifying Tide', icon: 'PUR', kind: 'cleanse', ap: 1, cd: 3, range: [0, 2], amount: 5, desc: 'Cleanse Burning, Stun and Slow from an ally and mend 5 HP.' },
  shadowstep: { name: 'Shadowstep', icon: 'SHD', kind: 'blink', ap: 1, cd: 2, range: [1, 4], desc: 'Vanish and reappear within 4 tiles. Your next attack this phase always crits.' },
  fan: { name: 'Fan of Knives', icon: 'FAN', kind: 'sweep', ap: 1, cd: 3, range: [1, 1], power: 0.75, desc: 'Knives for every adjacent enemy at 75% weapon damage.' },
  hex: { name: 'Cinder Hex', icon: 'HEX', kind: 'hex', ap: 1, cd: 2, range: [1, 3], power: 0.7, desc: 'Hex a foe: 70% damage and Hex-Slowed.' },
  lunge: { name: 'Ash Lunge', icon: 'LNG', kind: 'strike', ap: 1, cd: 2, range: [1, 2], power: 1.1, desc: 'A leaping bite from 2 tiles away at 110% damage.' },
  stoneskin: { name: 'Stoneskin', icon: 'STN', kind: 'ward', ap: 1, cd: 3, range: [0, 0], amount: 10, desc: 'Ward itself for 10.' },
  slam: { name: 'Pyre Slam', icon: 'SLM', kind: 'slam', ap: 1, cd: 3, range: [1, 1], radius: 1, power: 1.0, desc: 'Slam the ground: every adjacent hero takes full damage and is Stunned.' },
  summon: { name: 'Call the Ash', icon: 'CAL', kind: 'summon', ap: 1, cd: 4, range: [1, 2], desc: 'Raise an Ash Hound from the cinders beside the Tyrant.' },
};

// Unit classes. range is [min, max] in Manhattan tiles for the basic attack.
// Silhouette keys are interpreted by render.js drawUnitFigure().
export const CLASSES = {
  warden: {
    name: 'Warden', silhouette: 'shield-knight', hp: 34, move: 4, dmg: 9, hit: 85, armor: 3, crit: 5,
    range: [1, 1], weapon: 'Oathblade', abilities: ['bulwark', 'sweep'],
    blurb: 'A wall with a sword. Holds the line so others can work.',
  },
  archer: {
    name: 'Lantern Archer', silhouette: 'hooded-archer', hp: 22, move: 5, dmg: 8, hit: 80, armor: 1, crit: 15,
    range: [2, 4], weapon: 'Flare Bow', abilities: ['flare', 'pierce'],
    blurb: 'Marks targets in lantern-light, then puts an arrow through the mark.',
  },
  mage: {
    name: 'Ember Mage', silhouette: 'hat-mage', hp: 20, move: 4, dmg: 10, hit: 78, armor: 0, crit: 10,
    range: [1, 3], weapon: 'Cinder Staff', abilities: ['cinderfall', 'blink'],
    blurb: 'Area fire and a blink to escape. Fragile, decisive.',
  },
  medic: {
    name: 'Tide Medic', silhouette: 'tide-healer', hp: 24, move: 5, dmg: 6, hit: 82, armor: 1, crit: 5,
    range: [1, 2], weapon: 'Tide Sceptre', abilities: ['mend', 'purify'],
    blurb: 'Keeps the squad standing and washes the ash away.',
  },
  skirmisher: {
    name: 'Skirmisher', silhouette: 'twin-dagger', hp: 25, move: 6, dmg: 8, hit: 88, armor: 1, crit: 20,
    range: [1, 1], weapon: 'Twin Fangs', abilities: ['shadowstep', 'fan'],
    blurb: 'Fastest feet on the field. Flanks for bonus damage, vanishes before the reply.',
  },
  hound: {
    name: 'Ash Hound', silhouette: 'hound', hp: 16, move: 6, dmg: 7, hit: 82, armor: 0, crit: 10,
    range: [1, 1], weapon: 'Cinder Fangs', abilities: ['lunge'],
    blurb: 'Fast, hungry, and already dead once.',
  },
  cultist: {
    name: 'Cinder Cultist', silhouette: 'cultist', hp: 18, move: 4, dmg: 8, hit: 76, armor: 0, crit: 8,
    range: [1, 3], weapon: 'Hex Brand', abilities: ['hex'],
    blurb: 'Sings the ash into your lungs. Slows what it cannot burn.',
  },
  wraith: {
    name: 'Gloom Wraith', silhouette: 'wraith', hp: 17, move: 5, dmg: 9, hit: 84, armor: 0, crit: 15,
    range: [2, 4], weapon: 'Gloom Bow', abilities: [],
    blurb: 'A dead archer who never put the bow down. Loves high ground.',
  },
  revenant: {
    name: 'Stone Revenant', silhouette: 'golem', hp: 40, move: 3, dmg: 11, hit: 74, armor: 4, crit: 5,
    range: [1, 1], weapon: 'Ruin Fist', abilities: ['stoneskin'],
    blurb: 'A statue that objected to being a statue. Very hard to move.',
  },
  tyrant: {
    name: 'Pyre Tyrant', silhouette: 'tyrant', hp: 78, move: 4, dmg: 13, hit: 80, armor: 3, crit: 10,
    range: [1, 2], weapon: 'Pyrebrand', abilities: ['slam', 'summon'],
    blurb: 'The thing that snuffed the first lantern. End it, and the ash loses its king.',
  },
  lantern: {
    name: 'Great Lantern', silhouette: 'lantern', hp: 30, move: 0, dmg: 0, hit: 0, armor: 2, crit: 0,
    range: [0, 0], weapon: '—', abilities: [],
    blurb: 'If this light dies, the valley follows. Protect it.',
  },
};

// The five heroes who carry the campaign. Colors drive rings, portraits and ability chips.
export const HEROES = [
  { cls: 'warden', name: 'Branna Vale', color: '#f2c14e', title: 'Oath of the Ford' },
  { cls: 'archer', name: 'Fen Lark', color: '#7fd47f', title: 'Eyes of the Lantern' },
  { cls: 'mage', name: 'Mira Cinder', color: '#ff7a4d', title: 'The Last Pyromancer' },
  { cls: 'medic', name: 'Senn Tidecaller', color: '#5fc7e8', title: 'Hands of the Tide' },
  { cls: 'skirmisher', name: 'Kip Undertow', color: '#c9a7ff', title: 'Knife in the Fog' },
];

const ENEMY_NAMES = {
  hound: ['Ash Hound', 'Cinder Maw', 'Sootfang', 'Ember Pup'],
  cultist: ['Cinder Cultist', 'Ash Cantor', 'Brandbearer', 'Soot Acolyte'],
  wraith: ['Gloom Wraith', 'Pale Archer', 'Dusk Revenant'],
  revenant: ['Stone Revenant', 'Ruin Keeper', 'Old Statue'],
  tyrant: ['Vharok, Pyre Tyrant'],
};
export function enemyName(cls, index) {
  const pool = ENEMY_NAMES[cls] || [CLASSES[cls].name];
  return pool[index % pool.length];
}

// Four missions, one campaign. Map rows are 12 wide, 9 tall; spawns are [x, y].
// objective kinds: rout | survive (with a lantern to protect) | beacon | boss
export const MISSIONS = [
  {
    id: 'ford', name: 'Mission 1 — The Ashen Ford', short: 'The Ashen Ford',
    objective: 'rout', objectiveText: 'Defeat every ash-spawn at the ford.',
    brief: 'Ash hounds have taken the river crossing and the lantern road beyond it. '
      + 'Take the ford back. Use the charwood for cover, the rise for your archer, '
      + 'and mind the ember vents — the ground itself is hostile here.',
    map: [
      '....F...F...',
      '.FF....##.F.',
      '....~~......',
      '.H..~~..E.F.',
      '....BB......',
      '.F..~~...H..',
      '....~~..FF..',
      '..E....#....',
      '....F....F..',
    ],
    heroes: [[1, 4], [0, 2], [0, 6], [1, 6], [2, 4]],
    enemies: [
      { cls: 'hound', at: [8, 4] }, { cls: 'hound', at: [9, 3] },
      { cls: 'cultist', at: [10, 5] }, { cls: 'wraith', at: [10, 1] },
      { cls: 'hound', at: [7, 6] }, { cls: 'cultist', at: [9, 7] },
    ],
    par: 6,
  },
  {
    id: 'shrine', name: 'Mission 2 — Hold the Lantern', short: 'Hold the Lantern',
    objective: 'survive', surviveRounds: 5,
    objectiveText: 'Protect the Great Lantern for 5 rounds.',
    brief: 'The Great Lantern of Hollowmere is the last light in the valley, and the ash '
      + 'knows it. Hold the shrine ring for five rounds while the tide-priests finish the '
      + 'rekindling. If the lantern falls, so does everything.',
    map: [
      '.F....F...F.',
      '....##......',
      '..F....E..F.',
      '.....SS.....',
      '.H...SS...H.',
      '.....SS.....',
      '..F......F..',
      '....E..##...',
      '.F....F...F.',
    ],
    heroes: [[4, 4], [3, 2], [3, 6], [4, 6], [4, 3]],
    lanternAt: [5, 4],
    enemies: [
      { cls: 'hound', at: [10, 4] }, { cls: 'hound', at: [10, 2] },
      { cls: 'cultist', at: [11, 6] }, { cls: 'wraith', at: [10, 0] },
      { cls: 'hound', at: [1, 4] }, { cls: 'cultist', at: [0, 7] },
      { cls: 'revenant', at: [11, 4] },
    ],
    reinforcements: [
      { round: 3, list: [{ cls: 'hound', at: [11, 1] }, { cls: 'hound', at: [0, 1] }] },
    ],
    par: 5,
  },
  {
    id: 'beacon', name: 'Mission 3 — Light the Beacon', short: 'Light the Beacon',
    objective: 'beacon',
    objectiveText: 'Reach the beacon shrine (east) — or rout its guards.',
    brief: 'The signal beacon on Kestrel Rise can call the tide-fleet, but a Stone Revenant '
      + 'has made the summit its throne. Slip a hero onto the shrine tiles to light it, '
      + 'or do it the slow way and break the guard entirely.',
    map: [
      '....F..##...',
      '.FF.....#SS.',
      '....~~..#SS.',
      '.H..~~......',
      '....BB..F...',
      '.F..~~....H.',
      '....~~..FF..',
      '..E.....#...',
      '....F...F...',
    ],
    heroes: [[1, 4], [0, 2], [0, 6], [1, 7], [1, 5]],
    enemies: [
      { cls: 'revenant', at: [8, 2] }, { cls: 'wraith', at: [10, 4] },
      { cls: 'cultist', at: [9, 5] }, { cls: 'hound', at: [8, 4] },
      { cls: 'hound', at: [8, 7] }, { cls: 'cultist', at: [10, 7] },
      { cls: 'wraith', at: [11, 0] },
    ],
    par: 7,
  },
  {
    id: 'tyrant', name: 'Mission 4 — The Pyre Tyrant', short: 'The Pyre Tyrant',
    objective: 'boss',
    objectiveText: 'Slay Vharok, the Pyre Tyrant.',
    brief: 'Vharok waits in the caldera where the first lantern died, wearing a crown of '
      + 'coals. He slams the ground hard enough to stun and calls hounds from the ash. '
      + 'Spread out, mark him, and bring the light back the hard way.',
    map: [
      '.F...##...F.',
      '....E....E..',
      '..F..HH..F..',
      '....HHHH....',
      '.E..HSSH..E.',
      '....HHHH....',
      '..F..HH..F..',
      '....E....E..',
      '.F...##...F.',
    ],
    heroes: [[1, 4], [0, 2], [0, 6], [1, 7], [2, 4]],
    enemies: [
      { cls: 'tyrant', at: [9, 4] }, { cls: 'cultist', at: [10, 2] },
      { cls: 'cultist', at: [10, 6] }, { cls: 'wraith', at: [11, 4] },
      { cls: 'hound', at: [8, 1] }, { cls: 'hound', at: [8, 7] },
    ],
    par: 8,
  },
];

// Between-mission boons: pick one of three after each victory.
export const BOONS = [
  { id: 'vigor', name: 'Lantern Vigor', icon: 'VIG', desc: 'Every hero gains +6 max HP and heals 6.', apply: 'hp' },
  { id: 'edge', name: 'Sharpened Oaths', icon: 'EDG', desc: 'Every hero deals +2 weapon damage.', apply: 'dmg' },
  { id: 'stride', name: 'Tide Stride', icon: 'STR', desc: 'Every hero gains +1 movement.', apply: 'move' },
  { id: 'aim', name: 'Clear Eyes', icon: 'AIM', desc: 'Every hero gains +8% to hit.', apply: 'hit' },
  { id: 'plate', name: 'Shrine Plate', icon: 'PLT', desc: 'Every hero gains +1 armor.', apply: 'armor' },
  { id: 'secondwind', name: 'Second Wind', icon: 'WND', desc: 'The squad fully heals and fallen heroes return at half HP.', apply: 'heal' },
  { id: 'crit', name: 'Ember Luck', icon: 'LCK', desc: 'Every hero gains +10% critical chance.', apply: 'crit' },
  { id: 'ward', name: 'Standing Ward', icon: 'WRD', desc: 'Every hero starts each mission Warded for 8.', apply: 'ward' },
  { id: 'haste', name: 'Kindled Haste', icon: 'HST', desc: 'Ability cooldowns are 1 round shorter (minimum 1).', apply: 'cd' },
];

export const HOW_TO_PLAY = [
  ['Goal', 'Lead five Wardens through four missions. Each hero has 2 action points (AP) per round: move, attack, use an ability, or Wait — in any order, even move-attack-move.'],
  ['Select & move', 'Click a hero (or Tab to cycle). Blue tiles are reachable; the dotted line previews the path and its movement cost. Click a blue tile to move. Arrow keys / WASD move the cursor, Enter confirms.'],
  ['Attack preview', 'Hover an enemy in range: the panel shows hit %, damage, crit chance and exactly why — cover, high ground, flanking, marks. Click to strike. Survivors in range counterattack, so check that line too.'],
  ['Terrain', 'Charwood gives cover (-25% to be hit by ranged). Lantern Rises give +15% to hit, +1 range, +2 damage. Ruins block sight. Ember vents burn. Shrines mend heroes. Water douses Burning but slows you.'],
  ['Abilities', 'Each hero carries two abilities on cooldowns (keys 1-4 for Attack / Ability / Ability / Wait). Mark with Fen, blast with Mira, ward with Branna, mend with Senn, vanish with Kip — combos win fights.'],
  ['Status', 'Burning ticks at phase start. Stun steals AP. Slow halves movement. Flare-Marked makes a target easy to hit. Wards absorb damage before HP.'],
  ['Enemy phase', 'Press End Turn (Space) when ready. Hounds lunge, cultists hex, wraiths snipe from rises, revenants ward themselves, and the Tyrant slams and summons. Watch the log: every miss says why.'],
  ['Campaign', 'Win a mission to choose a boon for the whole squad, then press on. Fallen heroes return next mission at half HP. Lose the squad — or the Great Lantern — and the ash wins.'],
];
