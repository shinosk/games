import { BUILDING_DEFS, CREW_DEFS, ISLANDS, ISLAND_LINKS } from './data.js';
import { getBuildingPosition, isIslandUnlocked } from './state.js';

const CLOUDS = Array.from({ length: 12 }, (_, i) => ({
  x: (i * 0.13) % 1.2 - 0.1,
  y: 0.12 + ((i * 0.19) % 0.72),
  w: 0.08 + (i % 4) * 0.03,
  h: 0.022 + (i % 3) * 0.008,
  speed: 0.005 + (i % 4) * 0.003,
}));

function lerpColor(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

export function renderSimulation(canvas, state, timeSec) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  const w = rect.width;
  const h = rect.height;

  ctx.save();
  ctx.scale(dpr, dpr);

  // 1. Sky gradient evolving with altitude
  const altFactor = Math.min(1, state.altitude / 900);
  const topCol = lerpColor('#142230', '#0a1521', altFactor);
  const midCol = lerpColor('#20384a', '#163042', altFactor);
  const botCol = lerpColor('#355264', '#274759', altFactor);

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, topCol);
  skyGrad.addColorStop(0.55, midCol);
  skyGrad.addColorStop(1, botCol);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Sunburst warm glow or Storm tint
  if (state.weather.type === 'sunburst') {
    const sunGrad = ctx.createRadialGradient(w * 0.8, h * 0.16, 10, w * 0.8, h * 0.16, w * 0.55);
    sunGrad.addColorStop(0, 'rgba(244, 198, 114, 0.25)');
    sunGrad.addColorStop(1, 'rgba(244, 198, 114, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);
  } else if (state.weather.type === 'storm') {
    ctx.fillStyle = 'rgba(12, 20, 28, 0.28)';
    ctx.fillRect(0, 0, w, h);
  }

  // Stars (brighter at higher altitude)
  const starOpacity = 0.25 + altFactor * 0.65;
  ctx.fillStyle = '#f4ebd4';
  for (let i = 0; i < 40; i++) {
    const sx = ((i * 137.5) % 100) * 0.01 * w;
    const sy = ((i * 73.1) % 65) * 0.01 * h;
    const twinkle = 0.35 + 0.65 * Math.sin(timeSec * 1.6 + i);
    ctx.globalAlpha = Math.max(0.05, twinkle * starOpacity);
    ctx.fillRect(sx, sy, i % 5 === 0 ? 2.2 : 1.4, i % 5 === 0 ? 2.2 : 1.4);
  }
  ctx.globalAlpha = 1;

  // Drifting clouds
  const cloudSpeedMult = state.weather.type === 'storm' ? 2.8 : 1;
  ctx.fillStyle = state.weather.type === 'storm' ? 'rgba(130, 152, 168, 0.13)' : 'rgba(232, 239, 244, 0.11)';
  for (const c of CLOUDS) {
    const cx = (((c.x + timeSec * c.speed * cloudSpeedMult) % 1.25) - 0.12) * w;
    const cy = c.y * h;
    ctx.beginPath();
    ctx.ellipse(cx, cy, c.w * w, c.h * h, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Island bobbing helper
  const islandBob = (id) => {
    const seed = id.charCodeAt(0) * 1.7;
    return Math.sin(timeSec * 1.15 + seed) * 3.5;
  };

  // 2. Sky-bridges between islands
  for (const [aId, bId] of ISLAND_LINKS) {
    const unlocked = isIslandUnlocked(state, aId) && isIslandUnlocked(state, bId);
    const ia = ISLANDS.find((i) => i.id === aId);
    const ib = ISLANDS.find((i) => i.id === bId);
    if (!ia || !ib) continue;

    const ax = ia.cx * w;
    const ay = ia.cy * h + islandBob(aId);
    const bx = ib.cx * w;
    const by = ib.cy * h + islandBob(bId);
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5 + 16;

    ctx.save();
    if (unlocked) {
      ctx.strokeStyle = state.techs.sky_rails ? 'rgba(94, 199, 181, 0.72)' : 'rgba(218, 198, 162, 0.45)';
      ctx.lineWidth = state.techs.sky_rails ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(mx, my, bx, by);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(ax, ay - 4);
      ctx.quadraticCurveTo(mx, my - 4, bx, by - 4);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(200, 212, 220, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(mx, my, bx, by);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Transport packets along sky-bridges
  for (const p of state.packets) {
    const ia = ISLANDS.find((i) => i.id === p.from);
    const ib = ISLANDS.find((i) => i.id === p.to);
    if (!ia || !ib) continue;
    const ax = ia.cx * w;
    const ay = ia.cy * h + islandBob(p.from);
    const bx = ib.cx * w;
    const by = ib.cy * h + islandBob(p.to);
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5 + 16;
    const u = 1 - p.t;
    const px = u * u * ax + 2 * u * p.t * mx + p.t * p.t * bx;
    const py = u * u * ay + 2 * u * p.t * my + p.t * p.t * by;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Draw Floating Islands
  for (const isl of ISLANDS) {
    const unlocked = isIslandUnlocked(state, isl.id);
    const ix = isl.cx * w;
    const iy = isl.cy * h + islandBob(isl.id);
    const rx = isl.rx * w;
    const ry = isl.ry * h;

    ctx.save();
    if (!unlocked) {
      ctx.globalAlpha = 0.35;
    }

    // Rock underside
    const rockGrad = ctx.createLinearGradient(ix, iy, ix, iy + ry * 2.1);
    rockGrad.addColorStop(0, '#6a5b4f');
    rockGrad.addColorStop(1, '#3b332f');
    ctx.fillStyle = rockGrad;
    ctx.beginPath();
    ctx.moveTo(ix - rx, iy);
    ctx.lineTo(ix + rx, iy);
    ctx.lineTo(ix + rx * 0.6, iy + ry * 1.55);
    ctx.lineTo(ix + rx * 0.1, iy + ry * 2.2);
    ctx.lineTo(ix - rx * 0.48, iy + ry * 1.65);
    ctx.closePath();
    ctx.fill();

    // Rock highlight facet
    ctx.fillStyle = 'rgba(255, 240, 218, 0.08)';
    ctx.beginPath();
    ctx.moveTo(ix - rx, iy);
    ctx.lineTo(ix, iy);
    ctx.lineTo(ix - rx * 0.15, iy + ry * 1.85);
    ctx.lineTo(ix - rx * 0.48, iy + ry * 1.65);
    ctx.closePath();
    ctx.fill();

    // Turf top
    ctx.fillStyle = unlocked ? '#4e7c64' : '#4a5a63';
    ctx.beginPath();
    ctx.ellipse(ix, iy, rx, ry * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rim highlight
    ctx.strokeStyle = unlocked ? 'rgba(182, 224, 189, 0.35)' : 'rgba(200, 210, 220, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Island label
    ctx.globalAlpha = unlocked ? 0.78 : 0.68;
    ctx.fillStyle = '#e7e1d4';
    ctx.font = '600 11px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      unlocked ? isl.name : `${isl.name} (${isl.unlockDesc})`,
      ix,
      iy + ry * 2.45 + 10
    );
    ctx.restore();
  }

  // 4. Draw Buildings on unlocked islands
  for (const def of BUILDING_DEFS) {
    if (!isIslandUnlocked(state, def.island)) continue;
    const bState = state.buildings[def.id];
    const pos = getBuildingPosition(def.id);
    const bx = pos.x * w;
    const by = pos.y * h + islandBob(def.island);
    const isSelected = state.selectedBuildingId === def.id;

    drawBuildingSprite(ctx, def, bState, bx, by, timeSec, isSelected, state);
  }

  // Aegis / Overdrive global shield dome on Hub
  if (state.activeBuffs.aegis > 0) {
    const hub = ISLANDS[0];
    const hx = hub.cx * w;
    const hy = hub.cy * h + islandBob('hub');
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 199, 181, 0.65)';
    ctx.fillStyle = 'rgba(94, 199, 181, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(hx, hy - 10, w * 0.36, h * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 5. Draw Sky Drops (floating Aether crystals & supply crates)
  for (const drop of state.skyDrops) {
    const dx = drop.x * w;
    const dy = drop.y * h + Math.sin(timeSec * 2.4 + drop.bobPhase) * 5;
    ctx.save();
    if (drop.kind === 'aether') {
      ctx.fillStyle = 'rgba(94, 199, 181, 0.25)';
      ctx.beginPath();
      ctx.arc(dx, dy, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#6fe2ce';
      ctx.beginPath();
      ctx.moveTo(dx, dy - 11);
      ctx.lineTo(dx + 8, dy);
      ctx.lineTo(dx, dy + 11);
      ctx.lineTo(dx - 8, dy);
      ctx.closePath();
      ctx.fill();
    } else {
      // Balloon supply crate
      ctx.strokeStyle = 'rgba(240, 224, 190, 0.6)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dx, dy - 14);
      ctx.lineTo(dx, dy + 2);
      ctx.stroke();

      ctx.fillStyle = '#eab364';
      ctx.beginPath();
      ctx.arc(dx, dy - 16, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#a97349';
      ctx.fillRect(dx - 6, dy + 1, 12, 10);
      ctx.strokeStyle = '#f2dec0';
      ctx.strokeRect(dx - 6, dy + 1, 12, 10);
    }
    ctx.restore();
  }

  // 6. Draw AI Co-op Crew
  for (const def of CREW_DEFS) {
    const c = state.crew[def.id];
    if (!c || !c.unlocked) continue;
    const cx = c.x * w;
    const bob = c.state === 'moving' ? Math.abs(Math.sin(timeSec * 10)) * 3 : Math.sin(timeSec * 2.5) * 1.2;
    const cy = c.y * h - bob;

    ctx.save();
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, c.y * h + 5, 7, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cloak/Body
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.roundRect(cx - 6, cy - 10, 12, 14, 4);
    ctx.fill();

    // Head
    ctx.fillStyle = '#f4dec6';
    ctx.beginPath();
    ctx.arc(cx, cy - 15, 5.2, 0, Math.PI * 2);
    ctx.fill();

    // Cap/Goggles accent
    ctx.fillStyle = def.accent;
    ctx.fillRect(cx - 4, cy - 19, 8, 3);

    // Name tag
    ctx.fillStyle = 'rgba(20, 28, 36, 0.72)';
    ctx.beginPath();
    ctx.roundRect(cx - 19, cy + 8, 38, 14, 4);
    ctx.fill();
    ctx.fillStyle = '#f2ede2';
    ctx.font = '700 9px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(def.name, cx, cy + 18);

    // Speech bubble
    if (c.bubbleTimer > 0 && c.bubbleText) {
      ctx.font = '600 10.5px "Noto Sans JP", sans-serif';
      const tw = ctx.measureText(c.bubbleText).width;
      const bw = tw + 16;
      const bx = Math.min(w - bw * 0.5 - 8, Math.max(bw * 0.5 + 8, cx));
      const by = cy - 52;
      ctx.fillStyle = 'rgba(247, 241, 228, 0.96)';
      ctx.beginPath();
      ctx.roundRect(bx - bw * 0.5, by, bw, 22, 6);
      ctx.fill();
      ctx.fillStyle = '#1d2731';
      ctx.fillText(c.bubbleText, bx, by + 14.5);
    }
    ctx.restore();
  }

  // 7. Co-op Sync Rings
  for (const ring of state.syncRings) {
    const rx = ring.x * w;
    const ry = ring.y * h - 10;
    const progress = Math.max(0, ring.remaining / ring.duration);
    const pulse = 1 + Math.sin(timeSec * 7) * 0.08;
    const radius = 26 * pulse;

    ctx.save();
    // Outer glow
    ctx.fillStyle = 'rgba(240, 195, 109, 0.16)';
    ctx.beginPath();
    ctx.arc(rx, ry, radius + 6, 0, Math.PI * 2);
    ctx.fill();

    // Countdown arc
    ctx.strokeStyle = '#f0c36d';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(rx, ry, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    // Inner dashed ring
    ctx.strokeStyle = '#6fe2ce';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(rx, ry, radius - 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // SYNC badge
    ctx.fillStyle = '#16202a';
    ctx.beginPath();
    ctx.roundRect(rx - 26, ry - radius - 17, 52, 16, 5);
    ctx.fill();
    ctx.fillStyle = '#ffd984';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SYNC!', rx, ry - radius - 5.5);
    ctx.restore();
  }

  // 8. 2P Local Co-op Drone
  if (state.twoPlayerMode) {
    const px = state.p2.x * w;
    const py = state.p2.y * h + Math.sin(timeSec * 4) * 3;
    ctx.save();
    if (state.p2.pulse > 0) {
      ctx.strokeStyle = `rgba(103, 183, 209, ${state.p2.pulse})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, 16 + (1 - state.p2.pulse) * 28, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(103, 183, 209, 0.22)';
    ctx.beginPath();
    ctx.arc(px, py, 17, 0, Math.PI * 2);
    ctx.fill();

    // Drone hull
    ctx.fillStyle = '#f2ede2';
    ctx.beginPath();
    ctx.ellipse(px, py, 11, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#47b2d4';
    ctx.beginPath();
    ctx.arc(px, py - 1, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#142029';
    ctx.beginPath();
    ctx.roundRect(px - 12, py + 11, 24, 13, 4);
    ctx.fill();
    ctx.fillStyle = '#8ee4ff';
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('P2', px, py + 20.5);
    ctx.restore();
  }

  // 9. Storm rain streaks
  if (state.weather.type === 'storm') {
    ctx.save();
    ctx.strokeStyle = 'rgba(170, 206, 226, 0.24)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 36; i++) {
      const rx = ((i * 89 + timeSec * 220) % (w + 60)) - 30;
      const ry = ((i * 53 + timeSec * 460) % (h + 40)) - 20;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 9, ry + 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 10. Particles & Floating Popups
  for (const p of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const pop of state.popups) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, pop.life / pop.maxLife);
    ctx.font = '700 12px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(16, 24, 32, 0.75)';
    ctx.fillText(pop.text, pop.x * w + 1, pop.y * h + 1);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x * w, pop.y * h);
    ctx.restore();
  }

  ctx.restore();
}

function drawBuildingSprite(ctx, def, bState, x, y, t, isSelected, state) {
  ctx.save();
  const built = bState && bState.level > 0;

  if (isSelected) {
    ctx.strokeStyle = 'rgba(234, 179, 100, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 24, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (!built) {
    // Empty build pad
    ctx.strokeStyle = 'rgba(232, 224, 208, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 17, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(232, 224, 208, 0.65)';
    ctx.font = '600 9.5px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`+ ${def.short}`, x, y + 7);
    ctx.restore();
    return;
  }

  switch (def.id) {
    case 'hearth': {
      // Base stone ring + glowing Aether crystal flame
      ctx.fillStyle = '#534942';
      ctx.beginPath();
      ctx.ellipse(x, y + 3, 18, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      const glow = 0.75 + Math.sin(t * 3.5) * 0.25;
      ctx.fillStyle = `rgba(94, 199, 181, ${0.22 * glow})`;
      ctx.beginPath();
      ctx.arc(x, y - 12, 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#5ec7b5';
      ctx.beginPath();
      ctx.moveTo(x, y - 28);
      ctx.lineTo(x + 11, y - 10);
      ctx.lineTo(x, y + 2);
      ctx.lineTo(x - 11, y - 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#baf5ea';
      ctx.beginPath();
      ctx.moveTo(x, y - 23);
      ctx.lineTo(x + 5, y - 11);
      ctx.lineTo(x, y - 3);
      ctx.lineTo(x - 5, y - 11);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'turbine': {
      ctx.fillStyle = '#e7dfd0';
      ctx.fillRect(x - 3, y - 26, 6, 30);
      ctx.save();
      ctx.translate(x, y - 26);
      ctx.rotate(t * (state.weather.type === 'storm' ? 5.2 : 2.5));
      ctx.strokeStyle = '#eab364';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -17);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = '#3c4d5b';
      ctx.beginPath();
      ctx.arc(x, y - 26, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'thruster': {
      ctx.fillStyle = '#c58756';
      ctx.fillRect(x - 10, y - 14, 20, 14);
      ctx.fillStyle = '#536270';
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 8, y);
      ctx.lineTo(x + 11, y + 8);
      ctx.lineTo(x - 11, y + 8);
      ctx.closePath();
      ctx.fill();
      // Thrust flame
      const flameLen = 10 + Math.sin(t * 22) * 3;
      ctx.fillStyle = 'rgba(94, 199, 181, 0.8)';
      ctx.beginPath();
      ctx.moveTo(x - 7, y + 8);
      ctx.lineTo(x + 7, y + 8);
      ctx.lineTo(x, y + 8 + flameLen);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'quarry': {
      ctx.fillStyle = '#8e735b';
      ctx.fillRect(x - 13, y - 16, 26, 18);
      ctx.fillStyle = '#d99b66';
      ctx.fillRect(x - 5, y - 24, 10, 10);
      const bob = Math.sin(t * 9) * 2;
      ctx.fillStyle = '#5ec7b5';
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 3 + bob);
      ctx.lineTo(x + 4, y - 3 + bob);
      ctx.lineTo(x, y + 6 + bob);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'relay': {
      ctx.strokeStyle = '#d8c7a8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x - 7, y + 4);
      ctx.lineTo(x, y - 28);
      ctx.lineTo(x + 7, y + 4);
      ctx.stroke();
      const wave = (t * 1.4) % 1;
      ctx.strokeStyle = `rgba(240, 195, 109, ${1 - wave})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y - 28, 4 + wave * 14, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'biodome': {
      ctx.fillStyle = '#4e7c64';
      ctx.beginPath();
      ctx.ellipse(x, y + 2, 16, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(140, 201, 123, 0.42)';
      ctx.strokeStyle = '#c8ead3';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y + 1, 15, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'shield': {
      ctx.fillStyle = '#4f6d7a';
      ctx.fillRect(x - 6, y - 18, 12, 20);
      ctx.fillStyle = '#6fe2ce';
      ctx.beginPath();
      ctx.arc(x, y - 21, 5.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'dock': {
      ctx.fillStyle = '#8b6244';
      ctx.fillRect(x - 16, y - 3, 32, 6);
      // Docked airship if no active expedition
      if (!state.expedition) {
        const ay = y - 20 + Math.sin(t * 2) * 3;
        ctx.fillStyle = '#d98c5f';
        ctx.beginPath();
        ctx.ellipse(x, ay, 16, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f2ede2';
        ctx.fillRect(x - 6, ay + 8, 12, 5);
      } else {
        ctx.fillStyle = '#eab364';
        ctx.font = '700 9px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('遠征中', x, y - 12);
      }
      break;
    }
    case 'observatory': {
      ctx.fillStyle = '#d8ceb8';
      ctx.fillRect(x - 11, y - 11, 22, 14);
      ctx.fillStyle = '#c58756';
      ctx.beginPath();
      ctx.arc(x, y - 11, 11, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#f2ede2';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 2, y - 14);
      ctx.lineTo(x + 15, y - 24);
      ctx.stroke();
      break;
    }
  }

  // Building label + Lv badge
  ctx.fillStyle = 'rgba(18, 26, 34, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x - 24, y + 10, 48, 14, 4);
  ctx.fill();
  ctx.fillStyle = '#f2ede2';
  ctx.font = '700 9px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${def.short} Lv${bState.level}`, x, y + 20);

  // Health bar if damaged
  if (bState.hp < 95) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x - 16, y - 34, 32, 4);
    ctx.fillStyle = bState.hp > 50 ? '#8cc97b' : '#e5735c';
    ctx.fillRect(x - 16, y - 34, 32 * (bState.hp / 100), 4);
  }

  ctx.restore();
}

export function hitTestCanvas(state, normX, normY) {
  // 1. Sync Rings (highest priority)
  for (let i = 0; i < state.syncRings.length; i++) {
    const r = state.syncRings[i];
    if (Math.hypot(normX - r.x, normY - (r.y - 0.015)) < 0.055) {
      return { type: 'sync', index: i };
    }
  }

  // 2. Sky Drops
  for (let i = 0; i < state.skyDrops.length; i++) {
    const d = state.skyDrops[i];
    if (Math.hypot(normX - d.x, normY - d.y) < 0.045) {
      return { type: 'drop', index: i };
    }
  }

  // 3. Buildings
  let closestId = null;
  let bestDist = 0.058;
  for (const def of BUILDING_DEFS) {
    if (!isIslandUnlocked(state, def.island)) continue;
    const pos = getBuildingPosition(def.id);
    const d = Math.hypot(normX - pos.x, normY - pos.y);
    if (d < bestDist) {
      bestDist = d;
      closestId = def.id;
    }
  }
  if (closestId) return { type: 'building', id: closestId };

  return null;
}
