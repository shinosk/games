import { sound } from './audio.js';
import { hitTestCanvas, renderSimulation } from './renderer.js';
import {
  activateCoopSkill,
  buyLegacyPerk,
  cheerCrew,
  clickBuilding,
  collectSkyDrop,
  performAscension,
  setCrewTactic,
  startExpedition,
  stepP2Drone,
  stepSimulation,
  triggerP2Action,
  triggerSyncRing,
  unlockTech,
  upgradeBuilding,
} from './simulation.js';
import { addLog, createInitialState, loadGame, saveGame } from './state.js';
import { GameUI } from './ui.js';

let state = loadGame() || createInitialState();

if (state._offlineReport) {
  const rep = state._offlineReport;
  delete state._offlineReport;
  addLog(
    state,
    `おかえりなさい！留守中（${rep.seconds}秒）に仲間が資材+${rep.timber}, エーテル+${rep.aether}を集めてくれました。`,
    'coop'
  );
}

const canvas = document.getElementById('sim-canvas');
const inputKeys = new Set();

const ui = new GameUI({
  onUpgradeBuilding(buildingId) {
    if (upgradeBuilding(state, buildingId)) {
      ui.update(state, sound.muted);
    }
  },
  onSelectBuilding(buildingId) {
    state.selectedBuildingId = buildingId;
    ui.update(state, sound.muted);
  },
  onUnlockTech(techId) {
    if (unlockTech(state, techId)) {
      ui.update(state, sound.muted);
    }
  },
  onActivateSkill(skillId) {
    if (activateCoopSkill(state, skillId)) {
      ui.update(state, sound.muted);
    }
  },
  onCheerCrew(crewId) {
    if (cheerCrew(state, crewId)) {
      ui.update(state, sound.muted);
    }
  },
  onSetTactic(crewId, tacticId) {
    setCrewTactic(state, crewId, tacticId);
    ui.update(state, sound.muted);
  },
  onStartExpedition(expId) {
    if (startExpedition(state, expId)) {
      ui.update(state, sound.muted);
    }
  },
  onBuyLegacyPerk(perkId) {
    if (buyLegacyPerk(state, perkId)) {
      saveGame(state);
      ui.update(state, sound.muted);
    }
  },
  onAscend() {
    if (!window.confirm('現在の施設と資源をリセットし、「開拓の星」を獲得して新空域へ出航しますか？')) {
      return;
    }
    const nextState = performAscension(state);
    if (nextState) {
      state = nextState;
      saveGame(state);
      ui.update(state, sound.muted);
    }
  },
  onToggleTwoPlayer() {
    state.twoPlayerMode = !state.twoPlayerMode;
    document.getElementById('btn-two-player')?.blur();
    addLog(
      state,
      state.twoPlayerMode
        ? '2Pローカル協力モードON！P2は矢印キー/WASDで移動、Space/Enterでアクション！'
        : '2Pローカル協力モードをOFFにしました（AI仲間と協力中）。',
      'coop'
    );
    ui.update(state, sound.muted);
  },
  onToggleMute() {
    sound.setMuted(!sound.muted);
    document.getElementById('btn-mute')?.blur();
    ui.update(state, sound.muted);
  },
  onManualSave() {
    if (saveGame(state)) {
      addLog(state, '開拓データを手動セーブしました。', 'info');
      ui.update(state, sound.muted);
    }
  },
  onHardReset() {
    if (!window.confirm('本当にすべてのセーブデータ（開拓の星も含む）を初期化しますか？')) {
      return;
    }
    state = createInitialState();
    saveGame(state);
    ui.update(state, sound.muted);
  },
  onQuickHarvest() {
    clickBuilding(state, 'hearth', false);
    ui.update(state, sound.muted);
  },
});

// Canvas pointer click
canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const normX = (e.clientX - rect.left) / rect.width;
  const normY = (e.clientY - rect.top) / rect.height;

  const hit = hitTestCanvas(state, normX, normY);
  if (!hit) {
    return;
  }

  if (hit.type === 'sync') {
    const ring = state.syncRings[hit.index];
    const p2Dist =
      state.twoPlayerMode && ring ? Math.hypot(state.p2.x - ring.x, state.p2.y - ring.y) : 999;
    triggerSyncRing(state, hit.index, p2Dist < 0.095 ? 'dual' : 'p1');
  } else if (hit.type === 'drop') {
    collectSkyDrop(state, hit.index, false);
  } else if (hit.type === 'building') {
    clickBuilding(state, hit.id, false);
    const card = document.getElementById(`bcard-${hit.id}`);
    if (card && ui.activeTab === 'build') {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
  ui.update(state, sound.muted);
});

// Keyboard controls for 2P Local Co-op Drone
window.addEventListener('keydown', (e) => {
  if (!state.twoPlayerMode) return;
  const moveKeys = [
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
  ];
  if (moveKeys.includes(e.code)) {
    if (document.activeElement?.tagName !== 'INPUT') {
      e.preventDefault();
    }
    inputKeys.add(e.code);
  }
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) {
      document.activeElement.blur();
    }
    triggerP2Action(state);
    ui.update(state, sound.muted);
  }
});

window.addEventListener('keyup', (e) => {
  inputKeys.delete(e.code);
});

// Main loop
let lastTs = performance.now();
let uiTimer = 0;
let saveTimer = 0;

function frame(now) {
  const dt = Math.min(0.1, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;

  stepP2Drone(state, dt, inputKeys);
  stepSimulation(state, dt);
  renderSimulation(canvas, state, now / 1000);

  uiTimer += dt;
  if (uiTimer >= 0.14) {
    uiTimer = 0;
    ui.update(state, sound.muted);
  }

  saveTimer += dt;
  if (saveTimer >= 12) {
    saveTimer = 0;
    saveGame(state);
  }

  requestAnimationFrame(frame);
}

window.addEventListener('beforeunload', () => saveGame(state));

ui.update(state, sound.muted);
requestAnimationFrame(frame);
