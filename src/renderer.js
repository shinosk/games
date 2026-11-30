function hash2D(ix, iy) {
  let n = ix * 374761393 + iy * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 390;
    this.height = 844;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(300, rect.width || window.innerWidth);
    this.height = Math.max(400, rect.height || window.innerHeight);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  }

  render(engine, screenShakeEnabled = true) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Background obsidian stone
    ctx.fillStyle = '#12151B';
    ctx.fillRect(0, 0, this.width, this.height);

    let shakeX = 0;
    let shakeY = 0;
    if (screenShakeEnabled && engine.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * 2 * engine.shakeIntensity;
      shakeY = (Math.random() - 0.5) * 2 * engine.shakeIntensity;
    }

    const camX = engine.player.x - this.width / 2 + shakeX;
    const camY = engine.player.y - this.height / 2 + shakeY;

    ctx.save();
    ctx.translate(-camX, -camY);

    this._drawTerrain(ctx, camX, camY);
    this._drawBurnZones(ctx, engine);
    this._drawSanctuaryAura(ctx, engine);
    this._drawTelegraphs(ctx, engine);
    this._drawCrates(ctx, engine);
    this._drawPickups(ctx, engine);
    this._drawAfterimages(ctx, engine);
    this._drawEnemies(ctx, engine);
    this._drawPlayer(ctx, engine);
    this._drawOrbitBlades(ctx, engine);
    this._drawProjectiles(ctx, engine);
    this._drawEnemyProjectiles(ctx, engine);
    this._drawPulses(ctx, engine);
    this._drawLightning(ctx, engine);
    this._drawParticles(ctx, engine);
    this._drawFloatingTexts(ctx, engine);

    ctx.restore();

    // Screen-space virtual joystick
    this._drawJoystick(ctx, engine);

    ctx.restore();
  }

  _drawTerrain(ctx, camX, camY) {
    // Organic scattered stones, slate slabs & subtle craters (no grid lines)
    const cellSize = 180;
    const startX = Math.floor(camX / cellSize) - 1;
    const endX = Math.floor((camX + this.width) / cellSize) + 1;
    const startY = Math.floor(camY / cellSize) - 1;
    const endY = Math.floor((camY + this.height) / cellSize) + 1;

    for (let cy = startY; cy <= endY; cy++) {
      for (let cx = startX; cx <= endX; cx++) {
        const h1 = hash2D(cx, cy);
        const h2 = hash2D(cx + 19, cy - 31);
        const h3 = hash2D(cx - 47, cy + 13);

        const wx = cx * cellSize + h1 * (cellSize * 0.75);
        const wy = cy * cellSize + h2 * (cellSize * 0.75);

        // Subtle stone slab / crater patch
        if (h3 > 0.35) {
          ctx.fillStyle = h3 > 0.78 ? '#191D26' : '#161921';
          ctx.beginPath();
          ctx.ellipse(
            wx,
            wy,
            18 + h1 * 26,
            12 + h2 * 18,
            h3 * Math.PI,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }

        // Small scattered basalt pebbles
        const px = cx * cellSize + h2 * cellSize;
        const py = cy * cellSize + h3 * cellSize;
        ctx.fillStyle = h1 > 0.88 ? 'rgba(245, 158, 11, 0.14)' : '#212632';
        ctx.beginPath();
        ctx.arc(px, py, 2.2 + h1 * 2.8, 0, Math.PI * 2);
        ctx.fill();

        if (h2 > 0.65) {
          ctx.fillStyle = '#1D222D';
          ctx.beginPath();
          ctx.arc(px + 26 * h1, py - 18 * h3, 1.8 + h2 * 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  _drawBurnZones(ctx, engine) {
    for (const z of engine.burnZones) {
      const alpha = Math.min(1, z.life / 0.8) * 0.35;
      const grad = ctx.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.radius);
      grad.addColorStop(0, `rgba(251, 146, 60, ${alpha * 1.4})`);
      grad.addColorStop(0.7, `rgba(239, 68, 68, ${alpha})`);
      grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawSanctuaryAura(ctx, engine) {
    const sanc = engine.weapons.find((w) => w.id === 'sanctuary_pulse' && w.evolved);
    if (!sanc) return;
    const r = 115 * engine.getStats().areaMult;
    const pulse = 0.92 + Math.sin(engine.elapsed * 5) * 0.08;
    const grad = ctx.createRadialGradient(
      engine.player.x,
      engine.player.y,
      r * 0.3,
      engine.player.x,
      engine.player.y,
      r * pulse
    );
    grad.addColorStop(0, 'rgba(254, 240, 138, 0.03)');
    grad.addColorStop(0.85, 'rgba(251, 191, 36, 0.14)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(engine.player.x, engine.player.y, r * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawTelegraphs(ctx, engine) {
    for (const t of engine.telegraphs) {
      const alpha = 0.25 + 0.35 * (1 - t.life / t.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
      ctx.lineWidth = t.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.tx, t.ty);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(254, 202, 202, 0.65)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.tx, t.ty);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawCrates(ctx, engine) {
    for (const c of engine.crates) {
      ctx.save();
      ctx.translate(c.x, c.y);
      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(0, 12, 15, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crate box
      ctx.fillStyle = '#78350F';
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-13, -13, 26, 26, 4);
      ctx.fill();
      ctx.stroke();

      // Cross brace
      ctx.strokeStyle = '#B45309';
      ctx.beginPath();
      ctx.moveTo(-10, -10);
      ctx.lineTo(10, 10);
      ctx.moveTo(10, -10);
      ctx.lineTo(-10, 10);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawPickups(ctx, engine) {
    const t = engine.elapsed;
    for (const p of engine.pickups) {
      ctx.save();
      ctx.translate(p.x, p.y + Math.sin(t * 4 + p.id) * 2);

      if (p.kind === 'xp') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.radius);
        ctx.lineTo(p.radius * 0.78, 0);
        ctx.lineTo(0, p.radius);
        ctx.lineTo(-p.radius * 0.78, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath();
        ctx.moveTo(0, -p.radius * 0.65);
        ctx.lineTo(p.radius * 0.35, -p.radius * 0.1);
        ctx.lineTo(0, p.radius * 0.2);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'coin') {
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FEF3C7';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (p.kind === 'heal') {
        ctx.fillStyle = '#10B981';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ECFDF5';
        ctx.fillRect(-5, -1.8, 10, 3.6);
        ctx.fillRect(-1.8, -5, 3.6, 10);
      } else if (p.kind === 'magnet') {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 8, Math.PI, 0);
        ctx.stroke();
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(-10, 0, 4, 5);
        ctx.fillRect(6, 0, 4, 5);
      } else if (p.kind === 'bomb') {
        ctx.fillStyle = '#1E293B';
        ctx.beginPath();
        ctx.arc(0, 2, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(3, -8, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'chest') {
        // Glowing beacon
        ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
        ctx.beginPath();
        ctx.arc(0, 0, 22 + Math.sin(t * 6) * 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#B45309';
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-14, -10, 28, 20, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FDE047';
        ctx.fillRect(-3, -3, 6, 7);
      }
      ctx.restore();
    }
  }

  _drawAfterimages(ctx, engine) {
    for (const a of engine.afterimages) {
      const alpha = (a.life / a.maxLife) * 0.45;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = a.color;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawEnemies(ctx, engine) {
    for (const e of engine.enemies) {
      ctx.save();
      ctx.translate(e.x, e.y);

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, e.radius * 0.85, e.radius * 0.85, e.radius * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      const bob = Math.sin(e.animPhase) * 2;
      const bodyColor = e.hitFlash > 0 ? '#FFFFFF' : e.color;
      const accentColor = e.hitFlash > 0 ? '#FFFFFF' : e.accent;

      if (e.isElite || e.isBoss) {
        ctx.strokeStyle = e.isFinalBoss ? 'rgba(239,68,68,0.65)' : 'rgba(245,158,11,0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, e.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (e.shape === 'slime') {
        const squash = 1 + Math.sin(e.animPhase) * 0.1;
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.ellipse(0, 2, e.radius * squash, e.radius / squash, 0, Math.PI, 0);
        ctx.quadraticCurveTo(e.radius * squash, e.radius * 0.8, 0, e.radius * 0.8);
        ctx.quadraticCurveTo(-e.radius * squash, e.radius * 0.8, -e.radius * squash, 2);
        ctx.fill();
      } else if (e.shape === 'bat') {
        const flap = Math.sin(e.animPhase * 2) * 8;
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-e.radius * 1.4, -5 + flap);
        ctx.lineTo(-e.radius * 0.6, 6);
        ctx.lineTo(0, 4);
        ctx.lineTo(e.radius * 0.6, 6);
        ctx.lineTo(e.radius * 1.4, -5 + flap);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, e.radius * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.shape === 'golem' || e.shape === 'colossus') {
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.roundRect(-e.radius * 0.88, -e.radius * 0.88 + bob * 0.5, e.radius * 1.76, e.radius * 1.76, 6);
        ctx.fill();
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else if (e.shape === 'boss') {
        // Crowned sovereign silhouette
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(0, bob * 0.5, e.radius, 0, Math.PI * 2);
        ctx.fill();
        // Horns
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.moveTo(-18, -e.radius * 0.7);
        ctx.lineTo(-30, -e.radius * 1.35);
        ctx.lineTo(-6, -e.radius * 0.85);
        ctx.moveTo(18, -e.radius * 0.7);
        ctx.lineTo(30, -e.radius * 1.35);
        ctx.lineTo(6, -e.radius * 0.85);
        ctx.fill();
      } else {
        // Goblin, Wisp, Charger, Knight
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(0, bob * 0.6, e.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Eyes
      if (e.hitFlash <= 0) {
        const eyeOffX = e.facing * (e.radius * 0.25);
        ctx.fillStyle = e.isBoss ? '#FEF08A' : '#F8FAFC';
        ctx.beginPath();
        ctx.arc(eyeOffX - 4, -2 + bob * 0.5, e.isBoss ? 4.5 : 2.3, 0, Math.PI * 2);
        ctx.arc(eyeOffX + 4, -2 + bob * 0.5, e.isBoss ? 4.5 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Stun / Slow indicator
      if (e.stunTimer > 0) {
        ctx.strokeStyle = '#7DD3FC';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, -e.radius - 6, 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Boss/Elite mini HP bar
      if ((e.isBoss || e.isElite) && e.hp < e.maxHp) {
        const bw = e.radius * 2.2;
        const bh = 5;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(-bw / 2, -e.radius - 13, bw, bh);
        ctx.fillStyle = e.isBoss ? '#EF4444' : '#F59E0B';
        ctx.fillRect(-bw / 2, -e.radius - 13, bw * Math.max(0, e.hp / e.maxHp), bh);
      }

      ctx.restore();
    }
  }

  _drawPlayer(ctx, engine) {
    const p = engine.player;
    const stats = engine.getStats();
    ctx.save();
    ctx.translate(p.x, p.y);

    // Pickup radius faint ring
    ctx.strokeStyle = 'rgba(245, 240, 230, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, stats.pickupRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 14, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Blink on i-frames
    if (p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 0 && p.dashTimer <= 0) {
      ctx.globalAlpha = 0.55;
    }

    const bob = Math.sin(p.walkPhase) * 2.2;
    // Cape / Cloak
    ctx.fillStyle = engine.hero.color;
    ctx.beginPath();
    ctx.moveTo(-11, 2 + bob);
    ctx.lineTo(11, 2 + bob);
    ctx.lineTo(14, 14);
    ctx.lineTo(-14, 14);
    ctx.closePath();
    ctx.fill();

    // Core body
    ctx.fillStyle = p.hurtTimer > 0 ? '#FFFFFF' : '#F5F0E6';
    ctx.beginPath();
    ctx.arc(0, -2 + bob * 0.6, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = engine.hero.color;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Eyes / visor facing direction
    const vx = p.facingX * 5;
    const vy = p.facingY * 3;
    ctx.fillStyle = '#111317';
    ctx.beginPath();
    ctx.arc(vx - 3, -3 + vy + bob * 0.6, 2, 0, Math.PI * 2);
    ctx.arc(vx + 3, -3 + vy + bob * 0.6, 2, 0, Math.PI * 2);
    ctx.fill();

    // World HP bar under player
    const hpW = 36;
    const hpH = 5;
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(17, 19, 23, 0.85)';
    ctx.fillRect(-hpW / 2, 20, hpW, hpH);
    const ratio = Math.max(0, p.hp / p.maxHp);
    ctx.fillStyle = ratio > 0.4 ? '#10B981' : ratio > 0.2 ? '#F59E0B' : '#EF4444';
    ctx.fillRect(-hpW / 2, 20, hpW * ratio, hpH);

    ctx.restore();
  }

  _drawOrbitBlades(ctx, engine) {
    const orbit = engine.weapons.find((w) => w.id === 'orbit_blades');
    if (!orbit || !orbit.bladePositions) return;

    for (const b of orbit.bladePositions) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle + Math.PI / 2);

      ctx.fillStyle = b.evolved ? '#FDE047' : '#F59E0B';
      ctx.strokeStyle = '#FEF3C7';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (b.evolved) {
        // Chakram star
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
          ctx.lineTo(Math.cos(a + 0.45) * 7, Math.sin(a + 0.45) * 7);
        }
      } else {
        ctx.moveTo(0, -15);
        ctx.lineTo(7, 2);
        ctx.lineTo(0, 12);
        ctx.lineTo(-7, 2);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawProjectiles(ctx, engine) {
    for (const p of engine.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);

      if (p.kind === 'piercing_lance' || p.kind === 'dragon_lance') {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.rotate(ang);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(-10, -4.5);
        ctx.lineTo(-6, 0);
        ctx.lineTo(-10, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-4, -1.2, 14, 2.4);
      } else if (p.kind === 'boomerang' || p.kind === 'abyssal_scythe') {
        ctx.rotate(p.spin || 0);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.kind === 'abyssal_scythe' ? 5 : 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, -0.8, 1.8);
        ctx.stroke();
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'wind_slash') {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.rotate(ang);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, -1.1, 1.1);
        ctx.stroke();
      } else {
        // Ember bolt / Crimson meteor
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawEnemyProjectiles(ctx, engine) {
    for (const p of engine.enemyProjectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawPulses(ctx, engine) {
    for (const p of engine.pulseEffects) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.75;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.16;
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.restore();
    }
  }

  _drawLightning(ctx, engine) {
    for (const b of engine.lightningBolts) {
      const alpha = Math.max(0, b.life / b.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.thick;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      b.points.forEach((pt, idx) => {
        if (idx === 0) {
          ctx.moveTo(pt.x, pt.y);
        } else {
          const prev = b.points[idx - 1];
          const midX = (prev.x + pt.x) / 2 + (Math.random() - 0.5) * 18;
          const midY = (prev.y + pt.y) / 2 + (Math.random() - 0.5) * 18;
          ctx.lineTo(midX, midY);
          ctx.lineTo(pt.x, pt.y);
        }
      });
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx, engine) {
    for (const pt of engine.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawFloatingTexts(ctx, engine) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const ft of engine.floatingTexts) {
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.5);
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(13 * ft.scale)}px "Chakra Petch", "Noto Sans JP", sans-serif`;
      ctx.fillStyle = '#0B0D11';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  _drawJoystick(ctx, engine) {
    if (!engine.joystick.active) return;
    const { originX, originY, currentX, currentY } = engine.joystick;
    const maxDist = 52;
    const vx = currentX - originX;
    const vy = currentY - originY;
    const len = Math.hypot(vx, vy);
    const clampedLen = Math.min(maxDist, len);
    const knobX = len > 0 ? originX + (vx / len) * clampedLen : originX;
    const knobY = len > 0 ? originY + (vy / len) * clampedLen : originY;

    ctx.save();
    ctx.strokeStyle = 'rgba(245, 240, 230, 0.28)';
    ctx.fillStyle = 'rgba(17, 19, 23, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(originX, originY, maxDist, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.beginPath();
    ctx.arc(knobX, knobY, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
