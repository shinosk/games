import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../src/engine.js';
import { WEAPONS, PASSIVES, RUN_DURATION_SEC } from '../src/data.js';

test('Hero and Forge upgrades apply to initial stats', () => {
  const engine = new GameEngine({
    heroId: 'mio',
    saveData: {
      forge: { might: 2, vitality: 2, agility: 1, greed: 1, revival: 1 },
    },
  });

  const stats = engine.getStats();
  // mio +25 HP, vitality 2 * 18 = 36 => 161
  assert.equal(engine.player.maxHp, 161);
  assert.equal(engine.player.revivalsLeft, 1);
  assert.ok(stats.damageMult > 1.15);
  assert.ok(stats.pickupRadius > 90);
});

test('Joystick movement and dash i-frames work properly', () => {
  const engine = new GameEngine({ heroId: 'kai' });
  const startX = engine.player.x;

  engine.setJoystick(true, 100, 100, 152, 100);
  engine.update(0.05);
  engine.update(0.05);

  assert.ok(engine.player.x > startX, 'Player should move right when joystick dragged right');

  const dashed = engine.triggerDash();
  assert.equal(dashed, true);
  assert.ok(engine.player.invulnTimer > 0.2, 'Dash grants invulnerability frames');
  assert.equal(engine.triggerDash(), false, 'Dash cannot spam while on cooldown');
});

test('Level-up weapon evolution unlocks when Lv.5 + matching passive', () => {
  const engine = new GameEngine({ heroId: 'kai' });
  const w = engine.weapons[0];
  w.level = WEAPONS[w.id].maxLevel;
  engine.passives[WEAPONS[w.id].evolvedPassive] = 1;

  const choices = engine.buildLevelUpChoices();
  const evolveChoice = choices.find((c) => c.kind === 'evolve');
  assert.ok(evolveChoice, 'Evolution choice should appear in level up draft');

  const idx = choices.indexOf(evolveChoice);
  engine.pendingChoices = choices;
  engine.state = 'levelup';
  engine.selectLevelUpChoice(idx);

  assert.equal(engine.weapons[0].evolved, true);
  assert.equal(engine.state, 'playing');
});

test('Chest opens and evolves eligible weapon', () => {
  const engine = new GameEngine({ heroId: 'ren' });
  const w = engine.weapons[0];
  w.level = 5;
  engine.passives[WEAPONS[w.id].evolvedPassive] = 1;

  engine.pickups.push({
    id: 999,
    kind: 'chest',
    x: engine.player.x,
    y: engine.player.y,
    radius: 15,
  });

  engine.update(0.016);
  assert.equal(engine.state, 'chest');
  assert.equal(engine.lastChestReward.type, 'evolve');
  assert.equal(engine.weapons[0].evolved, true);

  engine.closeChest();
  assert.equal(engine.state, 'playing');
});

test('Revival forge upgrade saves player from lethal hit once', () => {
  const engine = new GameEngine({
    heroId: 'kai',
    saveData: { forge: { revival: 1 } },
  });

  engine._damagePlayer(9999);
  assert.equal(engine.state, 'playing');
  assert.equal(engine.player.revivalsLeft, 0);
  assert.equal(engine.player.hp, Math.round(engine.player.maxHp * 0.5));

  engine.player.invulnTimer = 0;
  engine._damagePlayer(9999);
  assert.equal(engine.state, 'gameover');
});

test('Simulated multi-minute run spawns miniboss and final boss cleanly', () => {
  const engine = new GameEngine({ heroId: 'mio' });
  // Give player all weapons at evolved/high level so simulation survives
  engine.weapons = Object.keys(WEAPONS).slice(0, 4).map((id) => ({
    id,
    level: 5,
    evolved: true,
    cooldownTimer: 0.1,
    orbitAngle: 0,
    windSlashTimer: 0,
    auraTickTimer: 0,
  }));
  for (const pid of Object.keys(PASSIVES).slice(0, 4)) {
    engine.passives[pid] = 3;
  }

  // Step through 305 seconds in 0.05s increments, keeping player invulnerable for wave stress test
  for (let i = 0; i < 6100; i++) {
    engine.player.invulnTimer = 1;
    engine.setJoystick(true, 0, 0, Math.cos(i * 0.05) * 40, Math.sin(i * 0.05) * 40);
    engine.update(0.05);
    if (engine.state === 'levelup') {
      engine.selectLevelUpChoice(0);
    } else if (engine.state === 'chest') {
      engine.closeChest();
    }
  }

  assert.ok(engine.elapsed >= RUN_DURATION_SEC);
  assert.equal(engine.minibossSpawned, true);
  assert.equal(engine.bossSpawned, true);
  assert.ok(engine.player.kills > 20, `Expected >20 kills, got ${engine.player.kills}`);
});
