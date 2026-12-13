// Emberfall Wardens — every screen and HUD panel drawn on the canvas: title + mission
// select, briefing, the battle HUD (turn order, unit card, action buttons, attack
// preview, combat log), help overlay, boon choice and victory/defeat reports.
// Buttons register themselves into G.buttons each frame for main.js to hit-test.

import { MISSIONS, CLASSES, ABILITIES, HOW_TO_PLAY, STATUS } from './data.js';
import { terrainAt } from './board.js';
import { statusList, effectiveArmor, effectiveMove } from './combat.js';
import {
  STAGE_W, STAGE_H, BOARD_X, BOARD_Y, TILE, PANEL_X, PANEL_W,
  panel, roundRect, drawText, wrapText, drawBackdrop,
} from './render.js';
import { BOARD_W, BOARD_H } from './data.js';

export function drawButton(ctx, G, btn, now) {
  G.buttons.push(btn);
  const hovered = G.mouse.x >= btn.x && G.mouse.x <= btn.x + btn.w && G.mouse.y >= btn.y && G.mouse.y <= btn.y + btn.h;
  if (hovered && !btn.disabled) G.hoverButton = btn;
  ctx.save();
  const active = btn.active;
  roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 10);
  const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
  if (btn.disabled) {
    grad.addColorStop(0, 'rgba(52,46,66,0.85)');
    grad.addColorStop(1, 'rgba(38,34,50,0.85)');
  } else if (active) {
    grad.addColorStop(0, '#8a5a1e');
    grad.addColorStop(1, '#6a4212');
  } else if (btn.primary) {
    grad.addColorStop(0, hovered ? '#c9862e' : '#a86e24');
    grad.addColorStop(1, hovered ? '#8a5516' : '#74460f');
  } else {
    grad.addColorStop(0, hovered ? 'rgba(84,70,110,0.95)' : 'rgba(58,48,80,0.95)');
    grad.addColorStop(1, hovered ? 'rgba(64,52,88,0.95)' : 'rgba(44,36,62,0.95)');
  }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = btn.disabled ? 'rgba(255,255,255,0.12)' : active ? '#ffd94d' : 'rgba(242,193,78,0.55)';
  ctx.lineWidth = active ? 2.4 : 1.4;
  ctx.stroke();
  const labelColor = btn.disabled ? '#8a8296' : '#fff6e0';
  drawText(ctx, btn.label, btn.x + btn.w / 2, btn.y + (btn.sub ? btn.h / 2 - 2 : btn.h / 2 + 6), {
    size: btn.labelSize || 16, align: 'center', weight: 800, color: labelColor,
  });
  if (btn.sub) {
    drawText(ctx, btn.sub, btn.x + btn.w / 2, btn.y + btn.h / 2 + 17, {
      size: 11.5, align: 'center', weight: 600, color: btn.disabled ? '#6e6680' : '#e8d9b0',
    });
  }
  if (btn.keyHint) {
    drawText(ctx, btn.keyHint, btn.x + 9, btn.y + 16, { size: 11, weight: 800, color: 'rgba(255,233,168,0.75)' });
  }
  ctx.restore();
  return hovered;
}

function portrait(ctx, unit, x, y, r, opts = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, 2, x, y, r);
  const base = unit.side === 'enemy' ? '#5a2438' : unit.color || '#f2c14e';
  grad.addColorStop(0, base);
  grad.addColorStop(1, '#1c1628');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = opts.ring || (unit.alive ? 'rgba(255,233,168,0.8)' : 'rgba(255,255,255,0.2)');
  ctx.lineWidth = opts.ringWidth || 1.8;
  ctx.stroke();
  const initials = unit.name.split(' ').map((w) => w[0]).slice(0, 2).join('');
  drawText(ctx, unit.alive ? initials : '✕', x, y + r * 0.36, {
    size: r * 0.85, align: 'center', weight: 900, color: unit.alive ? '#fff6e0' : '#e8483f',
  });
  if (opts.hpBar && unit.alive) {
    const bw = r * 2;
    roundRect(ctx, x - r, y + r + 3, bw, 5, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fill();
    ctx.fillStyle = unit.side === 'enemy' ? '#e8483f' : '#58c96b';
    roundRect(ctx, x - r, y + r + 3, bw * Math.max(0, unit.hp / unit.maxHp), 5, 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- battle HUD

export function drawTopBar(ctx, G, now) {
  panel(ctx, 16, 8, STAGE_W - 32, 60, 'rgba(20,16,34,0.94)');
  drawText(ctx, 'EMBERFALL WARDENS', 32, 33, { size: 17, weight: 900, color: '#ffd678', font: 'Georgia, serif' });
  drawText(ctx, G.mission.name, 32, 55, { size: 13.5, weight: 700, color: '#d8cdb4' });

  // Turn order strip: the squad (with AP state), then the ash host.
  const heroes = G.units.filter((u) => u.side === 'hero');
  const enemies = G.units.filter((u) => u.side === 'enemy');
  drawText(ctx, 'TURN ORDER', 330, 20, { size: 10.5, weight: 800, color: '#a89cc0' });
  let x = 428;
  heroes.forEach((u) => {
    const active = G.selected === u;
    const spent = u.alive && G.phase === 'player' && u.ap <= 0;
    portrait(ctx, u, x, 42, 15, {
      hpBar: true,
      ring: active ? '#ffd94d' : spent ? 'rgba(255,255,255,0.25)' : undefined,
      ringWidth: active ? 3 : 1.8,
    });
    if (u.alive && G.phase === 'player' && u.ap > 0) {
      drawText(ctx, u.ap + ' AP', x, 20, { size: 9.5, align: 'center', weight: 800, color: '#ffd94d' });
    }
    x += 38;
  });
  drawText(ctx, 'VS', x + 2, 48, { size: 13, weight: 900, color: '#ff8a7a' });
  x += 32;
  enemies.slice(0, 8).forEach((u) => {
    portrait(ctx, u, x, 42, 13, { hpBar: true });
    x += 33;
  });
  if (enemies.length > 8) drawText(ctx, '+' + (enemies.length - 8), x, 48, { size: 13, weight: 800, color: '#ff8a7a' });

  // Round + phase badge.
  const phaseText = G.phase === 'player' ? 'YOUR TURN' : G.phase === 'enemy' ? 'ASH PHASE' : 'RESOLVING';
  const phaseColor = G.phase === 'player' ? '#58c96b' : '#e8483f';
  panel(ctx, 1010, 16, 150, 44, 'rgba(14,10,24,0.9)', phaseColor);
  drawText(ctx, 'ROUND ' + G.round, 1085, 34, { size: 12, align: 'center', weight: 800, color: '#a89cc0' });
  drawText(ctx, phaseText, 1085, 54, { size: 16, align: 'center', weight: 900, color: phaseColor });

  drawButton(ctx, G, { id: 'help', x: 1172, y: 16, w: 40, h: 44, label: '?', labelSize: 20 }, now);
  drawButton(ctx, G, { id: 'mute', x: 1218, y: 16, w: 40, h: 44, label: G.muted ? '✕' : '♪', labelSize: 18 }, now);
}

function drawUnitCard(ctx, G, unit, x, y, w) {
  const h = 148;
  panel(ctx, x, y, w, h, 'rgba(22,18,36,0.94)', unit.side === 'enemy' ? 'rgba(255,90,77,0.55)' : 'rgba(242,193,78,0.5)');
  portrait(ctx, unit, x + 42, y + 44, 30, {});
  drawText(ctx, unit.name, x + 86, y + 32, { size: 20, weight: 900, color: '#fff6e0' });
  const cls = CLASSES[unit.cls];
  drawText(ctx, (unit.title ? unit.title + ' · ' : '') + cls.name, x + 86, y + 53, { size: 13, weight: 700, color: unit.side === 'enemy' ? '#ff9a8a' : unit.color || '#ffd678' });
  // HP bar.
  const bw = w - 102;
  roundRect(ctx, x + 86, y + 62, bw, 16, 5);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fill();
  const frac = Math.max(0, unit.hp / unit.maxHp);
  const grad = ctx.createLinearGradient(x + 86, 0, x + 86 + bw, 0);
  grad.addColorStop(0, unit.side === 'enemy' ? '#c93a30' : '#3f9e52');
  grad.addColorStop(1, unit.side === 'enemy' ? '#e8483f' : '#58c96b');
  ctx.fillStyle = grad;
  if (frac > 0) {
    roundRect(ctx, x + 86, y + 62, bw * frac, 16, 5);
    ctx.fill();
  }
  drawText(ctx, `HP ${unit.hp} / ${unit.maxHp}${unit.shield > 0 ? '   WARD ' + unit.shield : ''}`, x + 86 + bw / 2, y + 75, {
    size: 12.5, align: 'center', weight: 900, color: '#ffffff',
  });
  // Stat row.
  const stats = [
    ['MOV', effectiveMove(unit)], ['DMG', unit.dmg], ['HIT', unit.hit + '%'],
    ['ARM', effectiveArmor(unit)], ['CRIT', unit.crit + '%'],
    ['RNG', unit.range[0] === unit.range[1] ? unit.range[1] : unit.range[0] + '–' + unit.range[1]],
  ];
  const sw = w / stats.length;
  stats.forEach(([label, value], i) => {
    const sx = x + sw * i + sw / 2;
    drawText(ctx, label, sx, y + 100, { size: 10.5, align: 'center', weight: 800, color: '#a89cc0' });
    drawText(ctx, String(value), sx, y + 120, { size: 17, align: 'center', weight: 900, color: '#f3ead8' });
  });
  drawText(ctx, unit.weapon, x + 16, y + h - 10, { size: 12.5, weight: 700, color: '#d8cdb4' });
  const statuses = statusList(unit);
  if (statuses.length) {
    drawText(ctx, statuses.map((s) => s.name).join(' · '), x + w - 16, y + h - 10, {
      size: 12, align: 'right', weight: 800, color: '#ffd94d',
    });
  } else if (unit.side === 'hero') {
    drawText(ctx, 'AP ' + '●'.repeat(unit.ap) + '○'.repeat(Math.max(0, 2 - unit.ap)), x + w - 16, y + h - 10, {
      size: 13, align: 'right', weight: 900, color: '#ffd94d',
    });
  }
  return h;
}

function drawPreviewBox(ctx, G, x, y, w, h) {
  panel(ctx, x, y, w, h, 'rgba(30,16,24,0.95)', 'rgba(255,110,90,0.6)');
  const p = G.preview;
  drawText(ctx, 'ATTACK PREVIEW', x + 16, y + 24, { size: 11, weight: 900, color: '#ff9a8a' });
  drawText(ctx, `${p.attacker.name}  →  ${p.defender.name}`, x + 16, y + 47, { size: 16.5, weight: 900, color: '#fff6e0' });
  if (p.abilityName) drawText(ctx, p.abilityName, x + w - 16, y + 24, { size: 12, align: 'right', weight: 800, color: '#ffd678' });
  const d = p.data;
  const cols = [
    ['HIT', d.hit + '%', d.hit >= 75 ? '#58c96b' : d.hit >= 55 ? '#f2c14e' : '#e8483f'],
    ['DAMAGE', d.dmgLo + '–' + d.dmgHi, '#fff6e0'],
    ['CRIT', d.crit + '%', '#c9a7ff'],
  ];
  cols.forEach(([label, value, color], i) => {
    const cx = x + 16 + i * ((w - 32) / 3);
    drawText(ctx, label, cx, y + 72, { size: 10.5, weight: 800, color: '#a89cc0' });
    drawText(ctx, value, cx, y + 98, { size: 27, weight: 900, color });
  });
  if (d.lethal) drawText(ctx, '☠ LETHAL', x + w - 16, y + 98, { size: 16, align: 'right', weight: 900, color: '#e8483f' });
  else if (d.likelyLethal) drawText(ctx, '☠ CAN KILL', x + w - 16, y + 98, { size: 14, align: 'right', weight: 900, color: '#f2c14e' });
  // Why: every modifier, signed.
  let ry = y + 122;
  const shown = d.reasons.slice(0, 4);
  for (const [label, delta] of shown) {
    drawText(ctx, label, x + 16, ry, { size: 12.5, weight: 600, color: '#d8cdb4' });
    drawText(ctx, delta > 0 ? '+' + delta + '%' : delta < 0 ? delta + '%' : '—', x + w - 16, ry, {
      size: 12.5, align: 'right', weight: 800, color: delta > 0 ? '#58c96b' : delta < 0 ? '#e8483f' : '#a89cc0',
    });
    ry += 17;
  }
  if (d.counter) {
    drawText(ctx, `Counter: ${d.counter.weapon} ${d.counter.hit}% for ~${d.counter.dmg}`, x + 16, y + h - 12, {
      size: 12.5, weight: 800, color: '#ff9a8a',
    });
  } else {
    drawText(ctx, 'No counterattack.', x + 16, y + h - 12, { size: 12.5, weight: 700, color: '#8fe0b0' });
  }
}

function drawInfoBox(ctx, G, x, y, w, h) {
  panel(ctx, x, y, w, h, 'rgba(20,18,36,0.92)');
  drawText(ctx, 'OBJECTIVE', x + 16, y + 24, { size: 11, weight: 900, color: '#ffd678' });
  let cy = wrapText(ctx, G.mission.objectiveText, x + 16, y + 46, w - 32, 19, { size: 15, weight: 700, color: '#fff6e0' });
  if (G.mission.objective === 'survive') {
    drawText(ctx, `Hold out: round ${Math.min(G.round, G.mission.surviveRounds)} of ${G.mission.surviveRounds}`, x + 16, cy + 2, { size: 13, weight: 800, color: '#8fe0ff' });
    cy += 22;
  }
  const enemiesLeft = G.units.filter((u) => u.alive && u.side === 'enemy').length;
  drawText(ctx, `Ash host remaining: ${enemiesLeft}`, x + 16, cy + 2, { size: 13, weight: 700, color: '#ff9a8a' });
  cy += 26;
  if (G.hoverTile) {
    const t = terrainAt(G.map, G.hoverTile.x, G.hoverTile.y);
    drawText(ctx, t.name.toUpperCase(), x + 16, cy + 4, { size: 11, weight: 900, color: '#8fe0ff' });
    wrapText(ctx, t.blurb, x + 16, cy + 24, w - 32, 16, { size: 12.5, color: '#d8cdb4' });
  } else if (G.hoverButton && G.hoverButton.desc) {
    drawText(ctx, G.hoverButton.label.toUpperCase(), x + 16, cy + 4, { size: 11, weight: 900, color: '#8fe0ff' });
    wrapText(ctx, G.hoverButton.desc, x + 16, cy + 24, w - 32, 16, { size: 12.5, color: '#d8cdb4' });
  } else {
    wrapText(ctx, 'Blue tiles: movement. Red brackets: targets in range. Hover an enemy to preview the shot before you commit.', x + 16, cy + 8, w - 32, 16, { size: 12.5, color: '#a89cc0' });
  }
}

export function drawSidePanel(ctx, G, now) {
  const x = PANEL_X;
  const w = PANEL_W;
  let y = BOARD_Y;
  const focus = G.preview ? G.preview.defender : (G.hoverUnit || G.selected);
  if (focus) y += drawUnitCard(ctx, G, focus, x, y, w) + 10;
  else {
    panel(ctx, x, y, w, 148);
    drawText(ctx, 'Select a Warden', x + w / 2, y + 70, { size: 20, align: 'center', weight: 900, color: '#fff6e0' });
    drawText(ctx, 'Click a hero or press Tab', x + w / 2, y + 96, { size: 14, align: 'center', color: '#a89cc0' });
    y += 158;
  }

  // Action buttons for the selected hero.
  const sel = G.selected;
  const canAct = G.phase === 'player' && sel && sel.alive && sel.ap > 0 && !G.busy;
  const bw = (w - 10) / 2;
  const bh = 52;
  const abilityBtn = (abilityId, bx, by, keyHint) => {
    const ab = ABILITIES[abilityId];
    const cd = sel ? (sel.cds[abilityId] || 0) : 0;
    drawButton(ctx, G, {
      id: 'ability:' + abilityId, x: bx, y: by, w: bw, h: bh,
      label: ab.name, sub: cd > 0 ? `Cooldown ${cd} round${cd > 1 ? 's' : ''}` : `${ab.ap} AP · ${ab.icon}`,
      disabled: !canAct || cd > 0, active: G.mode === 'ability' && G.pendingAbility === abilityId,
      keyHint, desc: ab.desc, labelSize: 14.5,
    }, now);
  };
  drawButton(ctx, G, {
    id: 'attack', x, y, w: bw, h: bh, label: '⚔ Attack',
    sub: sel ? `${sel.weapon} · 1 AP` : '1 AP',
    disabled: !canAct, active: G.mode === 'attack', keyHint: '1',
    desc: 'Strike an enemy in weapon range. Hover a red-bracketed target to preview hit, damage and the counterattack.',
    labelSize: 15,
  }, now);
  drawButton(ctx, G, {
    id: 'wait', x: x + bw + 10, y, w: bw, h: bh, label: '◷ Wait',
    sub: 'End this hero', disabled: !(G.phase === 'player' && sel && sel.ap > 0 && !G.busy),
    keyHint: '4', desc: 'Spend all remaining AP. Standing on a shrine or in cover first is rarely wasted.',
    labelSize: 15,
  }, now);
  y += bh + 8;
  if (sel && sel.abilities.length >= 2) {
    abilityBtn(sel.abilities[0], x, y, '2');
    abilityBtn(sel.abilities[1], x + bw + 10, y, '3');
  } else if (sel && sel.abilities.length === 1) {
    abilityBtn(sel.abilities[0], x, y, '2');
  }
  y += bh + 10;

  const infoH = 196;
  if (G.preview) drawPreviewBox(ctx, G, x, y, w, infoH);
  else drawInfoBox(ctx, G, x, y, w, infoH);
  y += infoH + 10;

  // End turn + retreat.
  drawButton(ctx, G, {
    id: 'endTurn', x, y, w: w - 118, h: 54, label: 'END TURN ▸', primary: true,
    sub: G.phase === 'player' ? 'Space — the ash moves next' : 'Ash phase…',
    disabled: G.phase !== 'player' || G.busy, labelSize: 18,
  }, now);
  drawButton(ctx, G, {
    id: 'retreat', x: x + w - 108, y, w: 108, h: 54, label: 'Retreat',
    sub: 'To title', disabled: G.busy, labelSize: 14,
  }, now);
}

export function drawBottomBar(ctx, G, now) {
  const y = BOARD_Y + BOARD_H * TILE + 16;
  panel(ctx, 16, y, BOARD_W * TILE + 16, 52, 'rgba(18,14,30,0.94)');
  const last = G.log[G.log.length - 1] || '';
  drawText(ctx, '▸ ' + last, 32, y + 24, { size: 14.5, weight: 700, color: '#f3ead8' });
  drawText(ctx, 'Click hero → blue tile moves · hover enemy previews · 1 Attack 2/3 Abilities 4 Wait · Tab next hero · Space end turn · H help', 32, y + 44, {
    size: 11.5, weight: 600, color: '#8a8296',
  });
  // Combat log tail in the panel column under the side panel.
  panel(ctx, PANEL_X, y, PANEL_W, 52, 'rgba(18,14,30,0.94)');
  const tail = G.log.slice(-2);
  tail.forEach((line, i) => {
    drawText(ctx, line, PANEL_X + 16, y + 21 + i * 20, { size: 12, weight: 600, color: i === tail.length - 1 ? '#d8cdb4' : '#8a8296' });
  });
}

// ---------------------------------------------------------------- title / select

export function drawTitleScreen(ctx, G, now) {
  drawBackdrop(ctx, now);
  // A painted ridge with five lantern silhouettes.
  ctx.save();
  ctx.fillStyle = 'rgba(14,10,26,0.9)';
  ctx.beginPath();
  ctx.moveTo(0, 560);
  ctx.quadraticCurveTo(300, 470, 620, 540);
  ctx.quadraticCurveTo(920, 600, 1280, 520);
  ctx.lineTo(1280, 720);
  ctx.lineTo(0, 720);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 7; i++) {
    const lx = 90 + i * 175;
    const ly = 545 - Math.sin(i * 1.4) * 26;
    const pulse = 0.75 + 0.25 * Math.sin(now * 0.004 + i * 2.1);
    const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 46);
    glow.addColorStop(0, `rgba(255,214,120,${0.75 * pulse})`);
    glow.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, ly, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0e0a1a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(lx, ly + 10);
    ctx.lineTo(lx, ly + 64);
    ctx.stroke();
    ctx.fillStyle = '#ffd678';
    roundRect(ctx, lx - 7, ly - 12, 14, 20, 3);
    ctx.fill();
    ctx.strokeStyle = '#0e0a1a';
    ctx.lineWidth = 2.4;
    roundRect(ctx, lx - 7, ly - 12, 14, 20, 3);
    ctx.stroke();
  }
  ctx.restore();

  drawText(ctx, 'EMBERFALL', STAGE_W / 2, 128, { size: 84, align: 'center', weight: 900, color: '#ffd678', font: 'Georgia, "Times New Roman", serif' });
  drawText(ctx, 'W A R D E N S', STAGE_W / 2, 182, { size: 40, align: 'center', weight: 700, color: '#f3ead8', font: 'Georgia, serif' });
  drawText(ctx, 'Turn-based tactics of the last lanterns — five heroes, four missions, one valley of ash.', STAGE_W / 2, 218, {
    size: 16.5, align: 'center', weight: 600, color: '#d8cdb4',
  });

  // Mission cards.
  const cardW = 272;
  const gap = 18;
  const totalW = cardW * 4 + gap * 3;
  let x = (STAGE_W - totalW) / 2;
  const y = 252;
  MISSIONS.forEach((mission, i) => {
    const done = G.campaign.cleared.includes(mission.id);
    const locked = i > 0 && !G.campaign.cleared.includes(MISSIONS[i - 1].id) && !G.campaign.unlockedAll;
    panel(ctx, x, y, cardW, 196, 'rgba(22,18,38,0.94)', done ? 'rgba(88,201,107,0.7)' : 'rgba(242,193,78,0.45)');
    drawText(ctx, 'MISSION ' + (i + 1), x + 18, y + 32, { size: 11.5, weight: 900, color: '#a89cc0' });
    drawText(ctx, mission.short, x + 18, y + 62, { size: 21, weight: 900, color: '#fff6e0' });
    wrapText(ctx, mission.objectiveText, x + 18, y + 88, cardW - 36, 18, { size: 13.5, weight: 700, color: '#ffd678' });
    const foes = mission.enemies.length;
    drawText(ctx, `${foes} ash-spawn · par ${mission.par} rounds`, x + 18, y + 132, { size: 12.5, color: '#a89cc0' });
    if (done) drawText(ctx, '✓ CLEARED', x + cardW - 18, y + 32, { size: 12, align: 'right', weight: 900, color: '#58c96b' });
    drawButton(ctx, G, {
      id: 'mission:' + i, x: x + 18, y: y + 146, w: cardW - 36, h: 38,
      label: locked ? '🔒 Locked' : done ? 'Replay mission' : 'Briefing ▸',
      disabled: locked, primary: !locked && !done, labelSize: 15,
    }, now);
    x += cardW + gap;
  });

  drawButton(ctx, G, {
    id: 'continue', x: STAGE_W / 2 - 330, y: 478, w: 320, h: 56, primary: true,
    label: G.campaign.nextMission > 0 ? `Continue — Mission ${Math.min(4, G.campaign.nextMission + 1)}` : 'Begin the campaign',
    sub: G.campaign.boons.length ? 'Boons: ' + G.campaign.boons.join(', ') : 'Five Wardens await your orders',
    labelSize: 17,
  }, now);
  drawButton(ctx, G, {
    id: 'howto', x: STAGE_W / 2 + 10, y: 478, w: 320, h: 56,
    label: 'How to play', sub: 'Terrain, previews, combos — 2 minutes', labelSize: 17,
  }, now);
  drawText(ctx, 'Keyboard + mouse · Fully offline · Every sound synthesized live', STAGE_W / 2, 668, {
    size: 13, align: 'center', weight: 600, color: '#8a8296',
  });
}

export function drawBriefing(ctx, G, now) {
  drawBackdrop(ctx, now);
  const mission = MISSIONS[G.briefingIndex];
  panel(ctx, 140, 70, 1000, 580, 'rgba(20,16,36,0.96)');
  drawText(ctx, mission.name, 190, 138, { size: 38, weight: 900, color: '#ffd678', font: 'Georgia, serif' });
  drawText(ctx, 'OBJECTIVE — ' + mission.objectiveText, 190, 172, { size: 17, weight: 800, color: '#8fe0ff' });
  let cy = wrapText(ctx, mission.brief, 190, 210, 900, 24, { size: 16.5, color: '#f3ead8' });
  cy += 14;
  drawText(ctx, 'YOUR WARDENS', 190, cy, { size: 12, weight: 900, color: '#a89cc0' });
  cy += 14;
  const heroes = G.campaign.heroes;
  heroes.forEach((h, i) => {
    const hx = 190 + i * 184;
    portrait(ctx, { ...h, alive: true, side: 'hero' }, hx + 26, cy + 30, 24, {});
    drawText(ctx, h.name, hx + 58, cy + 24, { size: 14.5, weight: 900, color: '#fff6e0' });
    drawText(ctx, CLASSES[h.cls].name, hx + 58, cy + 44, { size: 12, weight: 700, color: h.color });
    drawText(ctx, `HP ${h.maxHp} · DMG ${h.dmg} · MOV ${h.move}`, hx + 58, cy + 62, { size: 11.5, color: '#a89cc0' });
  });
  cy += 104;
  drawText(ctx, 'THE ASH HOST', 190, cy, { size: 12, weight: 900, color: '#ff9a8a' });
  cy += 26;
  const counts = {};
  mission.enemies.forEach((e) => { counts[e.cls] = (counts[e.cls] || 0) + 1; });
  const roster = Object.entries(counts).map(([cls, n]) => `${n}× ${CLASSES[cls].name}`).join('   ·   ');
  drawText(ctx, roster, 190, cy, { size: 16, weight: 700, color: '#f3ead8' });
  cy += 30;
  const firstFoe = mission.enemies[mission.enemies.length - 1].cls;
  wrapText(ctx, CLASSES[firstFoe].blurb, 190, cy, 900, 20, { size: 13.5, color: '#a89cc0' });
  drawButton(ctx, G, { id: 'begin', x: 190, y: 560, w: 340, h: 58, primary: true, label: '⚔  To battle', sub: 'Round 1 — your move first', labelSize: 19 }, now);
  drawButton(ctx, G, { id: 'backTitle', x: 550, y: 560, w: 220, h: 58, label: 'Back', labelSize: 16 }, now);
  drawButton(ctx, G, { id: 'howto', x: 790, y: 560, w: 300, h: 58, label: 'How to play', labelSize: 16 }, now);
}

export function drawHelp(ctx, G, now) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,6,16,0.78)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  panel(ctx, 90, 46, 1100, 628, 'rgba(20,16,36,0.98)');
  drawText(ctx, 'How to play — Emberfall Wardens', 140, 102, { size: 30, weight: 900, color: '#ffd678', font: 'Georgia, serif' });
  const colW = 500;
  HOW_TO_PLAY.forEach(([title, body], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 140 + col * (colW + 40);
    const y = 140 + row * 112;
    drawText(ctx, title, x, y, { size: 16, weight: 900, color: '#8fe0ff' });
    wrapText(ctx, body, x, y + 22, colW, 17.5, { size: 13.5, color: '#e8dfca' });
  });
  drawButton(ctx, G, { id: 'closeHelp', x: STAGE_W / 2 - 130, y: 604, w: 260, h: 50, primary: true, label: 'Back to the fight', labelSize: 16 }, now);
  ctx.restore();
}

// ---------------------------------------------------------------- boon + end

export function drawBoonChoice(ctx, G, now) {
  drawBackdrop(ctx, now);
  drawText(ctx, 'VICTORY', STAGE_W / 2, 110, { size: 56, align: 'center', weight: 900, color: '#ffd678', font: 'Georgia, serif' });
  drawText(ctx, G.endSummary.line, STAGE_W / 2, 148, { size: 17, align: 'center', weight: 700, color: '#f3ead8' });
  drawStatsRow(ctx, G, 176);
  drawText(ctx, 'Choose a boon for the whole squad', STAGE_W / 2, 286, { size: 20, align: 'center', weight: 900, color: '#8fe0ff' });
  const cardW = 330;
  const gap = 24;
  let x = (STAGE_W - (cardW * 3 + gap * 2)) / 2;
  G.boonChoices.forEach((boon, i) => {
    panel(ctx, x, 316, cardW, 230, 'rgba(24,20,42,0.96)', 'rgba(242,193,78,0.6)');
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + cardW / 2, 382, 34, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(x + cardW / 2 - 10, 368, 4, x + cardW / 2, 382, 38);
    grad.addColorStop(0, '#f2c14e');
    grad.addColorStop(1, '#8a5a1e');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
    drawText(ctx, boon.icon, x + cardW / 2, 390, { size: 17, align: 'center', weight: 900, color: '#241832' });
    drawText(ctx, boon.name, x + cardW / 2, 448, { size: 21, align: 'center', weight: 900, color: '#fff6e0' });
    wrapText(ctx, boon.desc, x + cardW / 2, 478, cardW - 56, 19, { size: 14, align: 'center', color: '#d8cdb4' });
    drawButton(ctx, G, { id: 'boon:' + i, x: x + 34, y: 492, w: cardW - 68, h: 40, primary: true, label: 'Take this boon', labelSize: 15 }, now);
    x += cardW + gap;
  });
}

function drawStatsRow(ctx, G, y) {
  const s = G.stats;
  const accuracy = s.shots > 0 ? Math.round((s.hits / s.shots) * 100) + '%' : '—';
  const items = [
    ['ROUNDS', G.round], ['KILLS', s.kills], ['DAMAGE DEALT', s.damageDealt],
    ['DAMAGE TAKEN', s.damageTaken], ['HEALING', s.healing], ['ACCURACY', accuracy],
  ];
  const w = 168;
  let x = (STAGE_W - w * items.length) / 2;
  items.forEach(([label, value]) => {
    panel(ctx, x + 5, y, w - 10, 64, 'rgba(20,16,36,0.92)');
    drawText(ctx, label, x + w / 2, y + 24, { size: 10.5, align: 'center', weight: 900, color: '#a89cc0' });
    drawText(ctx, String(value), x + w / 2, y + 52, { size: 24, align: 'center', weight: 900, color: '#fff6e0' });
    x += w;
  });
}

export function drawEndScreen(ctx, G, now) {
  drawBackdrop(ctx, now);
  const won = G.screen === 'victory';
  drawText(ctx, won ? 'THE LANTERNS BURN AGAIN' : 'THE ASH PREVAILS', STAGE_W / 2, 150, {
    size: won ? 52 : 60, align: 'center', weight: 900,
    color: won ? '#ffd678' : '#ff8a7a', font: 'Georgia, serif',
  });
  wrapText(ctx, G.endSummary.line, STAGE_W / 2, 196, 860, 24, { size: 17, align: 'center', weight: 600, color: '#f3ead8' });
  drawStatsRow(ctx, G, 268);
  // Squad report.
  panel(ctx, STAGE_W / 2 - 430, 362, 860, 150, 'rgba(20,16,36,0.94)');
  drawText(ctx, 'SQUAD REPORT', STAGE_W / 2 - 400, 394, { size: 12, weight: 900, color: '#a89cc0' });
  G.units.filter((u) => u.side === 'hero').forEach((u, i) => {
    const x = STAGE_W / 2 - 400 + i * 172;
    portrait(ctx, u, x + 24, 438, 22, { hpBar: true });
    drawText(ctx, u.name.split(' ')[0], x + 54, 432, { size: 15, weight: 900, color: '#fff6e0' });
    drawText(ctx, u.alive ? `HP ${u.hp}/${u.maxHp}` : 'Fallen', x + 54, 452, { size: 12.5, weight: 700, color: u.alive ? '#58c96b' : '#e8483f' });
    drawText(ctx, `${u.kills} kills`, x + 54, 470, { size: 12, color: '#a89cc0' });
  });
  if (G.endSummary.mvp) {
    drawText(ctx, '★ Warden of the day: ' + G.endSummary.mvp, STAGE_W / 2, 542, { size: 16, align: 'center', weight: 900, color: '#ffd94d' });
  }
  if (won && G.missionIndex < MISSIONS.length - 1) {
    drawButton(ctx, G, { id: 'nextMission', x: STAGE_W / 2 - 340, y: 572, w: 320, h: 56, primary: true, label: 'Next mission ▸', labelSize: 18 }, now);
  } else if (!won) {
    drawButton(ctx, G, { id: 'retry', x: STAGE_W / 2 - 340, y: 572, w: 320, h: 56, primary: true, label: 'Retry mission', labelSize: 18 }, now);
  } else {
    drawButton(ctx, G, { id: 'playAgain', x: STAGE_W / 2 - 340, y: 572, w: 320, h: 56, primary: true, label: 'New campaign', labelSize: 18 }, now);
  }
  drawButton(ctx, G, { id: 'backTitle', x: STAGE_W / 2 + 20, y: 572, w: 320, h: 56, label: 'Title screen', labelSize: 18 }, now);
}

export { STATUS };
