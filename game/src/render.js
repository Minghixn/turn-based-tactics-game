// Emberfall Wardens — canvas rendering: the battlefield, terrain art, unit figures
// (each class a distinct silhouette drawn in code), range overlays that never hide the
// board, projectiles, particles and floating combat text. HUD panels live in screens.js.

import { BOARD_W, BOARD_H } from './data.js';
import { terrainAt, key, manhattan } from './board.js';
import { statusList } from './combat.js';

export const STAGE_W = 1280;
export const STAGE_H = 720;
export const BOARD_X = 24;
export const BOARD_Y = 76;
export const TILE = 64;
export const PANEL_X = 816;
export const PANEL_W = 440;

export const tileCenter = (x, y) => ({
  x: BOARD_X + x * TILE + TILE / 2,
  y: BOARD_Y + y * TILE + TILE / 2,
});

export function tileAtPixel(px, py) {
  const x = Math.floor((px - BOARD_X) / TILE);
  const y = Math.floor((py - BOARD_Y) / TILE);
  if (x < 0 || y < 0 || x >= BOARD_W || y >= BOARD_H) return null;
  return { x, y };
}

// Small deterministic hash so terrain decoration is stable frame to frame.
function hash2(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function panel(ctx, x, y, w, h, fill = 'rgba(24,20,32,0.92)', stroke = 'rgba(242,193,78,0.35)') {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x, y, w, h, 12);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

export function drawText(ctx, text, x, y, opts = {}) {
  ctx.save();
  ctx.font = `${opts.weight || 600} ${opts.size || 15}px ${opts.font || '"Trebuchet MS", "Segoe UI", sans-serif'}`;
  ctx.textAlign = opts.align || 'left';
  ctx.textBaseline = opts.baseline || 'alphabetic';
  if (opts.shadow !== false) {
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
  }
  ctx.fillStyle = opts.color || '#f3ead8';
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function wrapText(ctx, text, x, y, maxWidth, lineHeight, opts = {}) {
  ctx.save();
  ctx.font = `${opts.weight || 500} ${opts.size || 14}px "Trebuchet MS", "Segoe UI", sans-serif`;
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      drawText(ctx, line, x, cy, opts);
      line = word;
      cy += lineHeight;
    } else {
      line = trial;
    }
  }
  if (line) drawText(ctx, line, x, cy, opts);
  ctx.restore();
  return cy + lineHeight;
}

// ---------------------------------------------------------------- backdrop

export function drawBackdrop(ctx, now) {
  const grad = ctx.createLinearGradient(0, 0, 0, STAGE_H);
  grad.addColorStop(0, '#171226');
  grad.addColorStop(0.55, '#241832');
  grad.addColorStop(1, '#120e1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  // Distant ash hills and a low ember moon.
  ctx.save();
  ctx.fillStyle = 'rgba(255,150,80,0.16)';
  ctx.beginPath();
  ctx.arc(1130, 92, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,190,120,0.5)';
  ctx.beginPath();
  ctx.arc(1130, 92, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(20,14,34,0.85)';
  ctx.beginPath();
  ctx.moveTo(0, 720);
  for (let x = 0; x <= STAGE_W; x += 80) {
    ctx.lineTo(x, 660 - Math.sin(x * 0.008) * 26 - hash2(x, 7) * 18);
  }
  ctx.lineTo(STAGE_W, 720);
  ctx.closePath();
  ctx.fill();
  // Drifting embers.
  for (let i = 0; i < 46; i++) {
    const speed = 0.008 + hash2(i, 3) * 0.02;
    const ex = (hash2(i, 1) * STAGE_W + now * speed * 0.6) % STAGE_W;
    const ey = STAGE_H - ((hash2(i, 2) * STAGE_H + now * speed) % STAGE_H);
    const flicker = 0.35 + 0.65 * Math.abs(Math.sin(now * 0.002 + i * 1.7));
    ctx.fillStyle = `rgba(255,${140 + Math.floor(hash2(i, 4) * 70)},60,${0.5 * flicker})`;
    ctx.beginPath();
    ctx.arc(ex, ey, 1.4 + hash2(i, 5) * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- terrain

const TILE_BASE = {
  '.': ['#4a4157', '#423a4f'],
  F: ['#2e4038', '#283a32'],
  H: ['#6b5a44', '#5f4f3c'],
  '~': ['#1d3a52', '#18324a'],
  '#': ['#3a3548', '#322e40'],
  E: ['#4a2c2c', '#402626'],
  S: ['#5c5240', '#524838'],
  B: ['#5a4632', '#50402e'],
};

function drawTerrainTile(ctx, G, x, y, now) {
  const ch = G.map[y][x];
  const px = BOARD_X + x * TILE;
  const py = BOARD_Y + y * TILE;
  const [c1, c2] = TILE_BASE[ch] || TILE_BASE['.'];
  ctx.fillStyle = (x + y) % 2 === 0 ? c1 : c2;
  ctx.fillRect(px, py, TILE, TILE);

  // Speckle so flat tiles still read as ground.
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const sx = px + 6 + hash2(x, y, i) * (TILE - 12);
    const sy = py + 6 + hash2(x, y, i + 9) * (TILE - 12);
    ctx.fillStyle = hash2(x, y, i + 20) > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.14)';
    ctx.beginPath();
    ctx.arc(sx, sy, 1.6 + hash2(x, y, i + 30) * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const cx = px + TILE / 2;
  const cy = py + TILE / 2;
  if (ch === 'F') drawCharwood(ctx, x, y, px, py);
  else if (ch === 'H') drawRise(ctx, px, py, cx, cy);
  else if (ch === '~') drawWater(ctx, x, y, px, py, now);
  else if (ch === '#') drawRuin(ctx, x, y, px, py);
  else if (ch === 'E') drawEmberVent(ctx, x, y, px, py, cx, cy, now);
  else if (ch === 'S') drawShrineTile(ctx, px, py, cx, cy, now);
  else if (ch === 'B') drawBridge(ctx, px, py);
}

function drawCharwood(ctx, x, y, px, py) {
  for (let i = 0; i < 3; i++) {
    const tx = px + 14 + hash2(x, y, i + 40) * 36;
    const ty = py + 40 + hash2(x, y, i + 50) * 16;
    const h = 30 + hash2(x, y, i + 60) * 14;
    ctx.strokeStyle = '#1c1712';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + (hash2(x, y, i) - 0.5) * 6, ty - h);
    ctx.stroke();
    ctx.lineWidth = 2.4;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(tx, ty - h * 0.62);
      ctx.lineTo(tx + s * 11, ty - h * 0.86);
      ctx.stroke();
    }
    // A few unburnt teal needles cling on — cover you can see.
    ctx.fillStyle = 'rgba(64,140,110,0.85)';
    for (let j = 0; j < 4; j++) {
      const nx = tx + (hash2(x, y, i * 7 + j) - 0.5) * 22;
      const ny = ty - h * (0.55 + hash2(x, y, i * 11 + j) * 0.45);
      ctx.beginPath();
      ctx.arc(nx, ny, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawRise(ctx, px, py, cx, cy) {
  ctx.save();
  ctx.strokeStyle = 'rgba(242,193,78,0.4)';
  ctx.lineWidth = 2;
  for (const r of [24, 16]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy + 8, r, r * 0.42, 0, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a7350';
  ctx.beginPath();
  ctx.moveTo(cx - 20, cy + 14);
  ctx.lineTo(cx, cy - 16);
  ctx.lineTo(cx + 20, cy + 14);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#a8895e';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 16);
  ctx.lineTo(cx + 20, cy + 14);
  ctx.lineTo(cx + 2, cy + 14);
  ctx.closePath();
  ctx.fill();
  // Tiny planted lantern flag: high ground worth holding.
  ctx.strokeStyle = '#2c2118';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 16);
  ctx.lineTo(cx, cy - 30);
  ctx.stroke();
  const glow = ctx.createRadialGradient(cx, cy - 33, 1, cx, cy - 33, 12);
  glow.addColorStop(0, 'rgba(255,214,120,0.95)');
  glow.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy - 33, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd678';
  ctx.fillRect(cx - 3, cy - 37, 6, 8);
  ctx.restore();
}

function drawWater(ctx, x, y, px, py, now) {
  ctx.save();
  ctx.strokeStyle = 'rgba(127,212,255,0.4)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const wy = py + 14 + i * 18 + Math.sin(now * 0.0016 + x + i * 2) * 2;
    ctx.beginPath();
    for (let wx = 0; wx <= TILE; wx += 8) {
      const yy = wy + Math.sin((wx + now * 0.05) * 0.14 + y) * 2.2;
      if (wx === 0) ctx.moveTo(px + wx, yy);
      else ctx.lineTo(px + wx, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawRuin(ctx, x, y, px, py) {
  ctx.save();
  const blocks = [
    [6, 30, 24, 28], [28, 18, 26, 40], [12, 10, 18, 24], [38, 38, 20, 20],
  ];
  blocks.forEach(([bx, by, bw, bh], i) => {
    ctx.fillStyle = i % 2 ? '#554e68' : '#625a78';
    roundRect(ctx, px + bx, py + by, bw, bh, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(px + bx + 3, py + by + 4);
    ctx.lineTo(px + bx + bw - 4, py + by + 4);
    ctx.stroke();
  });
  ctx.strokeStyle = 'rgba(20,16,28,0.7)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(px + 18 + hash2(x, y) * 20, py + 12);
  ctx.lineTo(px + 26 + hash2(x, y, 2) * 16, py + 34);
  ctx.lineTo(px + 20 + hash2(x, y, 3) * 20, py + 56);
  ctx.stroke();
  ctx.restore();
}

function drawEmberVent(ctx, x, y, px, py, cx, cy, now) {
  ctx.save();
  const pulse = 0.65 + 0.35 * Math.sin(now * 0.004 + x * 1.3 + y);
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30);
  glow.addColorStop(0, `rgba(255,120,40,${0.75 * pulse})`);
  glow.addColorStop(0.55, `rgba(200,60,30,${0.35 * pulse})`);
  glow.addColorStop(1, 'rgba(120,30,20,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px, py, TILE, TILE);
  ctx.strokeStyle = '#ff8a3d';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  const cracks = [
    [[-24, 10], [-8, 2], [4, 8], [22, -2]],
    [[-14, -16], [-2, -4], [10, -12], [24, -18]],
    [[-20, 22], [-4, 14], [12, 20]],
  ];
  for (const crack of cracks) {
    ctx.beginPath();
    crack.forEach(([ox, oy], i) => {
      if (i === 0) ctx.moveTo(cx + ox, cy + oy);
      else ctx.lineTo(cx + ox, cy + oy);
    });
    ctx.stroke();
  }
  ctx.restore();
}

function drawShrineTile(ctx, px, py, cx, cy, now) {
  ctx.save();
  const pulse = 0.7 + 0.3 * Math.sin(now * 0.003);
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
  glow.addColorStop(0, `rgba(255,220,140,${0.5 * pulse})`);
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px, py, TILE, TILE);
  ctx.strokeStyle = 'rgba(242,193,78,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 21, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(242,193,78,0.4)';
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + now * 0.0002;
    ctx.fillStyle = '#ffd678';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 21, cy + Math.sin(a) * 21, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBridge(ctx, px, py) {
  ctx.save();
  ctx.fillStyle = '#1d3a52';
  ctx.fillRect(px, py, TILE, TILE);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 ? '#7a5c3a' : '#8a6a44';
    roundRect(ctx, px + 3, py + 4 + i * 12, TILE - 6, 10, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.stroke();
  }
  ctx.fillStyle = '#4a3620';
  ctx.fillRect(px + 2, py, 5, TILE);
  ctx.fillRect(px + TILE - 7, py, 5, TILE);
  ctx.restore();
}

// ---------------------------------------------------------------- overlays

function drawOverlays(ctx, G, now) {
  ctx.save();
  // Movement range: translucent blue with a bright rim, board still readable beneath.
  if (G.moveTiles && G.phase === 'player' && G.selected && G.selected.ap > 0 && G.mode === 'idle') {
    for (const node of G.moveTiles.values()) {
      if (node.x === G.selected.x && node.y === G.selected.y) continue;
      const px = BOARD_X + node.x * TILE;
      const py = BOARD_Y + node.y * TILE;
      ctx.fillStyle = 'rgba(80,160,255,0.20)';
      roundRect(ctx, px + 3, py + 3, TILE - 6, TILE - 6, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,200,255,0.75)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  // Attackable enemies get a red corner bracket; ability area a filled wash.
  if (G.targetTiles) {
    for (const t of G.targetTiles) {
      const px = BOARD_X + t.x * TILE;
      const py = BOARD_Y + t.y * TILE;
      ctx.strokeStyle = 'rgba(255,84,84,0.95)';
      ctx.lineWidth = 3;
      const L = 14;
      const corners = [[px + 3, py + 3, 1, 1], [px + TILE - 3, py + 3, -1, 1], [px + 3, py + TILE - 3, 1, -1], [px + TILE - 3, py + TILE - 3, -1, -1]];
      for (const [cx, cy, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * L, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * L);
        ctx.stroke();
      }
    }
  }
  if (G.areaTiles) {
    for (const t of G.areaTiles) {
      const px = BOARD_X + t.x * TILE;
      const py = BOARD_Y + t.y * TILE;
      ctx.fillStyle = 'rgba(255,110,50,0.38)';
      roundRect(ctx, px + 2, py + 2, TILE - 4, TILE - 4, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,170,90,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  // Hover path preview: dotted route + destination ring + cost badge.
  if (G.hoverPath && G.hoverPath.length) {
    const sel = G.selected;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 7]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    let c = tileCenter(sel.x, sel.y);
    ctx.moveTo(c.x, c.y);
    for (const step of G.hoverPath) {
      c = tileCenter(step.x, step.y);
      ctx.lineTo(c.x, c.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffe9a8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 17 + Math.sin(now * 0.008) * 2, 0, Math.PI * 2);
    ctx.stroke();
    if (G.hoverCost != null) {
      panel(ctx, c.x + 14, c.y - 34, 52, 22, 'rgba(18,24,40,0.92)', 'rgba(140,200,255,0.8)');
      drawText(ctx, 'MOVE ' + G.hoverCost, c.x + 40, c.y - 19, { size: 12, align: 'center', color: '#bfe0ff' });
    }
  }
  // Keyboard cursor.
  if (G.cursor && G.screen === 'battle') {
    const px = BOARD_X + G.cursor.x * TILE;
    const py = BOARD_Y + G.cursor.y * TILE;
    ctx.strokeStyle = 'rgba(255,233,168,0.95)';
    ctx.lineWidth = 2.5;
    roundRect(ctx, px + 1.5, py + 1.5, TILE - 3, TILE - 3, 7);
    ctx.stroke();
  }
  // Hovered tile wash.
  if (G.hoverTile && G.screen === 'battle') {
    const px = BOARD_X + G.hoverTile.x * TILE;
    const py = BOARD_Y + G.hoverTile.y * TILE;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    roundRect(ctx, px + 2, py + 2, TILE - 4, TILE - 4, 8);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- unit figures

const ENEMY_PALETTE = {
  body: '#6e2f47', trim: '#ff5a4d', skin: '#c9a189', dark: '#3a1c30',
};
const HERO_PALETTE = { skin: '#e8b98d', dark: '#241c30' };

function drawFigure(ctx, unit, cx, cy, scale, now) {
  const bob = Math.sin(now * 0.004 + unit.id * 1.9) * 1.6;
  const y = cy + bob;
  const s = scale;
  const enemy = unit.side === 'enemy';
  const body = enemy ? ENEMY_PALETTE.body : unit.color;
  const trim = enemy ? ENEMY_PALETTE.trim : '#fff3d6';
  const skin = enemy ? ENEMY_PALETTE.skin : HERO_PALETTE.skin;
  const dark = enemy ? ENEMY_PALETTE.dark : HERO_PALETTE.dark;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cloak = (w, h, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx - w, y + h);
    ctx.quadraticCurveTo(cx - w * 0.7, y - h * 0.55, cx, y - h);
    ctx.quadraticCurveTo(cx + w * 0.7, y - h * 0.55, cx + w, y + h);
    ctx.quadraticCurveTo(cx, y + h * 0.72, cx - w, y + h);
    ctx.fill();
  };
  const head = (r, color = skin) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, y - 15 * s, r, 0, Math.PI * 2);
    ctx.fill();
  };

  switch (unit.silhouette) {
    case 'shield-knight': {
      cloak(15 * s, 20 * s, dark);
      ctx.fillStyle = body;
      roundRect(ctx, cx - 10 * s, y - 12 * s, 20 * s, 26 * s, 6 * s);
      ctx.fill();
      head(7.5 * s);
      ctx.fillStyle = '#c8ccd8'; // helm
      ctx.beginPath();
      ctx.arc(cx, y - 16.5 * s, 8 * s, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(cx - 8 * s, y - 17 * s, 16 * s, 3 * s);
      ctx.fillStyle = trim; // plume
      ctx.beginPath();
      ctx.ellipse(cx, y - 25 * s, 3 * s, 6 * s, 0.4, 0, Math.PI * 2);
      ctx.fill();
      // Tower shield with lantern sigil.
      ctx.fillStyle = '#8a6a2f';
      ctx.beginPath();
      ctx.moveTo(cx + 6 * s, y - 8 * s);
      ctx.lineTo(cx + 20 * s, y - 8 * s);
      ctx.lineTo(cx + 20 * s, y + 8 * s);
      ctx.quadraticCurveTo(cx + 13 * s, y + 18 * s, cx + 6 * s, y + 8 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 2 * s;
      ctx.stroke();
      ctx.fillStyle = '#ffd678';
      ctx.fillRect(cx + 10.5 * s, y - 3 * s, 5 * s, 8 * s);
      // Sword.
      ctx.strokeStyle = '#e8ecf4';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 12 * s, y + 2 * s);
      ctx.lineTo(cx - 20 * s, y - 14 * s);
      ctx.stroke();
      break;
    }
    case 'hooded-archer': {
      cloak(13 * s, 20 * s, '#24402e');
      ctx.fillStyle = body;
      roundRect(ctx, cx - 8 * s, y - 10 * s, 16 * s, 24 * s, 6 * s);
      ctx.fill();
      head(7 * s);
      ctx.fillStyle = '#2e5a3a'; // hood
      ctx.beginPath();
      ctx.arc(cx, y - 16 * s, 9 * s, Math.PI * 0.95, Math.PI * 2.05);
      ctx.quadraticCurveTo(cx, y - 8 * s, cx - 9 * s, y - 15 * s);
      ctx.fill();
      // Bow, big and readable.
      ctx.strokeStyle = '#a8763e';
      ctx.lineWidth = 3.2 * s;
      ctx.beginPath();
      ctx.arc(cx + 13 * s, y - 2 * s, 16 * s, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.2 * s;
      const bx = cx + 13 * s + Math.cos(Math.PI * 0.42) * 16 * s;
      ctx.beginPath();
      ctx.moveTo(bx, y - 2 * s - Math.sin(Math.PI * 0.42) * 16 * s);
      ctx.lineTo(bx, y - 2 * s + Math.sin(Math.PI * 0.42) * 16 * s);
      ctx.stroke();
      ctx.strokeStyle = '#e8d9a0';
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 2 * s, y - 2 * s);
      ctx.lineTo(bx + 4 * s, y - 2 * s);
      ctx.stroke();
      break;
    }
    case 'hat-mage': {
      cloak(14 * s, 21 * s, '#5a2c1e');
      ctx.fillStyle = body;
      roundRect(ctx, cx - 9 * s, y - 10 * s, 18 * s, 25 * s, 6 * s);
      ctx.fill();
      head(7 * s);
      ctx.fillStyle = '#3a2438'; // wide hat
      ctx.beginPath();
      ctx.ellipse(cx, y - 20 * s, 15 * s, 4.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - 8 * s, y - 20 * s);
      ctx.quadraticCurveTo(cx - 2 * s, y - 38 * s, cx + 7 * s, y - 40 * s);
      ctx.quadraticCurveTo(cx + 6 * s, y - 28 * s, cx + 8 * s, y - 20 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff7a4d';
      ctx.fillRect(cx - 8 * s, y - 23 * s, 16 * s, 3 * s);
      // Staff with ember orb.
      ctx.strokeStyle = '#6a4a2a';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 14 * s, y + 14 * s);
      ctx.lineTo(cx + 17 * s, y - 22 * s);
      ctx.stroke();
      const pulse = 0.8 + 0.2 * Math.sin(now * 0.006 + unit.id);
      const glow = ctx.createRadialGradient(cx + 17 * s, y - 27 * s, 1, cx + 17 * s, y - 27 * s, 13 * s);
      glow.addColorStop(0, `rgba(255,190,110,${0.95 * pulse})`);
      glow.addColorStop(1, 'rgba(255,100,40,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx + 17 * s, y - 27 * s, 13 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb35c';
      ctx.beginPath();
      ctx.arc(cx + 17 * s, y - 27 * s, 5 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'tide-healer': {
      cloak(13 * s, 20 * s, '#1e3a4a');
      ctx.fillStyle = body;
      roundRect(ctx, cx - 9 * s, y - 10 * s, 18 * s, 25 * s, 7 * s);
      ctx.fill();
      head(7 * s);
      ctx.strokeStyle = '#bfeaff'; // tide circlet
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.arc(cx, y - 17 * s, 8 * s, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.fillStyle = '#5fc7e8';
      ctx.beginPath();
      ctx.arc(cx, y - 24 * s, 3 * s, 0, Math.PI * 2);
      ctx.fill();
      // Wave sceptre.
      ctx.strokeStyle = '#3a6a8a';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 13 * s, y + 14 * s);
      ctx.lineTo(cx + 15 * s, y - 16 * s);
      ctx.stroke();
      ctx.strokeStyle = '#8fe0ff';
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.arc(cx + 15 * s, y - 21 * s, 6 * s, Math.PI * 0.2, Math.PI * 1.7);
      ctx.stroke();
      ctx.fillStyle = '#dff6ff';
      ctx.beginPath();
      ctx.arc(cx + 15 * s, y - 21 * s, 3 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'twin-dagger': {
      cloak(12 * s, 19 * s, '#33244a');
      ctx.fillStyle = body;
      roundRect(ctx, cx - 8 * s, y - 10 * s, 16 * s, 24 * s, 6 * s);
      ctx.fill();
      head(7 * s);
      ctx.fillStyle = '#241832'; // mask + hood peak
      ctx.beginPath();
      ctx.arc(cx, y - 16 * s, 8.5 * s, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(cx - 7 * s, y - 15 * s, 14 * s, 5 * s);
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(cx - 5 * s, y - 14.5 * s, 3.4 * s, 2 * s);
      ctx.fillRect(cx + 1.6 * s, y - 14.5 * s, 3.4 * s, 2 * s);
      for (const sideSign of [-1, 1]) {
        ctx.strokeStyle = '#e8ecf4';
        ctx.lineWidth = 2.8 * s;
        ctx.beginPath();
        ctx.moveTo(cx + sideSign * 11 * s, y + 4 * s);
        ctx.lineTo(cx + sideSign * 19 * s, y - 8 * s);
        ctx.stroke();
        ctx.strokeStyle = '#c9a7ff';
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.moveTo(cx + sideSign * 9 * s, y + 7 * s);
        ctx.lineTo(cx + sideSign * 12 * s, y + 2 * s);
        ctx.stroke();
      }
      break;
    }
    case 'hound': {
      ctx.fillStyle = dark;
      ctx.beginPath(); // body
      ctx.ellipse(cx, y + 4 * s, 17 * s, 9 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(cx - 2 * s, y + 1 * s, 15 * s, 8 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // Head with ember eyes and fangs.
      ctx.fillStyle = '#5a2c3a';
      ctx.beginPath();
      ctx.ellipse(cx + 15 * s, y - 4 * s, 9 * s, 7 * s, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath(); // ears
      ctx.moveTo(cx + 8 * s, y - 9 * s);
      ctx.lineTo(cx + 10 * s, y - 18 * s);
      ctx.lineTo(cx + 14 * s, y - 10 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffb35c';
      ctx.beginPath();
      ctx.arc(cx + 17 * s, y - 6 * s, 2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff3d6';
      for (const fx of [18, 22]) {
        ctx.beginPath();
        ctx.moveTo(cx + fx * s, y + 1 * s);
        ctx.lineTo(cx + (fx + 1.6) * s, y + 6 * s);
        ctx.lineTo(cx + (fx + 3) * s, y + 1 * s);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = dark; // legs + tail
      ctx.lineWidth = 4 * s;
      for (const lx of [-12, -4, 7, 13]) {
        ctx.beginPath();
        ctx.moveTo(cx + lx * s, y + 9 * s);
        ctx.lineTo(cx + lx * s, y + 18 * s);
        ctx.stroke();
      }
      ctx.lineWidth = 3.4 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 16 * s, y);
      ctx.quadraticCurveTo(cx - 26 * s, y - 8 * s, cx - 23 * s, y - 16 * s);
      ctx.stroke();
      ctx.fillStyle = '#ff7a33'; // ember tip
      ctx.beginPath();
      ctx.arc(cx - 23 * s, y - 17 * s, 3.4 * s, 0, Math.PI * 2);
      ctx.fill();
      // Cracks of fire along the flank.
      ctx.strokeStyle = 'rgba(255,122,51,0.9)';
      ctx.lineWidth = 1.8 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 10 * s, y);
      ctx.lineTo(cx - 2 * s, y + 4 * s);
      ctx.lineTo(cx + 5 * s, y - 1 * s);
      ctx.stroke();
      break;
    }
    case 'cultist': {
      cloak(14 * s, 21 * s, '#38182a');
      ctx.fillStyle = body;
      roundRect(ctx, cx - 9 * s, y - 10 * s, 18 * s, 25 * s, 6 * s);
      ctx.fill();
      head(7 * s, '#d8b49a');
      ctx.fillStyle = '#4a1e30'; // deep hood
      ctx.beginPath();
      ctx.arc(cx, y - 15 * s, 10 * s, Math.PI * 0.9, Math.PI * 2.1);
      ctx.quadraticCurveTo(cx, y - 6 * s, cx - 10 * s, y - 14 * s);
      ctx.fill();
      ctx.fillStyle = '#ffb35c'; // glowing eyes in the hood shadow
      ctx.beginPath();
      ctx.arc(cx - 3 * s, y - 14 * s, 1.7 * s, 0, Math.PI * 2);
      ctx.arc(cx + 3 * s, y - 14 * s, 1.7 * s, 0, Math.PI * 2);
      ctx.fill();
      // Hex brand: a burning sigil staff.
      ctx.strokeStyle = '#3a2a1e';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 14 * s, y + 14 * s);
      ctx.lineTo(cx + 16 * s, y - 18 * s);
      ctx.stroke();
      ctx.strokeStyle = '#ff5a4d';
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.arc(cx + 16 * s, y - 24 * s, 6 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 16 * s, y - 30 * s);
      ctx.lineTo(cx + 16 * s, y - 18 * s);
      ctx.moveTo(cx + 10 * s, y - 24 * s);
      ctx.lineTo(cx + 22 * s, y - 24 * s);
      ctx.stroke();
      break;
    }
    case 'wraith': {
      ctx.globalAlpha = 0.92;
      cloak(13 * s, 22 * s, 'rgba(70,80,120,0.85)');
      ctx.fillStyle = 'rgba(120,140,190,0.9)';
      roundRect(ctx, cx - 8 * s, y - 10 * s, 16 * s, 24 * s, 6 * s);
      ctx.fill();
      head(7 * s, '#dfe8f4');
      ctx.fillStyle = '#2c3550';
      ctx.beginPath();
      ctx.arc(cx, y - 16 * s, 9 * s, Math.PI * 0.95, Math.PI * 2.05);
      ctx.quadraticCurveTo(cx, y - 8 * s, cx - 9 * s, y - 15 * s);
      ctx.fill();
      ctx.fillStyle = '#8fe0ff';
      ctx.beginPath();
      ctx.arc(cx - 3 * s, y - 14 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.arc(cx + 3 * s, y - 14 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#aab8d8';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.arc(cx + 13 * s, y - 2 * s, 16 * s, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'golem': {
      ctx.fillStyle = '#4a4458';
      roundRect(ctx, cx - 15 * s, y - 14 * s, 30 * s, 32 * s, 7 * s);
      ctx.fill();
      ctx.fillStyle = '#5d5670';
      roundRect(ctx, cx - 12 * s, y - 12 * s, 24 * s, 14 * s, 5 * s);
      ctx.fill();
      ctx.fillStyle = '#3a3548'; // head block
      roundRect(ctx, cx - 8 * s, y - 27 * s, 16 * s, 14 * s, 4 * s);
      ctx.fill();
      ctx.fillStyle = '#ffb35c'; // ember eyes
      ctx.fillRect(cx - 5.5 * s, y - 21 * s, 3.6 * s, 2.6 * s);
      ctx.fillRect(cx + 1.9 * s, y - 21 * s, 3.6 * s, 2.6 * s);
      ctx.fillStyle = '#554e68'; // massive arms
      roundRect(ctx, cx - 23 * s, y - 10 * s, 9 * s, 26 * s, 4 * s);
      ctx.fill();
      roundRect(ctx, cx + 14 * s, y - 10 * s, 9 * s, 26 * s, 4 * s);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,122,51,0.85)'; // glowing seams
      ctx.lineWidth = 1.8 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 8 * s, y - 4 * s);
      ctx.lineTo(cx, y + 4 * s);
      ctx.lineTo(cx + 7 * s, y - 2 * s);
      ctx.moveTo(cx, y + 4 * s);
      ctx.lineTo(cx - 2 * s, y + 14 * s);
      ctx.stroke();
      break;
    }
    case 'tyrant': {
      cloak(19 * s, 24 * s, '#2c1020');
      ctx.fillStyle = '#5a1e2e';
      roundRect(ctx, cx - 13 * s, y - 14 * s, 26 * s, 32 * s, 7 * s);
      ctx.fill();
      ctx.fillStyle = '#3a3548'; // pauldrons
      ctx.beginPath();
      ctx.arc(cx - 15 * s, y - 11 * s, 8 * s, 0, Math.PI * 2);
      ctx.arc(cx + 15 * s, y - 11 * s, 8 * s, 0, Math.PI * 2);
      ctx.fill();
      head(8 * s, '#d8a583');
      // Crown of coals.
      ctx.fillStyle = '#2c2118';
      ctx.beginPath();
      ctx.moveTo(cx - 9 * s, y - 20 * s);
      for (let i = 0; i <= 4; i++) {
        ctx.lineTo(cx + (-9 + i * 4.5) * s, y - (i % 2 ? 27 : 31) * s);
      }
      ctx.lineTo(cx + 9 * s, y - 20 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff7a33';
      for (const ox of [-6, 0, 6]) {
        ctx.beginPath();
        ctx.arc(cx + ox * s, y - 24 * s, 2.4 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffb35c'; // burning eyes
      ctx.beginPath();
      ctx.arc(cx - 3.4 * s, y - 15 * s, 2 * s, 0, Math.PI * 2);
      ctx.arc(cx + 3.4 * s, y - 15 * s, 2 * s, 0, Math.PI * 2);
      ctx.fill();
      // Pyrebrand: a greatsword wreathed in flame.
      ctx.strokeStyle = '#e8ecf4';
      ctx.lineWidth = 4.4 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 16 * s, y + 8 * s);
      ctx.lineTo(cx + 26 * s, y - 24 * s);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,122,51,0.85)';
      ctx.lineWidth = 2.2 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 19 * s, y + 2 * s);
      ctx.quadraticCurveTo(cx + 28 * s, y - 10 * s, cx + 26 * s, y - 24 * s);
      ctx.stroke();
      break;
    }
    case 'lantern': {
      const pulse = 0.85 + 0.15 * Math.sin(now * 0.005);
      const glow = ctx.createRadialGradient(cx, y - 8 * s, 2, cx, y - 8 * s, 40 * s);
      glow.addColorStop(0, `rgba(255,224,150,${0.8 * pulse})`);
      glow.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, y - 8 * s, 40 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4a3620'; // stone plinth
      roundRect(ctx, cx - 13 * s, y + 8 * s, 26 * s, 10 * s, 3 * s);
      ctx.fill();
      ctx.strokeStyle = '#8a6a2f';
      ctx.lineWidth = 3 * s;
      roundRect(ctx, cx - 10 * s, y - 24 * s, 20 * s, 32 * s, 5 * s);
      ctx.stroke();
      ctx.fillStyle = `rgba(255,214,120,${0.9 * pulse})`;
      roundRect(ctx, cx - 7 * s, y - 21 * s, 14 * s, 26 * s, 4 * s);
      ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath();
      ctx.ellipse(cx, y - 8 * s, 4 * s, 8 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8a6a2f'; // cap
      ctx.beginPath();
      ctx.moveTo(cx - 13 * s, y - 24 * s);
      ctx.lineTo(cx, y - 34 * s);
      ctx.lineTo(cx + 13 * s, y - 24 * s);
      ctx.closePath();
      ctx.fill();
      break;
    }
    default: {
      cloak(13 * s, 20 * s, dark);
      head(7 * s);
    }
  }
  ctx.restore();
}

function drawUnit(ctx, G, unit, now) {
  const c = tileCenter(unit.rx, unit.ry);
  const isBoss = unit.cls === 'tyrant';
  const scale = isBoss ? 1.3 : unit.cls === 'revenant' ? 1.2 : unit.cls === 'lantern' ? 1.12 : 1.12;
  ctx.save();
  if (unit.flashUntil && now < unit.flashUntil) {
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now * 0.09);
  }
  // Ground shadow + team ring.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 21, 19 * scale, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const ringColor = unit.side === 'hero' ? unit.color : unit.side === 'objective' ? '#ffd678' : '#ff5a4d';
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = G.selected === unit ? 3.6 : 2.4;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 21, 20 * scale, 7, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (G.selected === unit) {
    ctx.strokeStyle = `rgba(255,233,168,${0.6 + 0.4 * Math.sin(now * 0.008)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 21, 25, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Bouncing chevron over the selected hero.
    const cy = c.y - 52 + Math.sin(now * 0.008) * 3;
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.moveTo(c.x - 8, cy);
    ctx.lineTo(c.x + 8, cy);
    ctx.lineTo(c.x, cy + 10);
    ctx.closePath();
    ctx.fill();
  }
  const spent = unit.side === 'hero' && G.phase === 'player' && unit.ap <= 0;
  if (spent) ctx.globalAlpha *= 0.55;
  drawFigure(ctx, unit, c.x, c.y + 2, scale, now);
  ctx.restore();

  // HP bar with ward overlay + numeric HP (readable at screenshot scale).
  const bw = 46;
  const bx = c.x - bw / 2;
  const by = c.y + 27;
  ctx.save();
  roundRect(ctx, bx - 1, by - 1, bw + 2, 9, 4);
  ctx.fillStyle = 'rgba(10,8,18,0.85)';
  ctx.fill();
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = unit.side === 'enemy' ? '#e8483f' : frac > 0.5 ? '#58c96b' : frac > 0.25 ? '#f2c14e' : '#e8483f';
  if (frac > 0) {
    roundRect(ctx, bx, by, bw * frac, 7, 3);
    ctx.fill();
  }
  if (unit.shield > 0) {
    ctx.fillStyle = 'rgba(159,232,201,0.9)';
    const sw = Math.min(bw, (unit.shield / unit.maxHp) * bw);
    roundRect(ctx, bx, by, sw, 3, 2);
    ctx.fill();
  }
  drawText(ctx, `${unit.hp}`, c.x, by + 7, { size: 10.5, align: 'center', weight: 800, color: '#ffffff' });
  // AP pips for heroes during the player phase.
  if (unit.side === 'hero') {
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i < unit.ap ? '#ffd94d' : 'rgba(255,255,255,0.22)';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(bx + 5 + i * 11, by - 7, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  // Status chips above the head.
  const statuses = statusList(unit);
  statuses.forEach((st, i) => {
    const chipW = 34;
    const chipX = c.x - (statuses.length * chipW) / 2 + i * chipW;
    const chipY = c.y - 46;
    roundRect(ctx, chipX, chipY, chipW - 3, 15, 4);
    ctx.fillStyle = 'rgba(14,10,24,0.88)';
    ctx.fill();
    ctx.strokeStyle = st.color;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawText(ctx, st.label, chipX + (chipW - 3) / 2, chipY + 11.5, { size: 9.5, align: 'center', weight: 800, color: st.color });
  });
  ctx.restore();
}

// ---------------------------------------------------------------- board + effects

export function drawBoard(ctx, G, now) {
  ctx.save();
  if (G.shakeUntil && now < G.shakeUntil) {
    const mag = 5 * ((G.shakeUntil - now) / 350);
    ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
  }
  // Board frame.
  panel(ctx, BOARD_X - 8, BOARD_Y - 8, BOARD_W * TILE + 16, BOARD_H * TILE + 16, 'rgba(16,12,26,0.95)', 'rgba(242,193,78,0.5)');
  for (let y = 0; y < BOARD_H; y++) {
    for (let x = 0; x < BOARD_W; x++) drawTerrainTile(ctx, G, x, y, now);
  }
  // Grid lines.
  ctx.strokeStyle = 'rgba(10,8,18,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= BOARD_W; x++) {
    ctx.moveTo(BOARD_X + x * TILE, BOARD_Y);
    ctx.lineTo(BOARD_X + x * TILE, BOARD_Y + BOARD_H * TILE);
  }
  for (let y = 0; y <= BOARD_H; y++) {
    ctx.moveTo(BOARD_X, BOARD_Y + y * TILE);
    ctx.lineTo(BOARD_X + BOARD_W * TILE, BOARD_Y + y * TILE);
  }
  ctx.stroke();
  // Beacon objective marker.
  if (G.mission.objective === 'beacon') {
    for (let y = 0; y < BOARD_H; y++) {
      for (let x = 0; x < BOARD_W; x++) {
        if (G.map[y][x] === 'S') {
          const c = tileCenter(x, y);
          drawText(ctx, 'BEACON', c.x, c.y - 26, { size: 11, align: 'center', weight: 800, color: '#ffe9a8' });
        }
      }
    }
  }
  drawOverlays(ctx, G, now);
  const sorted = [...G.units].filter((u) => u.alive).sort((a, b) => a.ry - b.ry);
  for (const unit of sorted) drawUnit(ctx, G, unit, now);
  drawEffects(ctx, G, now);
  ctx.restore();
}

function drawEffects(ctx, G, now) {
  ctx.save();
  // Projectiles: arrows, hex bolts, tide motes — simple glowing streaks with trails.
  for (const p of G.projectiles) {
    const t = Math.min(1, (now - p.start) / p.dur);
    const x = p.x0 + (p.x1 - p.x0) * t;
    const y = p.y0 + (p.y1 - p.y0) * t - Math.sin(t * Math.PI) * p.arc;
    const tailT = Math.max(0, t - 0.14);
    const tx = p.x0 + (p.x1 - p.x0) * tailT;
    const ty = p.y0 + (p.y1 - p.y0) * tailT - Math.sin(tailT * Math.PI) * p.arc;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Particles (embers, sparks, heal motes, ash).
  for (const pt of G.particles) {
    const age = (now - pt.start) / pt.life;
    if (age < 0 || age > 1) continue;
    const x = pt.x + pt.vx * age * pt.life * 0.06;
    const y = pt.y + pt.vy * age * pt.life * 0.06 + pt.grav * age * age * 30;
    ctx.globalAlpha = 1 - age;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(x, y, pt.r * (1 - age * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Expanding rings (blasts, wards, deaths).
  for (const ring of G.rings) {
    const age = (now - ring.start) / ring.life;
    if (age < 0 || age > 1) continue;
    ctx.globalAlpha = (1 - age) * 0.9;
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 4 * (1 - age) + 1;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.r0 + age * ring.r1, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Floating combat text.
  for (const f of G.floaters) {
    const age = (now - f.start) / f.life;
    if (age < 0 || age > 1) continue;
    const y = f.y - age * 44;
    ctx.globalAlpha = age < 0.75 ? 1 : 1 - (age - 0.75) / 0.25;
    drawText(ctx, f.text, f.x, y, { size: f.size || 19, align: 'center', weight: 900, color: f.color });
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// Phase banner across the board ("YOUR TURN", "ASH PHASE", "ROUND 3"...).
export function drawBanner(ctx, G, now) {
  if (!G.banner || now > G.banner.until) return;
  const remain = G.banner.until - now;
  const alpha = Math.min(1, remain / 350, (now - G.banner.start) / 180 + 0.2);
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  const cx = BOARD_X + (BOARD_W * TILE) / 2;
  const cy = BOARD_Y + (BOARD_H * TILE) / 2 - 40;
  const grad = ctx.createLinearGradient(cx - 340, 0, cx + 340, 0);
  grad.addColorStop(0, 'rgba(18,12,30,0)');
  grad.addColorStop(0.18, 'rgba(18,12,30,0.92)');
  grad.addColorStop(0.82, 'rgba(18,12,30,0.92)');
  grad.addColorStop(1, 'rgba(18,12,30,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(cx - 340, cy - 52, 680, 104);
  ctx.fillStyle = G.banner.color || '#f2c14e';
  ctx.fillRect(cx - 240, cy - 52, 480, 2);
  ctx.fillRect(cx - 240, cy + 50, 480, 2);
  drawText(ctx, G.banner.text, cx, cy + 8, { size: 42, align: 'center', weight: 900, color: G.banner.color || '#ffe9a8', font: 'Georgia, "Times New Roman", serif' });
  if (G.banner.sub) drawText(ctx, G.banner.sub, cx, cy + 36, { size: 16, align: 'center', color: '#d8cdb4' });
  ctx.restore();
}

export { terrainAt, key, manhattan };
