import {
  HEROES,
  WEAPONS,
  PASSIVES,
  ENEMY_TYPES,
  RUN_DURATION_SEC,
  getWaveConfig,
} from './data.js';

const MAX_WEAPON_SLOTS = 4;
const MAX_PASSIVE_SLOTS = 4;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export class GameEngine {
  constructor({ heroId = 'kai', saveData = null, callbacks = {} } = {}) {
    this.callbacks = callbacks;
    this.saveData = saveData || { forge: {} };
    this.hero = HEROES.find((h) => h.id === heroId) || HEROES[0];

    this.reset(heroId);
  }

  reset(heroId = this.hero.id) {
    this.hero = HEROES.find((h) => h.id === heroId) || HEROES[0];
    const forge = this.saveData?.forge || {};

    this.state = 'playing'; // 'playing' | 'levelup' | 'paused' | 'chest' | 'victory' | 'gameover'
    this.elapsed = 0;
    this.endlessMode = false;
    this.bossSpawned = false;
    this.minibossSpawned = false;
    this.eliteScheduleIndex = 0;
    this.nextEndlessEliteSec = 360;

    // Player state
    const maxHp = Math.round(100 + (this.hero.bonuses.maxHpBonus || 0) + (forge.vitality || 0) * 18);
    this.player = {
      x: 0,
      y: 0,
      radius: 15,
      hp: maxHp,
      maxHp,
      facingX: 1,
      facingY: 0,
      walkPhase: 0,
      hurtTimer: 0,
      invulnTimer: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 1,
      dashDirY: 0,
      level: 1,
      xp: 0,
      xpToNext: 12,
      kills: 0,
      coins: 0,
      revivalsLeft: forge.revival || 0,
      sanctuaryHealCounter: 0,
    };

    // Input state
    this.joystick = {
      active: false,
      originX: 0,
      originY: 0,
      currentX: 0,
      currentY: 0,
      dx: 0,
      dy: 0,
      mag: 0,
    };
    this.keys = new Set();

    // Inventory
    this.weapons = [
      {
        id: this.hero.weaponId,
        level: 1,
        evolved: false,
        cooldownTimer: 0.25,
        orbitAngle: 0,
        windSlashTimer: 0,
        auraTickTimer: 0,
      },
    ];
    this.passives = {}; // id -> level

    // Entities
    this.enemies = [];
    this.projectiles = [];
    this.enemyProjectiles = [];
    this.pickups = []; // xp, coin, heal, magnet, bomb, chest
    this.crates = [];
    this.burnZones = [];
    this.pulseEffects = [];
    this.lightningBolts = [];
    this.particles = [];
    this.floatingTexts = [];
    this.afterimages = [];
    this.telegraphs = [];

    // Timers & VFX
    this.spawnAccumulator = 0;
    this.crateTimer = 5;
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.banner = null; // { text, subtext, color, timer, maxTimer }
    this.pendingChoices = [];
    this.lastChestReward = null;
    this.nextEntityId = 1;

    // Seed initial crates nearby
    for (let i = 0; i < 3; i++) {
      this._spawnCrate();
    }
  }

  getStats() {
    const forge = this.saveData?.forge || {};
    const b = this.hero.bonuses;

    const pSwift = this.passives.swift_boots || 0;
    const pBlast = this.passives.blast_sigil || 0;
    const pPrism = this.passives.resonance_prism || 0;
    const pBracer = this.passives.titan_bracer || 0;
    const pVital = this.passives.vitality_charm || 0;
    const pMagnet = this.passives.magnet_compass || 0;

    const maxHp = Math.round(
      100 + (b.maxHpBonus || 0) + (forge.vitality || 0) * 18 + pVital * 20
    );
    const moveSpeed =
      170 *
      (b.moveSpeedMult || 1) *
      (1 + (forge.agility || 0) * 0.05) *
      (1 + pSwift * 0.1);
    const damageMult = (1 + (forge.might || 0) * 0.08) * (1 + pBracer * 0.15);
    const areaMult = 1 + pBlast * 0.14;
    const cooldownMult = Math.max(0.45, (b.cooldownMult || 1) * Math.pow(0.91, pPrism));
    const pickupRadius =
      76 *
      (b.pickupRadiusMult || 1) *
      (1 + (forge.greed || 0) * 0.15) *
      (1 + pMagnet * 0.35);
    const xpMult = 1 + pMagnet * 0.1;
    const coinMult = 1 + (forge.greed || 0) * 0.15;
    const hpRegen = pVital * 0.6;
    const dashMaxCd = Math.max(1.3, 2.5 * (1 - (forge.agility || 0) * 0.06));

    return {
      maxHp,
      moveSpeed,
      damageMult,
      areaMult,
      cooldownMult,
      pickupRadius,
      xpMult,
      coinMult,
      hpRegen,
      dashMaxCd,
    };
  }

  setJoystick(active, originX = 0, originY = 0, currentX = 0, currentY = 0) {
    this.joystick.active = active;
    if (!active) {
      this.joystick.dx = 0;
      this.joystick.dy = 0;
      this.joystick.mag = 0;
      return;
    }
    this.joystick.originX = originX;
    this.joystick.originY = originY;
    this.joystick.currentX = currentX;
    this.joystick.currentY = currentY;
    const maxDist = 52;
    const vx = currentX - originX;
    const vy = currentY - originY;
    const len = Math.hypot(vx, vy);
    if (len < 4) {
      this.joystick.dx = 0;
      this.joystick.dy = 0;
      this.joystick.mag = 0;
    } else {
      const mag = Math.min(1, len / maxDist);
      this.joystick.dx = vx / len;
      this.joystick.dy = vy / len;
      this.joystick.mag = mag;
    }
  }

  setKey(code, isDown) {
    if (isDown) {
      this.keys.add(code);
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.triggerDash();
      }
    } else {
      this.keys.delete(code);
    }
  }

  triggerDash() {
    if (this.state !== 'playing') return false;
    if (this.player.dashCooldown > 0 || this.player.dashTimer > 0) return false;
    const stats = this.getStats();
    const move = this._getMoveVector();
    let dx = move.x;
    let dy = move.y;
    if (Math.hypot(dx, dy) < 0.05) {
      dx = this.player.facingX;
      dy = this.player.facingY;
    }
    const len = Math.hypot(dx, dy) || 1;
    this.player.dashDirX = dx / len;
    this.player.dashDirY = dy / len;
    this.player.dashTimer = 0.2;
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.34);
    this.player.dashCooldown = stats.dashMaxCd;
    this._emit('dash');
    this._spawnBurst(this.player.x, this.player.y, this.hero.accent, 10, 140);
    return true;
  }

  pause() {
    if (this.state === 'playing') {
      this.state = 'paused';
    }
  }

  resume() {
    if (this.state === 'paused') {
      this.state = 'playing';
    }
  }

  continueEndless() {
    if (this.state === 'victory') {
      this.endlessMode = true;
      this.state = 'playing';
      this._showBanner('ENDLESS OVERDRIVE', '限界突破モード突入！', '#F59E0B', 2.8);
    }
  }

  _emit(event, payload) {
    this.callbacks?.onEvent?.(event, payload);
  }

  _showBanner(text, subtext, color = '#FBBF24', duration = 2.6) {
    this.banner = { text, subtext, color, timer: duration, maxTimer: duration };
  }

  _addShake(intensity, time = 0.18) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  _getMoveVector() {
    let x = 0;
    let y = 0;
    if (this.joystick.active && this.joystick.mag > 0) {
      x += this.joystick.dx * this.joystick.mag;
      y += this.joystick.dy * this.joystick.mag;
    }
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (kx !== 0 || ky !== 0) {
      const kLen = Math.hypot(kx, ky);
      x = kx / kLen;
      y = ky / kLen;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  update(rawDt) {
    if (this.state !== 'playing') return;
    const dt = Math.min(0.05, Math.max(0, rawDt));
    if (dt === 0) return;

    this.elapsed += dt;
    const stats = this.getStats();

    // Sync maxHp if vitality passive leveled up
    if (this.player.maxHp !== stats.maxHp) {
      const diff = stats.maxHp - this.player.maxHp;
      this.player.maxHp = stats.maxHp;
      if (diff > 0) this.player.hp = Math.min(this.player.maxHp, this.player.hp + diff);
    }

    // Regen
    if (stats.hpRegen > 0 && this.player.hp < this.player.maxHp) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + stats.hpRegen * dt);
    }

    // Timers
    if (this.player.hurtTimer > 0) this.player.hurtTimer = Math.max(0, this.player.hurtTimer - dt);
    if (this.player.invulnTimer > 0) this.player.invulnTimer = Math.max(0, this.player.invulnTimer - dt);
    if (this.player.dashCooldown > 0) this.player.dashCooldown = Math.max(0, this.player.dashCooldown - dt);
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    this._updatePlayerMovement(dt, stats);
    this._updateSpawning(dt);
    this._updateWeapons(dt, stats);
    this._updateProjectiles(dt, stats);
    this._updateBurnZones(dt, stats);
    this._updateEnemies(dt, stats);
    this._updateEnemyProjectiles(dt);
    this._updatePickups(dt, stats);
    this._updateVFX(dt);
  }

  _updatePlayerMovement(dt, stats) {
    if (this.player.dashTimer > 0) {
      this.player.dashTimer = Math.max(0, this.player.dashTimer - dt);
      const dashSpeed = 580;
      this.player.x += this.player.dashDirX * dashSpeed * dt;
      this.player.y += this.player.dashDirY * dashSpeed * dt;
      this.player.walkPhase += dt * 20;

      // Afterimage
      if (Math.random() < 0.75) {
        this.afterimages.push({
          x: this.player.x,
          y: this.player.y,
          color: this.hero.color,
          life: 0.22,
          maxLife: 0.22,
        });
      }

      // Dash impact damage
      for (const e of this.enemies) {
        if (e.dashHitGrace > 0) continue;
        const r = this.player.radius + e.radius + 10;
        if (distSq(this.player.x, this.player.y, e.x, e.y) <= r * r) {
          e.dashHitGrace = 0.25;
          this._damageEnemy(e, 18 * stats.damageMult, this.player.dashDirX, this.player.dashDirY, 220, false);
        }
      }
      return;
    }

    const move = this._getMoveVector();
    const mag = Math.hypot(move.x, move.y);
    if (mag > 0.02) {
      this.player.x += move.x * stats.moveSpeed * dt;
      this.player.y += move.y * stats.moveSpeed * dt;
      this.player.facingX = move.x / mag;
      this.player.facingY = move.y / mag;
      this.player.walkPhase += dt * 11 * Math.max(0.5, mag);
    }
  }

  _updateSpawning(dt) {
    // Scheduled Elites, MiniBoss, Final Boss
    const eliteTimes = [70, 165, 230];
    if (
      this.eliteScheduleIndex < eliteTimes.length &&
      this.elapsed >= eliteTimes[this.eliteScheduleIndex]
    ) {
      this.eliteScheduleIndex++;
      this._spawnEnemy('elite', 1.0 + this.elapsed / 180);
      this._showBanner('ELITE APPROACHING', '魔導騎士が出現！宝箱を奪え！', '#F59E0B', 2.4);
      this._emit('bossWarn');
    }

    if (!this.minibossSpawned && this.elapsed >= 150) {
      this.minibossSpawned = true;
      this._spawnEnemy('miniboss', 1.35);
      this._showBanner('MID-BOSS APPEAR', '鉄甲のガーディアンが出現！', '#FB923C', 2.8);
      this._emit('bossWarn');
    }

    if (!this.bossSpawned && this.elapsed >= RUN_DURATION_SEC) {
      this.bossSpawned = true;
      this._spawnEnemy('boss', 1.0);
      this._showBanner('FINAL BOSS', '灼熱の魔王・イグニス 降臨！', '#EF4444', 3.4);
      this._emit('bossWarn');
      this._addShake(8, 0.35);
    }

    if (this.endlessMode && this.elapsed >= this.nextEndlessEliteSec) {
      this.nextEndlessEliteSec += 55;
      this._spawnEnemy('elite', 2.2 + (this.elapsed - 300) / 90);
    }

    // Normal wave spawning
    const wave = getWaveConfig(this.elapsed);
    this.spawnAccumulator += wave.rate * dt;
    while (this.spawnAccumulator >= 1) {
      this.spawnAccumulator -= 1;
      if (this.enemies.length < wave.maxEnemies) {
        const typeId = wave.pool[Math.floor(Math.random() * wave.pool.length)];
        this._spawnEnemy(typeId, wave.hpScale);
      }
    }

    // Crates
    this.crateTimer -= dt;
    if (this.crateTimer <= 0) {
      this.crateTimer = 11;
      // Prune far crates
      this.crates = this.crates.filter(
        (c) => distSq(c.x, c.y, this.player.x, this.player.y) < 1600 * 1600
      );
      if (this.crates.length < 6) {
        this._spawnCrate();
      }
    }
  }

  _spawnEnemy(typeId, hpScale = 1) {
    const def = ENEMY_TYPES[typeId];
    if (!def) return null;
    const angle = randRange(0, Math.PI * 2);
    const dist = def.isBoss ? 340 : randRange(250, 380);
    const hp = Math.round(def.hp * hpScale);
    const enemy = {
      id: this.nextEntityId++,
      typeId,
      name: def.name,
      x: this.player.x + Math.cos(angle) * dist,
      y: this.player.y + Math.sin(angle) * dist,
      vx: 0,
      vy: 0,
      radius: def.radius,
      hp,
      maxHp: hp,
      speed: def.speed,
      damage: def.damage,
      xp: def.xp,
      color: def.color,
      accent: def.accent,
      shape: def.shape,
      knockbackRes: def.knockbackRes || 0,
      isElite: Boolean(def.isElite),
      isBoss: Boolean(def.isBoss),
      isFinalBoss: Boolean(def.isFinalBoss),
      dropsChest: Boolean(def.dropsChest),
      ranged: Boolean(def.ranged),
      canCharge: Boolean(def.canCharge),
      hitFlash: 0,
      orbitHitGrace: 0,
      dashHitGrace: 0,
      stunTimer: 0,
      slowTimer: 0,
      aiTimer: randRange(1.2, 2.8),
      aiState: 'chase', // 'chase' | 'telegraph' | 'charge'
      chargeVx: 0,
      chargeVy: 0,
      bossPhaseTimer: 2.5,
      bossPatternIdx: 0,
      facing: 1,
      animPhase: randRange(0, Math.PI * 2),
    };
    this.enemies.push(enemy);
    return enemy;
  }

  _spawnCrate() {
    const angle = randRange(0, Math.PI * 2);
    const dist = randRange(240, 520);
    const kinds = ['heal', 'coin', 'coin', 'magnet', 'bomb'];
    const reward = kinds[Math.floor(Math.random() * kinds.length)];
    this.crates.push({
      id: this.nextEntityId++,
      x: this.player.x + Math.cos(angle) * dist,
      y: this.player.y + Math.sin(angle) * dist,
      radius: 16,
      hp: 1,
      reward,
      wobble: randRange(0, Math.PI * 2),
    });
  }

  _findNearestEnemy(fromX, fromY, maxRange = Infinity, excludeSet = null) {
    let best = null;
    let bestDistSq = maxRange * maxRange;
    for (const e of this.enemies) {
      if (excludeSet && excludeSet.has(e.id)) continue;
      const d2 = distSq(fromX, fromY, e.x, e.y);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = e;
      }
    }
    return best;
  }

  _updateWeapons(dt, stats) {
    for (const w of this.weapons) {
      if (w.id === 'orbit_blades') {
        const bladeCount = w.evolved ? 6 : 1 + Math.ceil(w.level * 0.8) + (w.level === 5 ? 1 : 0);
        // lv1:2, lv2:3, lv3:4, lv4:4, lv5:5, evolved:6 -> cleaner mapping:
        const counts = [0, 2, 3, 3, 4, 5];
        const count = w.evolved ? 6 : counts[w.level];
        const orbitSpeed = (w.evolved ? 4.8 : 2.7 + w.level * 0.28) / Math.max(0.7, stats.cooldownMult);
        const radius = (w.evolved ? 94 : 68 + w.level * 6) * stats.areaMult;
        const damage = (w.evolved ? 34 : 15 + w.level * 5) * stats.damageMult;
        w.orbitAngle = (w.orbitAngle + orbitSpeed * dt) % (Math.PI * 2);

        w.bladePositions = [];
        for (let i = 0; i < count; i++) {
          const ang = w.orbitAngle + (i * Math.PI * 2) / count;
          const bx = this.player.x + Math.cos(ang) * radius;
          const by = this.player.y + Math.sin(ang) * radius;
          w.bladePositions.push({ x: bx, y: by, angle: ang, evolved: w.evolved });

          const hitR = (w.evolved ? 20 : 15) * stats.areaMult;
          for (const e of this.enemies) {
            if (e.orbitHitGrace > 0) continue;
            const r = hitR + e.radius;
            if (distSq(bx, by, e.x, e.y) <= r * r) {
              e.orbitHitGrace = w.evolved ? 0.2 : 0.34;
              const kx = bx - this.player.x;
              const ky = by - this.player.y;
              this._damageEnemy(e, damage, kx, ky, w.evolved ? 170 : 110, w.evolved && Math.random() < 0.25);
            }
          }
          for (let ci = this.crates.length - 1; ci >= 0; ci--) {
            const c = this.crates[ci];
            if (distSq(bx, by, c.x, c.y) <= (hitR + c.radius) ** 2) {
              this._breakCrate(ci);
            }
          }
        }

        if (w.evolved) {
          w.windSlashTimer -= dt;
          if (w.windSlashTimer <= 0) {
            w.windSlashTimer = 1.05 * stats.cooldownMult;
            const target = this._findNearestEnemy(this.player.x, this.player.y, 420);
            const ang = target
              ? Math.atan2(target.y - this.player.y, target.x - this.player.x)
              : Math.atan2(this.player.facingY, this.player.facingX);
            this._spawnProjectile({
              kind: 'wind_slash',
              x: this.player.x,
              y: this.player.y,
              vx: Math.cos(ang) * 430,
              vy: Math.sin(ang) * 430,
              radius: 18 * stats.areaMult,
              damage: 28 * stats.damageMult,
              pierce: 4,
              life: 1.1,
              color: '#FDE047',
            });
          }
        }
        continue;
      }

      if (w.id === 'sanctuary_pulse' && w.evolved) {
        w.auraTickTimer -= dt;
        if (w.auraTickTimer <= 0) {
          w.auraTickTimer = 0.4;
          const auraR = 115 * stats.areaMult;
          for (const e of this.enemies) {
            if (distSq(this.player.x, this.player.y, e.x, e.y) <= (auraR + e.radius) ** 2) {
              this._damageEnemy(e, 14 * stats.damageMult, e.x - this.player.x, e.y - this.player.y, 40, false);
              e.slowTimer = Math.max(e.slowTimer, 0.6);
            }
          }
        }
      }

      w.cooldownTimer -= dt;
      if (w.cooldownTimer > 0) continue;

      if (w.id === 'ember_bolts') {
        const baseCd = w.evolved ? 0.68 : 1.18 - w.level * 0.09;
        w.cooldownTimer = baseCd * stats.cooldownMult;
        const count = w.evolved ? 4 : w.level === 1 ? 1 : w.level < 4 ? 2 : 3;
        const dmg = (w.evolved ? 42 : 20 + w.level * 6) * stats.damageMult;
        const aoeR = (w.evolved ? 72 : 38 + w.level * 5) * stats.areaMult;

        const used = new Set();
        for (let i = 0; i < count; i++) {
          let target = this._findNearestEnemy(this.player.x, this.player.y, 480, used);
          if (!target) target = this._findNearestEnemy(this.player.x, this.player.y, 520);
          if (target) used.add(target.id);
          const ang = target
            ? Math.atan2(target.y - this.player.y, target.x - this.player.x)
            : Math.atan2(this.player.facingY, this.player.facingX) + (i - (count - 1) / 2) * 0.4;
          this._spawnProjectile({
            kind: w.evolved ? 'crimson_meteor' : 'ember_bolt',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(ang) * (w.evolved ? 380 : 320),
            vy: Math.sin(ang) * (w.evolved ? 380 : 320),
            speed: w.evolved ? 380 : 320,
            homing: true,
            radius: (w.evolved ? 13 : 9) * stats.areaMult,
            damage: dmg,
            aoeRadius: aoeR,
            pierce: w.evolved ? 2 : 1,
            life: 2.0,
            color: w.evolved ? '#FB7185' : '#EF4444',
            spawnBurn: w.evolved,
          });
        }
      } else if (w.id === 'chain_arc') {
        const baseCd = w.evolved ? 0.85 : 1.35 - w.level * 0.1;
        w.cooldownTimer = baseCd * stats.cooldownMult;
        const chains = w.evolved ? 7 : w.level === 1 ? 2 : w.level < 4 ? 3 : 5;
        const shots = w.evolved ? 2 : w.level >= 4 ? 2 : 1;
        const dmg = (w.evolved ? 40 : 19 + w.level * 6) * stats.damageMult;
        const jumpRange = (w.evolved ? 230 : 165 + w.level * 12) * stats.areaMult;

        for (let s = 0; s < shots; s++) {
          const hitSet = new Set();
          let currX = this.player.x;
          let currY = this.player.y;
          const first = this._findNearestEnemy(currX, currY, 360, hitSet);
          if (!first) continue;

          const points = [{ x: currX, y: currY }];
          let current = first;
          for (let c = 0; c < chains && current; c++) {
            hitSet.add(current.id);
            points.push({ x: current.x, y: current.y });
            const isCrit = Math.random() < (w.evolved ? 0.3 : 0.12);
            this._damageEnemy(
              current,
              dmg * Math.pow(0.92, c),
              current.x - currX,
              current.y - currY,
              w.level >= 5 || w.evolved ? 90 : 30,
              isCrit
            );
            if (w.evolved && Math.random() < 0.45) {
              current.stunTimer = Math.max(current.stunTimer, 0.35);
            }
            currX = current.x;
            currY = current.y;
            current = this._findNearestEnemy(currX, currY, jumpRange, hitSet);
          }
          this.lightningBolts.push({
            points,
            color: w.evolved ? '#7DD3FC' : '#38BDF8',
            life: 0.22,
            maxLife: 0.22,
            thick: w.evolved ? 4 : 2.6,
          });
        }
      } else if (w.id === 'piercing_lance') {
        const baseCd = w.evolved ? 0.72 : 1.2 - w.level * 0.08;
        w.cooldownTimer = baseCd * stats.cooldownMult;
        const count = w.evolved || w.level >= 5 ? 3 : w.level >= 3 ? 2 : 1;
        const pierce = w.evolved ? 14 : 3 + w.level * 1.5;
        const dmg = (w.evolved ? 48 : 24 + w.level * 7) * stats.damageMult;
        const critChance = w.evolved ? 0.5 : w.level >= 4 ? 0.35 : 0.15;

        const target = this._findNearestEnemy(this.player.x, this.player.y, 440);
        const baseAng = target
          ? Math.atan2(target.y - this.player.y, target.x - this.player.x)
          : Math.atan2(this.player.facingY, this.player.facingX);

        const spread = 0.22;
        for (let i = 0; i < count; i++) {
          const ang = baseAng + (i - (count - 1) / 2) * spread;
          const speed = w.evolved ? 640 : 480 + w.level * 25;
          this._spawnProjectile({
            kind: w.evolved ? 'dragon_lance' : 'piercing_lance',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            radius: (w.evolved ? 10 : 7) * stats.areaMult,
            damage: dmg,
            critChance,
            pierce: Math.round(pierce),
            life: 1.35,
            color: w.evolved ? '#5EEAD4' : '#2DD4BF',
          });
        }
      } else if (w.id === 'sanctuary_pulse') {
        const baseCd = w.evolved ? 1.5 : 2.55 - w.level * 0.18;
        w.cooldownTimer = baseCd * stats.cooldownMult;
        const radius = (w.evolved ? 225 : 118 + w.level * 18) * stats.areaMult;
        const dmg = (w.evolved ? 52 : 20 + w.level * 7) * stats.damageMult;
        const kb = w.evolved ? 240 : 140 + w.level * 15;

        this.pulseEffects.push({
          x: this.player.x,
          y: this.player.y,
          maxRadius: radius,
          radius: 16,
          color: w.evolved ? '#FEF08A' : '#FBBF24',
          life: 0.38,
          maxLife: 0.38,
        });

        for (const e of this.enemies) {
          const d2 = distSq(this.player.x, this.player.y, e.x, e.y);
          if (d2 <= (radius + e.radius) ** 2) {
            this._damageEnemy(
              e,
              dmg,
              e.x - this.player.x,
              e.y - this.player.y,
              kb,
              w.evolved && Math.random() < 0.25
            );
            if (w.level >= 3 || w.evolved) {
              e.slowTimer = Math.max(e.slowTimer, 1.6);
            }
          }
        }
        for (let ci = this.crates.length - 1; ci >= 0; ci--) {
          const c = this.crates[ci];
          if (distSq(this.player.x, this.player.y, c.x, c.y) <= (radius + c.radius) ** 2) {
            this._breakCrate(ci);
          }
        }
      } else if (w.id === 'reaper_boomerang') {
        const baseCd = w.evolved ? 1.25 : 1.9 - w.level * 0.12;
        w.cooldownTimer = baseCd * stats.cooldownMult;
        const count = w.evolved ? 4 : w.level === 1 ? 1 : w.level < 4 ? 2 : 3;
        const dmg = (w.evolved ? 42 : 20 + w.level * 6) * stats.damageMult;
        const target = this._findNearestEnemy(this.player.x, this.player.y, 440);
        const baseAng = target
          ? Math.atan2(target.y - this.player.y, target.x - this.player.x)
          : Math.atan2(this.player.facingY, this.player.facingX);

        for (let i = 0; i < count; i++) {
          const ang = baseAng + (i * Math.PI * 2) / count;
          const speed = w.evolved ? 420 : 340;
          this._spawnProjectile({
            kind: w.evolved ? 'abyssal_scythe' : 'boomerang',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            radius: (w.evolved ? 22 : 14 + w.level * 1.4) * stats.areaMult,
            damage: dmg,
            pierce: 999,
            life: w.evolved ? 1.7 : 1.35,
            maxLife: w.evolved ? 1.7 : 1.35,
            age: 0,
            spin: 0,
            boomerang: true,
            color: w.evolved ? '#FDE68A' : '#E2E8F0',
            hitCooldowns: new Map(),
          });
        }
      }
    }
  }

  _spawnProjectile(proj) {
    this.projectiles.push({
      id: this.nextEntityId++,
      hitIds: new Set(),
      ...proj,
    });
  }

  _updateProjectiles(dt, stats) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.age = (p.age || 0) + dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.homing) {
        const target = this._findNearestEnemy(p.x, p.y, 340, p.hitIds);
        if (target) {
          const desired = Math.atan2(target.y - p.y, target.x - p.x);
          const curr = Math.atan2(p.vy, p.vx);
          let diff = desired - curr;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextAng = curr + clamp(diff, -5.5 * dt, 5.5 * dt);
          p.vx = Math.cos(nextAng) * p.speed;
          p.vy = Math.sin(nextAng) * p.speed;
        }
      }

      if (p.boomerang) {
        p.spin += dt * 15;
        // Return toward player after 0.45s
        if (p.age > 0.42) {
          const dx = this.player.x - p.x;
          const dy = this.player.y - p.y;
          const len = Math.hypot(dx, dy) || 1;
          const accel = p.kind === 'abyssal_scythe' ? 980 : 820;
          p.vx += (dx / len) * accel * dt;
          p.vy += (dy / len) * accel * dt;
          if (p.age > 0.7 && len < 22) {
            this.projectiles.splice(i, 1);
            continue;
          }
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Crates collision
      for (let ci = this.crates.length - 1; ci >= 0; ci--) {
        const c = this.crates[ci];
        if (distSq(p.x, p.y, c.x, c.y) <= (p.radius + c.radius) ** 2) {
          this._breakCrate(ci);
        }
      }

      // Enemy collision
      let removed = false;
      for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
        const e = this.enemies[ei];
        if (p.boomerang) {
          const lastHit = p.hitCooldowns.get(e.id) || 0;
          if (p.age - lastHit < 0.26) continue;
        } else if (p.hitIds.has(e.id)) {
          continue;
        }

        const r = p.radius + e.radius;
        if (distSq(p.x, p.y, e.x, e.y) <= r * r) {
          if (p.boomerang) {
            p.hitCooldowns.set(e.id, p.age);
          } else {
            p.hitIds.add(e.id);
          }

          if (p.aoeRadius) {
            this._triggerAoeExplosion(p, stats);
          } else {
            const isCrit = p.critChance ? Math.random() < p.critChance : false;
            const dmg = isCrit ? p.damage * 2 : p.damage;
            this._damageEnemy(e, dmg, p.vx, p.vy, 75, isCrit);
          }

          p.pierce -= 1;
          if (p.pierce <= 0) {
            this.projectiles.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;
    }
  }

  _triggerAoeExplosion(p, stats) {
    this.pulseEffects.push({
      x: p.x,
      y: p.y,
      maxRadius: p.aoeRadius,
      radius: 10,
      color: p.color,
      life: 0.24,
      maxLife: 0.24,
    });
    this._spawnBurst(p.x, p.y, p.color, 8, 120);
    for (const e of this.enemies) {
      if (distSq(p.x, p.y, e.x, e.y) <= (p.aoeRadius + e.radius) ** 2) {
        this._damageEnemy(
          e,
          p.damage,
          e.x - p.x,
          e.y - p.y,
          90,
          Math.random() < 0.15
        );
      }
    }
    if (p.spawnBurn) {
      this.burnZones.push({
        x: p.x,
        y: p.y,
        radius: p.aoeRadius * 0.8,
        damage: 14 * stats.damageMult,
        life: 2.2,
        tickTimer: 0.1,
      });
    }
  }

  _updateBurnZones(dt) {
    for (let i = this.burnZones.length - 1; i >= 0; i--) {
      const z = this.burnZones[i];
      z.life -= dt;
      if (z.life <= 0) {
        this.burnZones.splice(i, 1);
        continue;
      }
      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.35;
        for (const e of this.enemies) {
          if (distSq(z.x, z.y, e.x, e.y) <= (z.radius + e.radius) ** 2) {
            this._damageEnemy(e, z.damage, 0, 0, 0, false);
          }
        }
      }
    }
  }

  _updateEnemies(dt, stats) {
    const px = this.player.x;
    const py = this.player.y;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.orbitHitGrace > 0) e.orbitHitGrace = Math.max(0, e.orbitHitGrace - dt);
      if (e.dashHitGrace > 0) e.dashHitGrace = Math.max(0, e.dashHitGrace - dt);
      if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
      if (e.stunTimer > 0) {
        e.stunTimer = Math.max(0, e.stunTimer - dt);
        continue;
      }

      const dx = px - e.x;
      const dy = py - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      e.facing = dx >= 0 ? 1 : -1;
      e.animPhase += dt * 8;

      // Despawn very distant normal enemies and recycle them near player
      if (!e.isBoss && !e.isElite && dist > 1100) {
        const ang = randRange(0, Math.PI * 2);
        e.x = px + Math.cos(ang) * 440;
        e.y = py + Math.sin(ang) * 440;
        continue;
      }

      const slowFactor = e.slowTimer > 0 ? 0.55 : 1;

      if (e.isBoss) {
        this._updateBossAI(e, dt, dx, dy, dist, slowFactor);
      } else if (e.canCharge) {
        this._updateChargerAI(e, dt, dx, dy, dist, slowFactor);
      } else if (e.ranged) {
        this._updateRangedAI(e, dt, dx, dy, dist, slowFactor);
      } else {
        e.x += (dx / dist) * e.speed * slowFactor * dt;
        e.y += (dy / dist) * e.speed * slowFactor * dt;
      }

      // Apply knockback decay
      if (Math.abs(e.vx) > 1 || Math.abs(e.vy) > 1) {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vx *= Math.pow(0.002, dt);
        e.vy *= Math.pow(0.002, dt);
      }

      // Simple soft separation against nearby enemies
      for (let j = i - 1; j >= Math.max(0, i - 14); j--) {
        const o = this.enemies[j];
        const sx = e.x - o.x;
        const sy = e.y - o.y;
        const minR = (e.radius + o.radius) * 0.85;
        const d2 = sx * sx + sy * sy;
        if (d2 > 0.01 && d2 < minR * minR) {
          const d = Math.sqrt(d2);
          const push = (minR - d) * 0.45;
          const nx = sx / d;
          const ny = sy / d;
          e.x += nx * push;
          e.y += ny * push;
          o.x -= nx * push;
          o.y -= ny * push;
        }
      }

      // Player contact damage
      const hitDist = this.player.radius + e.radius - 3;
      if (distSq(this.player.x, this.player.y, e.x, e.y) <= hitDist * hitDist) {
        this._damagePlayer(e.damage);
      }
    }

    // Remove dead enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].hp <= 0) {
        this._handleEnemyDeath(this.enemies[i], stats);
        this.enemies.splice(i, 1);
      }
    }
  }

  _updateRangedAI(e, dt, dx, dy, dist, slowFactor) {
    if (dist > 250) {
      e.x += (dx / dist) * e.speed * slowFactor * dt;
      e.y += (dy / dist) * e.speed * slowFactor * dt;
    } else if (dist < 160) {
      e.x -= (dx / dist) * e.speed * 0.5 * dt;
      e.y -= (dy / dist) * e.speed * 0.5 * dt;
    }
    e.aiTimer -= dt;
    if (e.aiTimer <= 0 && dist < 390) {
      e.aiTimer = 2.6;
      const ang = Math.atan2(dy, dx);
      this.enemyProjectiles.push({
        x: e.x,
        y: e.y,
        vx: Math.cos(ang) * 185,
        vy: Math.sin(ang) * 185,
        radius: 6.5,
        damage: e.damage,
        color: '#38BDF8',
        life: 3.0,
      });
    }
  }

  _updateChargerAI(e, dt, dx, dy, dist, slowFactor) {
    if (e.aiState === 'chase') {
      e.x += (dx / dist) * e.speed * slowFactor * dt;
      e.y += (dy / dist) * e.speed * slowFactor * dt;
      e.aiTimer -= dt;
      if (e.aiTimer <= 0 && dist < 270) {
        e.aiState = 'telegraph';
        e.aiTimer = 0.78;
        const ang = Math.atan2(dy, dx);
        e.chargeVx = Math.cos(ang) * 340;
        e.chargeVy = Math.sin(ang) * 340;
        this.telegraphs.push({
          kind: 'line',
          x: e.x,
          y: e.y,
          tx: e.x + Math.cos(ang) * 230,
          ty: e.y + Math.sin(ang) * 230,
          width: e.radius * 1.4,
          life: 0.78,
          maxLife: 0.78,
        });
      }
    } else if (e.aiState === 'telegraph') {
      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        e.aiState = 'charge';
        e.aiTimer = 0.55;
      }
    } else if (e.aiState === 'charge') {
      e.x += e.chargeVx * dt;
      e.y += e.chargeVy * dt;
      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        e.aiState = 'chase';
        e.aiTimer = 2.8;
      }
    }
  }

  _updateBossAI(e, dt, dx, dy, dist, slowFactor) {
    if (e.aiState === 'charge') {
      e.x += e.chargeVx * dt;
      e.y += e.chargeVy * dt;
      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        e.aiState = 'chase';
      }
      return;
    }

    if (e.aiState === 'telegraph') {
      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        e.aiState = 'charge';
        e.aiTimer = 0.55;
      }
      return;
    }

    e.x += (dx / dist) * e.speed * slowFactor * dt;
    e.y += (dy / dist) * e.speed * slowFactor * dt;

    e.bossPhaseTimer -= dt;
    if (e.bossPhaseTimer <= 0) {
      e.bossPhaseTimer = e.isFinalBoss ? 2.5 : 3.2;
      const pattern = e.bossPatternIdx % 3;
      e.bossPatternIdx++;

      if (pattern === 0) {
        // Radial ember ring
        const count = e.isFinalBoss ? 12 : 8;
        const baseAng = Math.atan2(dy, dx);
        for (let k = 0; k < count; k++) {
          const ang = baseAng + (k * Math.PI * 2) / count;
          this.enemyProjectiles.push({
            x: e.x,
            y: e.y,
            vx: Math.cos(ang) * 195,
            vy: Math.sin(ang) * 195,
            radius: 8,
            damage: Math.round(e.damage * 0.8),
            color: e.isFinalBoss ? '#F97316' : '#FBBF24',
            life: 3.4,
          });
        }
      } else if (pattern === 1) {
        // Telegraphed boss dash
        e.aiState = 'telegraph';
        e.aiTimer = 0.85;
        const ang = Math.atan2(dy, dx);
        e.chargeVx = Math.cos(ang) * 410;
        e.chargeVy = Math.sin(ang) * 410;
        this.telegraphs.push({
          kind: 'line',
          x: e.x,
          y: e.y,
          tx: e.x + Math.cos(ang) * 280,
          ty: e.y + Math.sin(ang) * 280,
          width: e.radius * 1.6,
          life: 0.85,
          maxLife: 0.85,
        });
      } else if (e.isFinalBoss) {
        // Summon 3 fast bats
        for (let s = 0; s < 3; s++) {
          this._spawnEnemy('bat', 2.6);
        }
      }
    }
  }

  _updateEnemyProjectiles(dt) {
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const p = this.enemyProjectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.enemyProjectiles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const r = this.player.radius + p.radius - 2;
      if (distSq(this.player.x, this.player.y, p.x, p.y) <= r * r) {
        this._damagePlayer(p.damage);
        this.enemyProjectiles.splice(i, 1);
      }
    }
  }

  _damageEnemy(e, amount, dirX = 0, dirY = 0, knockback = 60, isCrit = false) {
    if (e.hp <= 0) return;
    const dmg = Math.max(1, Math.round(amount));
    e.hp -= dmg;
    e.hitFlash = 0.11;

    if (knockback > 0) {
      const len = Math.hypot(dirX, dirY) || 1;
      const kb = knockback * (1 - e.knockbackRes);
      e.vx += (dirX / len) * kb;
      e.vy += (dirY / len) * kb;
    }

    this.floatingTexts.push({
      x: e.x + randRange(-10, 10),
      y: e.y - e.radius - 4,
      text: isCrit ? `${dmg}!` : `${dmg}`,
      color: isCrit ? '#FDE047' : '#F8FAFC',
      scale: isCrit ? 1.25 : 1,
      life: 0.52,
      maxLife: 0.52,
    });

    this._emit('hit', { isCrit });
  }

  _handleEnemyDeath(e, stats) {
    this.player.kills += 1;
    this._spawnBurst(e.x, e.y, e.accent, e.isBoss ? 26 : 6, e.isBoss ? 220 : 110);

    // Evolved Sanctuary heals on kills
    const sanc = this.weapons.find((w) => w.id === 'sanctuary_pulse' && w.evolved);
    if (sanc) {
      this.player.sanctuaryHealCounter += 1;
      if (this.player.sanctuaryHealCounter >= 10) {
        this.player.sanctuaryHealCounter = 0;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 2);
      }
    }

    // XP Gem drop
    this.pickups.push({
      id: this.nextEntityId++,
      kind: 'xp',
      x: e.x,
      y: e.y,
      value: e.xp,
      color: e.xp >= 20 ? '#F59E0B' : e.xp >= 6 ? '#38BDF8' : '#34D399',
      radius: e.xp >= 20 ? 9 : e.xp >= 6 ? 7.5 : 6,
      magnetized: false,
    });

    // Small chance for coin
    if (Math.random() < (e.isElite ? 1 : 0.09)) {
      this.pickups.push({
        id: this.nextEntityId++,
        kind: 'coin',
        x: e.x + randRange(-12, 12),
        y: e.y + randRange(-12, 12),
        value: Math.round((e.isElite ? 18 : 2) * stats.coinMult),
        color: '#FBBF24',
        radius: 7,
        magnetized: false,
      });
    }

    if (e.dropsChest && !e.isFinalBoss) {
      this.pickups.push({
        id: this.nextEntityId++,
        kind: 'chest',
        x: e.x,
        y: e.y,
        color: '#F59E0B',
        radius: 15,
        magnetized: false,
      });
    }

    if (e.isFinalBoss) {
      this.player.coins += Math.round(120 * stats.coinMult);
      this.state = 'victory';
      this._emit('victory');
    }
  }

  _breakCrate(index) {
    const c = this.crates[index];
    this.crates.splice(index, 1);
    this._spawnBurst(c.x, c.y, '#D97706', 8, 120);
    const stats = this.getStats();

    if (c.reward === 'coin') {
      this.pickups.push({
        id: this.nextEntityId++,
        kind: 'coin',
        x: c.x,
        y: c.y,
        value: Math.round(15 * stats.coinMult),
        color: '#FBBF24',
        radius: 8,
        magnetized: false,
      });
    } else {
      this.pickups.push({
        id: this.nextEntityId++,
        kind: c.reward,
        x: c.x,
        y: c.y,
        value: c.reward === 'heal' ? 28 : 1,
        color: c.reward === 'heal' ? '#10B981' : c.reward === 'magnet' ? '#38BDF8' : '#EF4444',
        radius: 11,
        magnetized: false,
      });
    }
  }

  _damagePlayer(rawDamage) {
    if (this.player.invulnTimer > 0 || this.state !== 'playing') return;
    this.player.hp = Math.max(0, this.player.hp - rawDamage);
    this.player.hurtTimer = 0.25;
    this.player.invulnTimer = 0.55;
    this._addShake(6, 0.2);
    this._emit('playerHurt');

    this.floatingTexts.push({
      x: this.player.x,
      y: this.player.y - 24,
      text: `-${rawDamage}`,
      color: '#EF4444',
      scale: 1.15,
      life: 0.65,
      maxLife: 0.65,
    });

    if (this.player.hp <= 0) {
      if (this.player.revivalsLeft > 0) {
        this.player.revivalsLeft -= 1;
        this.player.hp = Math.round(this.player.maxHp * 0.5);
        this.player.invulnTimer = 2.2;
        this.pulseEffects.push({
          x: this.player.x,
          y: this.player.y,
          maxRadius: 240,
          radius: 15,
          color: '#F59E0B',
          life: 0.5,
          maxLife: 0.5,
        });
        for (const e of this.enemies) {
          if (distSq(this.player.x, this.player.y, e.x, e.y) < 250 * 250) {
            this._damageEnemy(e, 80, e.x - this.player.x, e.y - this.player.y, 260, true);
          }
        }
        this._showBanner('REVIVED!', '不死鳥の灰が発動！', '#F59E0B', 2.4);
        this._emit('levelUp');
      } else {
        this.state = 'gameover';
        this._emit('gameover');
      }
    }
  }

  _updatePickups(dt, stats) {
    const px = this.player.x;
    const py = this.player.y;
    const magR2 = stats.pickupRadius * stats.pickupRadius;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const d2 = distSq(px, py, p.x, p.y);

      if (p.kind !== 'chest' && d2 <= magR2) {
        p.magnetized = true;
      }

      if (p.magnetized) {
        const dx = px - p.x;
        const dy = py - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const pullSpeed = 480;
        p.x += (dx / d) * pullSpeed * dt;
        p.y += (dy / d) * pullSpeed * dt;
      }

      const collectR = this.player.radius + p.radius + 4;
      if (distSq(px, py, p.x, p.y) <= collectR * collectR) {
        this.pickups.splice(i, 1);
        this._collectPickup(p, stats);
        if (this.state !== 'playing') return;
      }
    }
  }

  _collectPickup(p, stats) {
    if (p.kind === 'xp') {
      this.player.xp += p.value * stats.xpMult;
      this._emit('gem');
      if (this.player.xp >= this.player.xpToNext) {
        this.player.xp -= this.player.xpToNext;
        this.player.level += 1;
        this.player.xpToNext = Math.round(12 + this.player.level * 6.5 + Math.pow(this.player.level, 1.45));
        this.pendingChoices = this.buildLevelUpChoices();
        this.state = 'levelup';
        this._emit('levelUp');
      }
    } else if (p.kind === 'coin') {
      this.player.coins += p.value;
      this._emit('gem');
      this.floatingTexts.push({
        x: this.player.x,
        y: this.player.y - 24,
        text: `+${p.value}G`,
        color: '#FBBF24',
        scale: 1,
        life: 0.6,
        maxLife: 0.6,
      });
    } else if (p.kind === 'heal') {
      const heal = p.value;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
      this._emit('gem');
      this.floatingTexts.push({
        x: this.player.x,
        y: this.player.y - 24,
        text: `+${heal} HP`,
        color: '#34D399',
        scale: 1.1,
        life: 0.7,
        maxLife: 0.7,
      });
    } else if (p.kind === 'magnet') {
      this._emit('levelUp');
      for (const item of this.pickups) {
        if (item.kind === 'xp' || item.kind === 'coin') {
          item.magnetized = true;
        }
      }
      this.floatingTexts.push({
        x: this.player.x,
        y: this.player.y - 26,
        text: 'MAGNET!',
        color: '#38BDF8',
        scale: 1.2,
        life: 0.8,
        maxLife: 0.8,
      });
    } else if (p.kind === 'bomb') {
      this._emit('bomb');
      this._addShake(10, 0.35);
      this.pulseEffects.push({
        x: this.player.x,
        y: this.player.y,
        maxRadius: 380,
        radius: 20,
        color: '#EF4444',
        life: 0.45,
        maxLife: 0.45,
      });
      for (const e of this.enemies) {
        if (distSq(this.player.x, this.player.y, e.x, e.y) <= 420 * 420) {
          this._damageEnemy(e, e.isBoss ? 220 : 9999, e.x - this.player.x, e.y - this.player.y, 180, true);
        }
      }
      this.floatingTexts.push({
        x: this.player.x,
        y: this.player.y - 26,
        text: 'EMBER NOVA!',
        color: '#FB7185',
        scale: 1.3,
        life: 0.9,
        maxLife: 0.9,
      });
    } else if (p.kind === 'chest') {
      this._openChest(stats);
    }
  }

  _openChest(stats) {
    this._emit('chest');
    const bonusCoins = Math.round(randRange(22, 38) * stats.coinMult);
    this.player.coins += bonusCoins;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + 20);

    // Priority 1: evolve any Lv.5 weapon whose matching passive is owned
    const evolvable = this.weapons.find(
      (w) => !w.evolved && w.level >= WEAPONS[w.id].maxLevel && (this.passives[WEAPONS[w.id].evolvedPassive] || 0) >= 1
    );
    if (evolvable) {
      evolvable.evolved = true;
      const def = WEAPONS[evolvable.id];
      this.lastChestReward = {
        type: 'evolve',
        icon: def.icon,
        title: def.evolvedName,
        desc: def.evolvedDesc,
        coins: bonusCoins,
      };
      this.state = 'chest';
      return;
    }

    // Priority 2: upgrade an owned weapon or passive
    const upgradableW = this.weapons.filter((w) => w.level < WEAPONS[w.id].maxLevel);
    if (upgradableW.length > 0) {
      const target = upgradableW[Math.floor(Math.random() * upgradableW.length)];
      target.level += 1;
      const def = WEAPONS[target.id];
      this.lastChestReward = {
        type: 'weapon',
        icon: def.icon,
        title: `${def.name} Lv.${target.level}`,
        desc: def.levelDescs[target.level - 1],
        coins: bonusCoins,
      };
      this.state = 'chest';
      return;
    }

    const upgradableP = Object.keys(this.passives).filter((id) => this.passives[id] < PASSIVES[id].maxLevel);
    if (upgradableP.length > 0) {
      const pid = upgradableP[Math.floor(Math.random() * upgradableP.length)];
      this.passives[pid] += 1;
      const def = PASSIVES[pid];
      this.lastChestReward = {
        type: 'passive',
        icon: def.icon,
        title: `${def.name} Lv.${this.passives[pid]}`,
        desc: def.desc,
        coins: bonusCoins,
      };
      this.state = 'chest';
      return;
    }

    // Fallback: big coin jackpot
    const extra = Math.round(35 * stats.coinMult);
    this.player.coins += extra;
    this.lastChestReward = {
      type: 'jackpot',
      icon: '👑',
      title: '黄金の財宝',
      desc: `全装備強化済み！大量のコインとHP回復(+20)を獲得`,
      coins: bonusCoins + extra,
    };
    this.state = 'chest';
  }

  closeChest() {
    if (this.state === 'chest') {
      this.lastChestReward = null;
      this.state = 'playing';
    }
  }

  buildLevelUpChoices() {
    const pool = [];

    // 1. Evolutions eligible
    for (const w of this.weapons) {
      const def = WEAPONS[w.id];
      if (!w.evolved && w.level >= def.maxLevel && (this.passives[def.evolvedPassive] || 0) >= 1) {
        pool.push({
          kind: 'evolve',
          id: w.id,
          icon: def.icon,
          name: def.evolvedName,
          tag: '武器進化',
          desc: def.evolvedDesc,
          synergy: `${PASSIVES[def.evolvedPassive].name} との共鳴進化！`,
          priority: 100,
        });
      }
    }

    // 2. Weapons (upgrade or new)
    for (const def of Object.values(WEAPONS)) {
      const owned = this.weapons.find((w) => w.id === def.id);
      if (owned) {
        if (owned.level < def.maxLevel) {
          const nextLv = owned.level + 1;
          const passiveDef = PASSIVES[def.evolvedPassive];
          const hasPassive = (this.passives[def.evolvedPassive] || 0) >= 1;
          pool.push({
            kind: 'weapon',
            id: def.id,
            icon: def.icon,
            name: def.name,
            tag: `Lv.${nextLv}`,
            desc: def.levelDescs[nextLv - 1],
            synergy: hasPassive ? `進化準備OK (${passiveDef.icon}${passiveDef.name})` : `進化対応: ${passiveDef.icon}${passiveDef.name}`,
            priority: 60,
          });
        }
      } else if (this.weapons.length < MAX_WEAPON_SLOTS) {
        const passiveDef = PASSIVES[def.evolvedPassive];
        pool.push({
          kind: 'weapon',
          id: def.id,
          icon: def.icon,
          name: def.name,
          tag: 'NEW 武器',
          desc: def.desc,
          synergy: `進化対応: ${passiveDef.icon}${passiveDef.name}`,
          priority: 55,
        });
      }
    }

    // 3. Passives (upgrade or new)
    const passiveCount = Object.keys(this.passives).length;
    for (const def of Object.values(PASSIVES)) {
      const ownedLv = this.passives[def.id] || 0;
      const matchingWeapon = this.weapons.find((w) => w.id === def.evolvesWeapon);
      const evolvesDef = WEAPONS[def.evolvesWeapon];
      if (ownedLv > 0) {
        if (ownedLv < def.maxLevel) {
          pool.push({
            kind: 'passive',
            id: def.id,
            icon: def.icon,
            name: def.name,
            tag: `Lv.${ownedLv + 1}`,
            desc: def.desc,
            synergy: matchingWeapon ? `★ ${evolvesDef.name} の進化条件！` : `進化対応: ${evolvesDef.icon}${evolvesDef.name}`,
            priority: matchingWeapon ? 62 : 45,
          });
        }
      } else if (passiveCount < MAX_PASSIVE_SLOTS) {
        pool.push({
          kind: 'passive',
          id: def.id,
          icon: def.icon,
          name: def.name,
          tag: 'NEW 秘宝',
          desc: def.desc,
          synergy: matchingWeapon ? `★ ${evolvesDef.name} の進化条件！` : `進化対応: ${evolvesDef.icon}${evolvesDef.name}`,
          priority: matchingWeapon ? 70 : 48,
        });
      }
    }

    // Weighted shuffle keeping top priorities lively
    pool.sort((a, b) => (b.priority + Math.random() * 45) - (a.priority + Math.random() * 45));
    const chosen = pool.slice(0, 3);

    // Fallback options if everything is maxed out
    while (chosen.length < 3) {
      if (chosen.length === 0) {
        chosen.push({
          kind: 'heal_bonus',
          id: 'meat',
          icon: '🍖',
          name: '戦士の糧',
          tag: '回復',
          desc: 'HPを35回復し、さらにコイン +20G を獲得する。',
          synergy: '',
        });
      } else {
        chosen.push({
          kind: 'coin_bonus',
          id: 'gold',
          icon: '🪙',
          name: '黄金の褒賞',
          tag: '報酬',
          desc: 'コインを +35G 獲得する（鍛冶場の強化に使用）。',
          synergy: '',
        });
      }
    }
    return chosen;
  }

  selectLevelUpChoice(index) {
    if (this.state !== 'levelup') return false;
    const choice = this.pendingChoices[index];
    if (!choice) return false;

    if (choice.kind === 'evolve') {
      const w = this.weapons.find((item) => item.id === choice.id);
      if (w) w.evolved = true;
    } else if (choice.kind === 'weapon') {
      const existing = this.weapons.find((item) => item.id === choice.id);
      if (existing) {
        existing.level += 1;
      } else {
        this.weapons.push({
          id: choice.id,
          level: 1,
          evolved: false,
          cooldownTimer: 0.15,
          orbitAngle: 0,
          windSlashTimer: 0,
          auraTickTimer: 0,
        });
      }
    } else if (choice.kind === 'passive') {
      this.passives[choice.id] = (this.passives[choice.id] || 0) + 1;
    } else if (choice.kind === 'heal_bonus') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 35);
      this.player.coins += 20;
    } else if (choice.kind === 'coin_bonus') {
      this.player.coins += 35;
    }

    this.pendingChoices = [];
    this.state = 'playing';
    return true;
  }

  _spawnBurst(x, y, color, count, speed) {
    if (this.particles.length > 260) return;
    for (let i = 0; i < count; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spd = randRange(speed * 0.4, speed);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: randRange(2, 4.5),
        color,
        life: randRange(0.22, 0.48),
        maxLife: 0.48,
      });
    }
  }

  _updateVFX(dt) {
    for (let i = this.pulseEffects.length - 1; i >= 0; i--) {
      const p = this.pulseEffects[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.pulseEffects.splice(i, 1);
      } else {
        const progress = 1 - p.life / p.maxLife;
        p.radius = p.maxRadius * (0.2 + 0.8 * progress);
      }
    }

    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      this.lightningBolts[i].life -= dt;
      if (this.lightningBolts[i].life <= 0) this.lightningBolts.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
      } else {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.92;
        pt.vy *= 0.92;
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 26 * dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dt;
      if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
    }

    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      this.telegraphs[i].life -= dt;
      if (this.telegraphs[i].life <= 0) this.telegraphs.splice(i, 1);
    }
  }
}
