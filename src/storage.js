const STORAGE_KEY = 'ember_drift_save_v1';

const DEFAULT_SAVE = {
  coins: 0,
  bestTimeSec: 0,
  bestKills: 0,
  totalKills: 0,
  totalRuns: 0,
  victories: 0,
  selectedHeroId: 'kai',
  forge: {
    might: 0,
    vitality: 0,
    agility: 0,
    greed: 0,
    revival: 0,
  },
  settings: {
    sound: true,
    haptics: true,
    screenShake: true,
  },
};

export function loadSave() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SAVE);
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SAVE,
      ...parsed,
      forge: { ...DEFAULT_SAVE.forge, ...(parsed.forge || {}) },
      settings: { ...DEFAULT_SAVE.settings, ...(parsed.settings || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_SAVE);
  }
}

export function writeSave(save) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function resetSave() {
  const fresh = structuredClone(DEFAULT_SAVE);
  writeSave(fresh);
  return fresh;
}
