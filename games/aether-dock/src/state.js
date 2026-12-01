import {
  ASCEND_MIN_ALTITUDE,
  BUILDING_DEFS,
  CREW_DEFS,
  ISLANDS,
  LEGACY_PERKS,
  TECH_DEFS,
} from './data.js';

export const SAVE_KEY = 'aether_dock_coop_save_v1';

export function createInitialState(legacy = { stars: 0, ascensions: 0, perks: {} }) {
  const perks = legacy.perks || {};
  const kitRank = perks.starting_kit || 0;
  const bondRank = perks.trusted_bonds || 0;

  const buildings = {};
  for (const def of BUILDING_DEFS) {
    buildings[def.id] = {
      level: def.id === 'hearth' || def.id === 'turbine' ? 1 : 0,
      hp: 100,
    };
  }

  const crew = {};
  CREW_DEFS.forEach((def, idx) => {
    crew[def.id] = {
      unlocked: def.id === 'minato',
      x: 0.5 + (idx - 1) * 0.03,
      y: 0.54,
      targetX: 0.5,
      targetY: 0.54,
      targetBuilding: 'hearth',
      state: 'working', // 'working' | 'moving' | 'resting'
      stamina: 100,
      bondExp: 0,
      bondLevel: 1,
      tactic: 'balanced',
      bubbleText: def.id === 'minato' ? 'さあ、空島を開拓しよう！' : '',
      bubbleTimer: def.id === 'minato' ? 5 : 0,
      workTimer: 0,
    };
  });

  return {
    version: 1,
    lastSavedAt: Date.now(),
    playTimeSec: 0,
    altitude: 0,
    maxAltitudeEver: 0,
    resources: {
      timber: 20 + kitRank * 60,
      aether: 8 + kitRank * 25,
      bio: 10 + kitRank * 20,
      bond: 5 + bondRank * 25,
    },
    buildings,
    techs: {},
    crew,
    synergy: 30, // 0..100
    syncCombo: 0,
    syncComboTimer: 0,
    syncRings: [], // active co-op rings on buildings
    skyDrops: [], // floating collectible crystals / crates
    particles: [],
    popups: [],
    packets: [],
    weather: {
      type: 'clear', // 'clear' | 'sunburst' | 'storm'
      timer: 45,
    },
    activeBuffs: {
      overdrive: 0,
      aegis: 0,
    },
    expedition: null, // { id, remaining, total, crewBonus }
    twoPlayerMode: false,
    p2: {
      x: 0.44,
      y: 0.56,
      vx: 0,
      vy: 0,
      cooldown: 0,
      pulse: 0,
    },
    selectedBuildingId: 'hearth',
    logs: [
      {
        time: '00:00',
        text: '蒼穹の浮遊開拓船団が起動しました！中央ハースや光る結晶をクリックしよう。',
        kind: 'info',
      },
    ],
    stats: {
      clicks: 0,
      syncs: 0,
      dualSyncs: 0,
      expeditionsDone: 0,
    },
    legacy: {
      stars: legacy.stars || 0,
      ascensions: legacy.ascensions || 0,
      perks: { ...perks },
    },
  };
}

export function isIslandUnlocked(state, islandId) {
  if (islandId === 'hub' || islandId === 'quarry_isle') return true;
  if (islandId === 'bio_isle') {
    return (
      state.buildings.biodome.level > 0 ||
      state.resources.timber >= 25 ||
      state.altitude >= 30
    );
  }
  if (islandId === 'dock_isle') {
    return (
      state.buildings.dock.level > 0 ||
      state.altitude >= 120 ||
      state.resources.timber >= 140
    );
  }
  return false;
}

export function getBuildingPosition(buildingId) {
  const def = BUILDING_DEFS.find((b) => b.id === buildingId);
  const isl = ISLANDS.find((i) => i.id === def?.island);
  if (!def || !isl) return { x: 0.5, y: 0.5 };
  return {
    x: isl.cx + def.offset.x,
    y: isl.cy + def.offset.y,
  };
}

export function getBuildingCost(state, buildingId) {
  const def = BUILDING_DEFS.find((b) => b.id === buildingId);
  if (!def) return null;
  const lv = state.buildings[buildingId]?.level || 0;
  const swiftRank = state.legacy.perks.swift_keel || 0;
  const discount = Math.max(0.55, 1 - swiftRank * 0.1);
  const factor = Math.pow(def.costScale, lv) * discount;
  return {
    timber: Math.round(def.baseCost.timber * factor),
    aether: Math.round(def.baseCost.aether * factor),
    bio: Math.round(def.baseCost.bio * factor),
  };
}

export function canAfford(resources, cost) {
  if (!cost) return false;
  return (
    resources.timber >= (cost.timber || 0) &&
    resources.aether >= (cost.aether || 0) &&
    resources.bio >= (cost.bio || 0) &&
    resources.bond >= (cost.bond || 0)
  );
}

export function spendResources(resources, cost) {
  resources.timber -= cost.timber || 0;
  resources.aether -= cost.aether || 0;
  resources.bio -= cost.bio || 0;
  resources.bond -= cost.bond || 0;
}

export function computeEconomy(state) {
  let powerSupply = 0;
  let powerDemand = 0;

  const isStorm = state.weather.type === 'storm';
  const stormCap = Boolean(state.techs.storm_capacitor);

  for (const def of BUILDING_DEFS) {
    const bState = state.buildings[def.id];
    if (!bState || bState.level <= 0) continue;
    const hpFactor = bState.hp > 20 ? 1 : 0.45;
    if (def.powerDelta >= 0) {
      let mult = hpFactor;
      if (def.id === 'turbine' && isStorm && stormCap) mult *= 2;
      powerSupply += def.powerDelta * bState.level * mult;
    } else {
      powerDemand += Math.abs(def.powerDelta) * bState.level;
    }
  }

  let powerRatio = powerDemand === 0 ? 1 : Math.min(1, powerSupply / powerDemand);
  if (state.activeBuffs.overdrive > 0) {
    powerRatio = 1;
  }

  const compassRank = state.legacy.perks.star_compass || 0;
  const bondRank = state.legacy.perks.trusted_bonds || 0;
  const swiftRank = state.legacy.perks.swift_keel || 0;

  const obsLv = state.buildings.observatory?.level || 0;
  const obsMult = 1 + obsLv * 0.14;
  const legacyProdMult = 1 + compassRank * 0.4;
  const condenserMult = state.techs.aether_condenser ? 1.65 : 1;
  const sunburstMult = state.weather.type === 'sunburst' ? 1.35 : 1;
  const overdriveMult = state.activeBuffs.overdrive > 0 ? 2.2 : 1;

  // Crew presence bonus per building
  const buildingCrewBonus = {};
  for (const cId of Object.keys(state.crew)) {
    const c = state.crew[cId];
    if (!c.unlocked || c.state === 'resting') continue;
    const def = CREW_DEFS.find((d) => d.id === cId);
    const isSpec = def?.specialty.includes(c.targetBuilding);
    const bonus = (isSpec ? 0.35 : 0.18) * (1 + (c.bondLevel - 1) * 0.12);
    buildingCrewBonus[c.targetBuilding] =
      (buildingCrewBonus[c.targetBuilding] || 1) + bonus;
  }

  const rates = { timber: 0, aether: 0, bio: 0, bond: 0 };
  let altitudeRate = 0;

  for (const def of BUILDING_DEFS) {
    const bState = state.buildings[def.id];
    if (!bState || bState.level <= 0) continue;
    const hpMult = 0.35 + 0.65 * (bState.hp / 100);
    const powMult = def.powerDelta >= 0 ? 1 : 0.35 + 0.65 * powerRatio;
    const crewMult = buildingCrewBonus[def.id] || 1;
    const globalMult =
      obsMult * legacyProdMult * sunburstMult * overdriveMult * hpMult * powMult * crewMult;

    rates.timber += def.output.timber * bState.level * globalMult * condenserMult;
    rates.aether += def.output.aether * bState.level * globalMult * condenserMult;
    rates.bio += def.output.bio * bState.level * globalMult;
    rates.bond +=
      def.output.bond * bState.level * globalMult * (1 + bondRank * 0.5);

    if (def.altitudePerSec > 0) {
      let altMult = powMult * hpMult * (1 + swiftRank * 0.35) * crewMult;
      if (state.activeBuffs.aegis > 0) altMult *= 2;
      if (state.activeBuffs.overdrive > 0) altMult *= 1.4;
      altitudeRate += def.altitudePerSec * bState.level * altMult;
    }
  }

  return {
    powerSupply: Math.round(powerSupply),
    powerDemand: Math.round(powerDemand),
    powerRatio,
    rates,
    altitudeRate,
  };
}

export function getAscendReward(state) {
  if (state.altitude < ASCEND_MIN_ALTITUDE) return 0;
  const obsBonus = 1 + (state.buildings.observatory?.level || 0) * 0.08;
  return Math.max(
    1,
    Math.floor(Math.pow(state.altitude / ASCEND_MIN_ALTITUDE, 0.85) * 2 * obsBonus)
  );
}

export function getLegacyPerkCost(perkDef, currentRank) {
  return perkDef.baseCost + currentRank;
}

export function saveGame(state) {
  try {
    const snapshot = {
      ...state,
      lastSavedAt: Date.now(),
      particles: [],
      popups: [],
      packets: [],
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function loadGame() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.buildings) return null;

    // Merge with fresh defaults so schema additions remain safe
    const base = createInitialState(parsed.legacy);
    const merged = {
      ...base,
      ...parsed,
      resources: { ...base.resources, ...(parsed.resources || {}) },
      buildings: { ...base.buildings, ...(parsed.buildings || {}) },
      techs: { ...(parsed.techs || {}) },
      crew: { ...base.crew },
      weather: { ...base.weather, ...(parsed.weather || {}) },
      activeBuffs: { ...base.activeBuffs, ...(parsed.activeBuffs || {}) },
      p2: { ...base.p2, ...(parsed.p2 || {}) },
      stats: { ...base.stats, ...(parsed.stats || {}) },
      legacy: {
        stars: parsed.legacy?.stars || 0,
        ascensions: parsed.legacy?.ascensions || 0,
        perks: { ...(parsed.legacy?.perks || {}) },
      },
      particles: [],
      popups: [],
      packets: [],
      syncRings: Array.isArray(parsed.syncRings) ? parsed.syncRings : [],
      skyDrops: Array.isArray(parsed.skyDrops) ? parsed.skyDrops : [],
      logs: Array.isArray(parsed.logs) && parsed.logs.length ? parsed.logs.slice(0, 25) : base.logs,
    };

    for (const def of CREW_DEFS) {
      merged.crew[def.id] = {
        ...base.crew[def.id],
        ...(parsed.crew?.[def.id] || {}),
      };
    }

    // Apply modest offline catch-up progress (capped at 2 hours)
    const elapsedSec = Math.min(7200, Math.max(0, (Date.now() - (parsed.lastSavedAt || Date.now())) / 1000));
    if (elapsedSec > 10) {
      const econ = computeEconomy(merged);
      const offlineFactor = 0.55;
      merged.resources.timber += econ.rates.timber * elapsedSec * offlineFactor;
      merged.resources.aether += econ.rates.aether * elapsedSec * offlineFactor;
      merged.resources.bio += econ.rates.bio * elapsedSec * offlineFactor;
      merged.resources.bond += econ.rates.bond * elapsedSec * offlineFactor;
      merged.altitude += econ.altitudeRate * elapsedSec * offlineFactor;
      merged.maxAltitudeEver = Math.max(merged.maxAltitudeEver, merged.altitude);
      if (merged.expedition) {
        merged.expedition.remaining = Math.max(0, merged.expedition.remaining - elapsedSec);
      }
      merged._offlineReport = {
        seconds: Math.round(elapsedSec),
        timber: Math.round(econ.rates.timber * elapsedSec * offlineFactor),
        aether: Math.round(econ.rates.aether * elapsedSec * offlineFactor),
      };
    }
    return merged;
  } catch {
    return null;
  }
}

export function addLog(state, text, kind = 'info') {
  const mins = Math.floor(state.playTimeSec / 60);
  const secs = Math.floor(state.playTimeSec % 60);
  const stamp = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  state.logs.unshift({ time: stamp, text, kind });
  if (state.logs.length > 24) state.logs.length = 24;
}

export function getClickYield(state) {
  const hearthLv = state.buildings.hearth?.level || 1;
  const gloveMult = state.techs.click_gloves ? 2 : 1;
  const compassRank = state.legacy.perks.star_compass || 0;
  const legacyMult = 1 + compassRank * 0.3;
  const comboMult = 1 + state.syncCombo * 0.25;
  return {
    timber: Math.round((2 + hearthLv * 1.4) * gloveMult * legacyMult * comboMult),
    aether: Math.round((1 + hearthLv * 0.85) * gloveMult * legacyMult * comboMult),
  };
}
