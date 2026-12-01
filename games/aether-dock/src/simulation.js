import {
  ASCEND_MIN_ALTITUDE,
  BUILDING_DEFS,
  COOP_SKILLS,
  CREW_DEFS,
  EXPEDITIONS,
  ISLAND_LINKS,
  LEGACY_PERKS,
  TECH_DEFS,
} from './data.js';
import {
  addLog,
  canAfford,
  computeEconomy,
  createInitialState,
  getAscendReward,
  getBuildingCost,
  getBuildingPosition,
  getClickYield,
  getLegacyPerkCost,
  isIslandUnlocked,
  spendResources,
} from './state.js';
import { sound } from './audio.js';

let syncSpawnCooldown = 6;
let dropSpawnCooldown = 4.5;
let packetSpawnCooldown = 0.8;

export function spawnParticles(state, x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const speed = 0.04 + Math.random() * 0.09;
    state.particles.push({
      x,
      y,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed - 0.03,
      life: 0.55 + Math.random() * 0.35,
      maxLife: 0.9,
      color,
      size: 2 + Math.random() * 2.5,
    });
  }
}

export function spawnPopup(state, x, y, text, color = '#f4ead2') {
  state.popups.push({
    x,
    y,
    text,
    color,
    life: 1.15,
    maxLife: 1.15,
  });
}

function unlockCheck(state) {
  const haruka = state.crew.haruka;
  if (haruka && !haruka.unlocked && state.buildings.biodome.level >= 1) {
    haruka.unlocked = true;
    haruka.bubbleText = '光合成ドーム完成！これから一緒に育てよう！';
    haruka.bubbleTimer = 6;
    addLog(state, '生態学者「ハルカ」が船団の協力仲間に加わりました！', 'coop');
    sound.syncSuccess(2);
  }
  const ren = state.crew.ren;
  if (ren && !ren.unlocked && (state.buildings.dock.level >= 1 || state.altitude >= 110)) {
    ren.unlocked = true;
    ren.bubbleText = '空の航路はお任せ。いい風見つけよう！';
    ren.bubbleTimer = 6;
    addLog(state, '航路探査士「レン」が船団の協力仲間に加わりました！', 'coop');
    sound.syncSuccess(3);
  }
}

function chooseCrewTarget(state, crewId) {
  const c = state.crew[crewId];
  const def = CREW_DEFS.find((d) => d.id === crewId);
  const built = BUILDING_DEFS.filter((b) => (state.buildings[b.id]?.level || 0) > 0);
  if (built.length === 0) return 'hearth';

  // Low stamina -> rest at hearth or biodome
  if (c.stamina < 22) {
    c.state = 'resting';
    return state.buildings.biodome.level > 0 ? 'biodome' : 'hearth';
  }

  // Repair priority if anything damaged
  const damaged = built
    .filter((b) => state.buildings[b.id].hp < 82)
    .sort((a, b) => state.buildings[a.id].hp - state.buildings[b.id].hp);

  if (damaged.length > 0 && (c.tactic === 'repair' || damaged[0] && state.buildings[damaged[0].id].hp < 60)) {
    return damaged[0].id;
  }

  if (c.tactic === 'power') {
    const pref = built.filter((b) => ['turbine', 'thruster', 'hearth'].includes(b.id));
    if (pref.length) return pref[Math.floor(Math.random() * pref.length)].id;
  }
  if (c.tactic === 'harvest') {
    const pref = built.filter((b) => ['biodome', 'hearth', 'shield'].includes(b.id));
    if (pref.length) return pref[Math.floor(Math.random() * pref.length)].id;
  }
  if (c.tactic === 'aether' || c.tactic === 'coop') {
    const pref = built.filter((b) => ['relay', 'observatory', 'quarry', 'dock'].includes(b.id));
    if (pref.length) return pref[Math.floor(Math.random() * pref.length)].id;
  }

  // Prefer specialty 65% of the time
  const specBuilt = built.filter((b) => def.specialty.includes(b.id));
  if (specBuilt.length > 0 && Math.random() < 0.7) {
    return specBuilt[Math.floor(Math.random() * specBuilt.length)].id;
  }
  return built[Math.floor(Math.random() * built.length)].id;
}

function getWaypointTowards(cx, cy, tx, ty) {
  // Route through central hub (0.5, 0.54) if moving far across islands
  const distDirect = Math.hypot(tx - cx, ty - cy);
  const hubX = 0.5;
  const hubY = 0.54;
  const distToHub = Math.hypot(hubX - cx, hubY - cy);
  if (distDirect > 0.34 && distToHub > 0.08 && Math.hypot(tx - hubX, ty - hubY) > 0.14) {
    return { x: hubX, y: hubY };
  }
  return { x: tx, y: ty };
}

function spawnSyncRing(state, forcedBuildingId = null) {
  if (state.syncRings.length >= 2) return;
  const unlockedCrew = CREW_DEFS.filter((d) => state.crew[d.id]?.unlocked);
  if (unlockedCrew.length === 0) return;

  const built = BUILDING_DEFS.filter((b) => (state.buildings[b.id]?.level || 0) > 0);
  if (built.length === 0) return;

  const chosenCrewDef = unlockedCrew[Math.floor(Math.random() * unlockedCrew.length)];
  const cState = state.crew[chosenCrewDef.id];
  const targetId = forcedBuildingId || cState.targetBuilding || built[0].id;
  const pos = getBuildingPosition(targetId);

  const duration = 8.5 + (state.techs.coop_harmonizer ? 3.0 : 0);
  state.syncRings.push({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    buildingId: targetId,
    crewId: chosenCrewDef.id,
    x: pos.x,
    y: pos.y,
    remaining: duration,
    duration,
  });

  const bDef = BUILDING_DEFS.find((b) => b.id === targetId);
  cState.bubbleText = `${bDef?.short || '施設'}でシンクロ協力しよう！`;
  cState.bubbleTimer = 4.5;
}

function spawnSkyDrop(state, nearPos = null) {
  if (state.skyDrops.length >= 6) return;
  const isAether = Math.random() < 0.55;
  const x = nearPos ? Math.min(0.9, Math.max(0.1, nearPos.x + (Math.random() - 0.5) * 0.18)) : 0.14 + Math.random() * 0.72;
  const y = nearPos ? Math.min(0.8, Math.max(0.16, nearPos.y + (Math.random() - 0.5) * 0.15)) : 0.16 + Math.random() * 0.52;
  state.skyDrops.push({
    id: `drop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: isAether ? 'aether' : 'crate',
    x,
    y,
    bobPhase: Math.random() * Math.PI * 2,
    age: 0,
    life: 24,
  });
}

export function collectSkyDrop(state, dropIndex, isP2 = false) {
  const drop = state.skyDrops[dropIndex];
  if (!drop) return;
  state.skyDrops.splice(dropIndex, 1);

  const yieldBase = getClickYield(state);
  const mult = isP2 && state.techs.dual_resonance ? 2.4 : 1.8;

  if (drop.kind === 'aether') {
    const aetherGain = Math.max(4, Math.round(yieldBase.aether * mult * 1.4));
    const bondGain = state.techs.dual_resonance ? 4 : 2;
    state.resources.aether += aetherGain;
    state.resources.bond += bondGain;
    spawnParticles(state, drop.x, drop.y, '#5ec7b5', 10);
    spawnPopup(state, drop.x, drop.y - 0.02, `+${aetherGain} エーテル`, '#7ce3d1');
  } else {
    const timberGain = Math.max(6, Math.round(yieldBase.timber * mult * 1.6));
    const bioGain = Math.max(3, Math.round(timberGain * 0.4));
    state.resources.timber += timberGain;
    state.resources.bio += bioGain;
    spawnParticles(state, drop.x, drop.y, '#eab364', 10);
    spawnPopup(state, drop.x, drop.y - 0.02, `+${timberGain} 資材 / +${bioGain} 食糧`, '#f6ca83');
  }
  state.synergy = Math.min(100, state.synergy + 4);
  sound.clickHarvest();
}

export function triggerSyncRing(state, ringIndex, source = 'p1') {
  const ring = state.syncRings[ringIndex];
  if (!ring) return false;
  state.syncRings.splice(ringIndex, 1);

  const maxCombo = state.techs.coop_harmonizer ? 5 : 3;
  state.syncCombo = Math.min(maxCombo, state.syncCombo + 1);
  state.syncComboTimer = 14;

  const relayLv = state.buildings.relay?.level || 0;
  const relayMult = 1 + relayLv * 0.15;
  const dualMult = source === 'dual' ? (state.techs.dual_resonance ? 2.1 : 1.6) : 1;
  const bondRank = state.legacy.perks.trusted_bonds || 0;
  const econ = computeEconomy(state);

  const comboScale = (1 + state.syncCombo * 0.45) * relayMult * dualMult;
  const timberGain = Math.max(10, Math.round((10 + econ.rates.timber * 5.5) * comboScale));
  const aetherGain = Math.max(6, Math.round((6 + econ.rates.aether * 5.5) * comboScale));
  const bondGain = Math.max(5, Math.round(5 * comboScale * (1 + bondRank * 0.5)));

  state.resources.timber += timberGain;
  state.resources.aether += aetherGain;
  state.resources.bond += bondGain;
  state.synergy = Math.min(100, state.synergy + (source === 'dual' ? 24 : 15));
  state.stats.syncs += 1;
  if (source === 'dual') state.stats.dualSyncs += 1;

  // Repair target building & boost crew bond
  const bState = state.buildings[ring.buildingId];
  if (bState) {
    bState.hp = Math.min(100, bState.hp + 25);
  }
  const cState = state.crew[ring.crewId];
  if (cState) {
    cState.bondExp += 18;
    if (cState.bondExp >= cState.bondLevel * 45) {
      cState.bondExp -= cState.bondLevel * 45;
      cState.bondLevel += 1;
      const cDef = CREW_DEFS.find((d) => d.id === ring.crewId);
      addLog(state, `${cDef?.name || '仲間'}との絆Lvが ${cState.bondLevel} に上昇！`, 'coop');
    }
    cState.bubbleText = source === 'dual' ? `デュアルシンク最高！(x${state.syncCombo})` : `ナイス連携！(x${state.syncCombo})`;
    cState.bubbleTimer = 3.5;
  }

  spawnParticles(state, ring.x, ring.y, '#f0c36d', 16);
  const label =
    source === 'dual'
      ? `DUAL SYNC x${state.syncCombo}! +${aetherGain}E / +${bondGain}絆`
      : `SYNC x${state.syncCombo}! +${timberGain}材 +${aetherGain}E`;
  spawnPopup(state, ring.x, ring.y - 0.03, label, '#ffd984');
  sound.syncSuccess(state.syncCombo);
  return true;
}

export function clickBuilding(state, buildingId, isP2 = false) {
  const bState = state.buildings[buildingId];
  const def = BUILDING_DEFS.find((b) => b.id === buildingId);
  if (!bState || !def) return;

  state.selectedBuildingId = buildingId;
  const pos = getBuildingPosition(buildingId);

  // Check if there's an active sync ring on this building first
  const ringIdx = state.syncRings.findIndex((r) => r.buildingId === buildingId);
  if (ringIdx >= 0) {
    // If P2 drone is close to this building while P1 clicks, it's a DUAL SYNC!
    const p2Dist = state.twoPlayerMode
      ? Math.hypot(state.p2.x - pos.x, state.p2.y - pos.y)
      : 999;
    const isDual = isP2 || p2Dist < 0.095;
    triggerSyncRing(state, ringIdx, isDual ? 'dual' : 'p1');
    return;
  }

  if (bState.level <= 0) return;

  // Repair if damaged
  if (bState.hp < 100) {
    bState.hp = Math.min(100, bState.hp + 18);
    spawnParticles(state, pos.x, pos.y, '#8cc97b', 8);
    spawnPopup(state, pos.x, pos.y - 0.02, '補修 +18%', '#9fe38b');
  }

  const yieldAmt = getClickYield(state);
  const mult = isP2 ? 1.25 : 1;
  const tGain = Math.round(yieldAmt.timber * mult);
  const aGain = Math.round(yieldAmt.aether * mult);
  state.resources.timber += tGain;
  state.resources.aether += aGain;
  state.synergy = Math.min(100, state.synergy + 1.5);
  state.stats.clicks += 1;

  spawnParticles(state, pos.x, pos.y, '#5ec7b5', 6);
  spawnPopup(state, pos.x, pos.y - 0.02, `+${tGain}材 +${aGain}E`, '#e9efe8');
  sound.clickHarvest();
}

export function upgradeBuilding(state, buildingId) {
  const def = BUILDING_DEFS.find((b) => b.id === buildingId);
  const bState = state.buildings[buildingId];
  if (!def || !bState) return false;
  if (!isIslandUnlocked(state, def.island)) return false;
  if (bState.level >= def.maxLevel) return false;

  const cost = getBuildingCost(state, buildingId);
  if (!canAfford(state.resources, cost)) return false;

  spendResources(state.resources, cost);
  bState.level += 1;
  bState.hp = 100;

  const pos = getBuildingPosition(buildingId);
  spawnParticles(state, pos.x, pos.y, '#eab364', 14);
  spawnPopup(state, pos.x, pos.y - 0.03, `${def.short} Lv.${bState.level}`, '#f7cb77');
  addLog(state, `${def.name} を Lv.${bState.level} に${bState.level === 1 ? '建設' : '強化'}しました。`, 'build');
  sound.build();
  unlockCheck(state);
  return true;
}

export function unlockTech(state, techId) {
  if (state.techs[techId]) return false;
  const def = TECH_DEFS.find((t) => t.id === techId);
  if (!def || !canAfford(state.resources, def.cost)) return false;

  spendResources(state.resources, def.cost);
  state.techs[techId] = true;
  addLog(state, `技術「${def.name}」を開発しました！`, 'tech');
  sound.skillActivate();
  return true;
}

export function cheerCrew(state, crewId) {
  const cState = state.crew[crewId];
  const def = CREW_DEFS.find((d) => d.id === crewId);
  if (!cState || !def || !cState.unlocked) return false;
  const cost = { bio: 12 };
  if (!canAfford(state.resources, cost)) return false;

  spendResources(state.resources, cost);
  cState.stamina = 100;
  if (cState.state === 'resting') cState.state = 'working';
  cState.bondExp += 16;
  if (cState.bondExp >= cState.bondLevel * 45) {
    cState.bondExp -= cState.bondLevel * 45;
    cState.bondLevel += 1;
    addLog(state, `${def.name}との絆Lvが ${cState.bondLevel} に上昇！`, 'coop');
  }
  state.resources.bond += 6;
  state.synergy = Math.min(100, state.synergy + 12);
  cState.bubbleText = '差し入れありがとう！元気100倍！';
  cState.bubbleTimer = 4;

  spawnParticles(state, cState.x, cState.y, def.color, 12);
  spawnPopup(state, cState.x, cState.y - 0.03, '元気全開！ +6絆', '#ffd984');
  sound.syncSuccess(2);
  return true;
}

export function setCrewTactic(state, crewId, tacticId) {
  const cState = state.crew[crewId];
  if (!cState) return;
  cState.tactic = tacticId;
}

export function activateCoopSkill(state, skillId) {
  const skill = COOP_SKILLS.find((s) => s.id === skillId);
  if (!skill || state.synergy < skill.synergyCost) return false;

  state.synergy -= skill.synergyCost;
  const dualBoost = state.techs.dual_resonance ? 1.6 : 1;

  if (skillId === 'overdrive') {
    state.activeBuffs.overdrive = Math.round(skill.duration * dualBoost);
    addLog(state, `協力作戦「${skill.name}」発動！全施設が全力稼働！`, 'coop');
  } else if (skillId === 'bounty') {
    const econ = computeEconomy(state);
    const tBonus = Math.round((35 + econ.rates.timber * 14) * dualBoost);
    const aBonus = Math.round((20 + econ.rates.aether * 14) * dualBoost);
    const bBonus = Math.round((15 + econ.rates.bio * 10) * dualBoost);
    state.resources.timber += tBonus;
    state.resources.aether += aBonus;
    state.resources.bio += bBonus;
    for (const c of Object.values(state.crew)) {
      if (c.unlocked) c.stamina = 100;
    }
    for (let i = 0; i < 3; i++) spawnSkyDrop(state);
    spawnPopup(state, 0.5, 0.42, `豊穣！ +${tBonus}材 +${aBonus}E`, '#8ce09a');
    addLog(state, `協力作戦「${skill.name}」発動！仲間回復＆資源獲得！`, 'coop');
  } else if (skillId === 'aegis') {
    state.activeBuffs.aegis = Math.round(skill.duration * dualBoost);
    for (const b of Object.values(state.buildings)) {
      if (b.level > 0) b.hp = 100;
    }
    addLog(state, `協力作戦「${skill.name}」発動！全施設修復＆上昇速度2倍！`, 'coop');
  }

  sound.skillActivate();
  return true;
}

export function startExpedition(state, expId) {
  if (state.expedition || state.buildings.dock.level <= 0) return false;
  const def = EXPEDITIONS.find((e) => e.id === expId);
  if (!def || !canAfford(state.resources, def.cost)) return false;

  spendResources(state.resources, def.cost);
  const renBoost = state.crew.ren?.unlocked ? 1 + (state.crew.ren.bondLevel - 1) * 0.1 : 1;
  const dockLv = state.buildings.dock.level;
  const duration = Math.max(10, Math.round(def.duration / (1 + (dockLv - 1) * 0.08)));

  state.expedition = {
    id: expId,
    remaining: duration,
    total: duration,
    rewardMult: (1 + (dockLv - 1) * 0.22) * renBoost,
  };
  addLog(state, `飛行船遠征「${def.name}」へ出航しました！（${duration}秒）`, 'info');
  sound.build();
  return true;
}

export function buyLegacyPerk(state, perkId) {
  const def = LEGACY_PERKS.find((p) => p.id === perkId);
  if (!def) return false;
  const rank = state.legacy.perks[perkId] || 0;
  if (rank >= def.maxRank) return false;
  const cost = getLegacyPerkCost(def, rank);
  if (state.legacy.stars < cost) return false;

  state.legacy.stars -= cost;
  state.legacy.perks[perkId] = rank + 1;
  sound.syncSuccess(3);
  return true;
}

export function performAscension(state) {
  const gain = getAscendReward(state);
  if (gain <= 0) return null;

  const nextLegacy = {
    stars: state.legacy.stars + gain,
    ascensions: state.legacy.ascensions + 1,
    perks: { ...state.legacy.perks },
  };
  const fresh = createInitialState(nextLegacy);
  fresh.maxAltitudeEver = Math.max(state.maxAltitudeEver, state.altitude);
  fresh.twoPlayerMode = state.twoPlayerMode;
  addLog(
    fresh,
    `新空域へ出航（転生 ${nextLegacy.ascensions}回目）！開拓の星 +${gain} を獲得しました！`,
    'coop'
  );
  sound.ascend();
  return fresh;
}

export function stepP2Drone(state, dt, inputKeys) {
  if (!state.twoPlayerMode) return;
  const p2 = state.p2;
  let dx = 0;
  let dy = 0;
  if (inputKeys.has('ArrowLeft') || inputKeys.has('KeyA')) dx -= 1;
  if (inputKeys.has('ArrowRight') || inputKeys.has('KeyD')) dx += 1;
  if (inputKeys.has('ArrowUp') || inputKeys.has('KeyW')) dy -= 1;
  if (inputKeys.has('ArrowDown') || inputKeys.has('KeyS')) dy += 1;

  if (dx !== 0 && dy !== 0) {
    const inv = 1 / Math.SQRT2;
    dx *= inv;
    dy *= inv;
  }

  const speed = 0.34;
  p2.vx = p2.vx * 0.72 + dx * speed * 0.28;
  p2.vy = p2.vy * 0.72 + dy * speed * 0.28;
  p2.x = Math.min(0.94, Math.max(0.06, p2.x + p2.vx * dt));
  p2.y = Math.min(0.88, Math.max(0.12, p2.y + p2.vy * dt));

  if (p2.cooldown > 0) p2.cooldown = Math.max(0, p2.cooldown - dt);
  if (p2.pulse > 0) p2.pulse = Math.max(0, p2.pulse - dt * 2.5);

  // Auto-collect drops on touch
  for (let i = state.skyDrops.length - 1; i >= 0; i--) {
    const d = state.skyDrops[i];
    if (Math.hypot(d.x - p2.x, d.y - p2.y) < 0.045) {
      collectSkyDrop(state, i, true);
    }
  }
}

export function triggerP2Action(state) {
  if (!state.twoPlayerMode || state.p2.cooldown > 0) return false;
  const p2 = state.p2;
  p2.cooldown = 0.45;
  p2.pulse = 1;

  // 1. Check nearby Sync Ring first
  for (let i = 0; i < state.syncRings.length; i++) {
    const r = state.syncRings[i];
    if (Math.hypot(r.x - p2.x, r.y - p2.y) < 0.09) {
      triggerSyncRing(state, i, 'dual');
      return true;
    }
  }

  // 2. Check nearby building
  let nearestId = null;
  let bestDist = 0.085;
  for (const def of BUILDING_DEFS) {
    if (state.buildings[def.id].level <= 0) continue;
    const pos = getBuildingPosition(def.id);
    const dist = Math.hypot(pos.x - p2.x, pos.y - p2.y);
    if (dist < bestDist) {
      bestDist = dist;
      nearestId = def.id;
    }
  }
  if (nearestId) {
    clickBuilding(state, nearestId, true);
    return true;
  }

  // 3. Otherwise emit small local pulse
  spawnParticles(state, p2.x, p2.y, '#67b7d1', 6);
  return true;
}

export function stepSimulation(state, dt) {
  state.playTimeSec += dt;

  // Buffs & combo decay
  if (state.activeBuffs.overdrive > 0) {
    state.activeBuffs.overdrive = Math.max(0, state.activeBuffs.overdrive - dt);
  }
  if (state.activeBuffs.aegis > 0) {
    state.activeBuffs.aegis = Math.max(0, state.activeBuffs.aegis - dt);
  }
  if (state.syncComboTimer > 0) {
    state.syncComboTimer -= dt;
    if (state.syncComboTimer <= 0) state.syncCombo = 0;
  }

  // Economy tick
  const econ = computeEconomy(state);
  state.resources.timber += econ.rates.timber * dt;
  state.resources.aether += econ.rates.aether * dt;
  state.resources.bio += econ.rates.bio * dt;
  state.resources.bond += econ.rates.bond * dt;
  state.altitude += econ.altitudeRate * dt;
  state.maxAltitudeEver = Math.max(state.maxAltitudeEver, state.altitude);

  unlockCheck(state);

  // Weather progression
  state.weather.timer -= dt;
  if (state.weather.timer <= 0) {
    const roll = Math.random();
    if (state.weather.type === 'clear') {
      if (roll < 0.55 && state.playTimeSec > 45) {
        state.weather.type = 'storm';
        state.weather.timer = 22;
        addLog(state, 'エーテル嵐が接近中！施設修理や「共振シールド」で乗り切ろう！', 'warn');
        sound.stormAlert();
      } else {
        state.weather.type = 'sunburst';
        state.weather.timer = 28;
        addLog(state, '陽光の追い風が吹いています（全生産+35%）！', 'info');
      }
    } else {
      state.weather.type = 'clear';
      state.weather.timer = 40 + Math.random() * 20;
      addLog(state, '空が澄み渡り、穏やかな気流に戻りました。', 'info');
    }
  }

  // Storm damage & auto-repair
  const shieldLv = state.buildings.shield?.level || 0;
  const shieldReduce = Math.min(0.9, shieldLv * 0.22);
  if (state.weather.type === 'storm' && state.activeBuffs.aegis <= 0) {
    const dmgPerSec = 1.6 * (1 - shieldReduce);
    for (const def of BUILDING_DEFS) {
      const b = state.buildings[def.id];
      if (b.level > 0 && def.id !== 'shield') {
        b.hp = Math.max(15, b.hp - dmgPerSec * dt * (0.6 + Math.random() * 0.8));
      }
    }
  } else if (state.techs.auto_repair) {
    for (const b of Object.values(state.buildings)) {
      if (b.level > 0 && b.hp < 100) b.hp = Math.min(100, b.hp + 2.5 * dt);
    }
  }

  // Crew AI simulation
  const railSpeedMult = state.techs.sky_rails ? 1.4 : 1;
  const staminaDrainMult = state.techs.bio_feast ? 0.6 : 1;
  const staminaRecMult = state.techs.bio_feast ? 2.0 : 1;

  for (let idx = 0; idx < CREW_DEFS.length; idx++) {
    const def = CREW_DEFS[idx];
    const c = state.crew[def.id];
    if (!c || !c.unlocked) continue;

    if (c.bubbleTimer > 0) c.bubbleTimer = Math.max(0, c.bubbleTimer - dt);

    const bPos = getBuildingPosition(c.targetBuilding);
    const sideOffset = (idx - 1) * 0.016 + 0.024;
    const targetPos = { x: bPos.x + sideOffset, y: bPos.y + 0.014 };
    const wp = getWaypointTowards(c.x, c.y, targetPos.x, targetPos.y);
    const dx = wp.x - c.x;
    const dy = wp.y - c.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.015) {
      c.state = c.stamina < 20 ? 'resting' : 'moving';
      const moveSpeed = 0.085 * railSpeedMult;
      const step = Math.min(dist, moveSpeed * dt);
      c.x += (dx / dist) * step;
      c.y += (dy / dist) * step;
    } else {
      if (c.state === 'resting' || c.stamina < 25) {
        c.state = 'resting';
        c.stamina = Math.min(100, c.stamina + 9.5 * staminaRecMult * dt);
        if (c.stamina >= 92) {
          c.state = 'working';
          c.targetBuilding = chooseCrewTarget(state, def.id);
        }
      } else {
        c.state = 'working';
        c.stamina = Math.max(10, c.stamina - 2.3 * staminaDrainMult * dt);
        const b = state.buildings[c.targetBuilding];
        if (b && b.level > 0 && b.hp < 100) {
          b.hp = Math.min(100, b.hp + 3.2 * dt);
        }
        c.workTimer += dt;
        if (c.workTimer >= 9 + Math.random() * 5) {
          c.workTimer = 0;
          c.targetBuilding = chooseCrewTarget(state, def.id);
          if (Math.random() < 0.45 && c.bubbleTimer <= 0) {
            c.bubbleText = def.lines[Math.floor(Math.random() * def.lines.length)];
            c.bubbleTimer = 4;
          }
        }
      }
    }
  }

  // Sync Rings spawning & expiry
  const relayLv = state.buildings.relay?.level || 0;
  syncSpawnCooldown -= dt * (1 + relayLv * 0.14);
  if (syncSpawnCooldown <= 0) {
    spawnSyncRing(state);
    syncSpawnCooldown = 11 + Math.random() * 5;
  }
  for (let i = state.syncRings.length - 1; i >= 0; i--) {
    state.syncRings[i].remaining -= dt;
    if (state.syncRings[i].remaining <= 0) {
      state.syncRings.splice(i, 1);
    }
  }

  // Sky Drops spawning & Sky-Rail auto collection
  const dropRateMult = state.weather.type === 'storm' && state.techs.storm_capacitor ? 2.2 : 1;
  dropSpawnCooldown -= dt * dropRateMult;
  if (dropSpawnCooldown <= 0) {
    spawnSkyDrop(state);
    dropSpawnCooldown = 6.5 + Math.random() * 4.5;
  }
  for (let i = state.skyDrops.length - 1; i >= 0; i--) {
    const d = state.skyDrops[i];
    d.age += dt;
    d.life -= dt;
    if (state.techs.sky_rails && d.age > 3.5) {
      collectSkyDrop(state, i, false);
      continue;
    }
    if (d.life <= 0) {
      state.skyDrops.splice(i, 1);
    }
  }

  // Expedition progress
  if (state.expedition) {
    state.expedition.remaining -= dt;
    if (state.expedition.remaining <= 0) {
      const def = EXPEDITIONS.find((e) => e.id === state.expedition.id);
      const mult = state.expedition.rewardMult || 1;
      const bondRank = state.legacy.perks.trusted_bonds || 0;
      if (def) {
        const tGain = Math.round(def.rewardBase.timber * mult);
        const aGain = Math.round(def.rewardBase.aether * mult);
        const bGain = Math.round(def.rewardBase.bond * mult * (1 + bondRank * 0.5));
        state.resources.timber += tGain;
        state.resources.aether += aGain;
        state.resources.bond += bGain;
        state.altitude += def.altitudeBonus;
        state.synergy = Math.min(100, state.synergy + 20);
        state.stats.expeditionsDone += 1;
        addLog(
          state,
          `遠征「${def.name}」帰還！資材+${tGain}, エーテル+${aGain}, 絆+${bGain}, 高度+${def.altitudeBonus}m`,
          'coop'
        );
        spawnPopup(state, 0.72, 0.68, `遠征帰還！ +${aGain}E`, '#7ce3d1');
        sound.syncSuccess(3);
      }
      state.expedition = null;
    }
  }

  // Visual resource packets along sky-bridges
  packetSpawnCooldown -= dt;
  if (packetSpawnCooldown <= 0) {
    packetSpawnCooldown = state.techs.sky_rails ? 0.55 : 1.15;
    const activeLinks = ISLAND_LINKS.filter(
      ([a, b]) => isIslandUnlocked(state, a) && isIslandUnlocked(state, b)
    );
    if (activeLinks.length > 0) {
      const [fromId, toId] = activeLinks[Math.floor(Math.random() * activeLinks.length)];
      const rev = Math.random() < 0.5;
      state.packets.push({
        from: rev ? toId : fromId,
        to: rev ? fromId : toId,
        t: 0,
        color: Math.random() < 0.5 ? '#5ec7b5' : '#eab364',
      });
    }
  }
  for (let i = state.packets.length - 1; i >= 0; i--) {
    state.packets[i].t += dt * (state.techs.sky_rails ? 0.85 : 0.45);
    if (state.packets[i].t >= 1) state.packets.splice(i, 1);
  }

  // Particles & Popups
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 0.08 * dt;
    p.life -= dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.popups.length - 1; i >= 0; i--) {
    const pop = state.popups[i];
    pop.y -= 0.045 * dt;
    pop.life -= dt;
    if (pop.life <= 0) state.popups.splice(i, 1);
  }
}
