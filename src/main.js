import { HEROES, WEAPONS, PASSIVES, FORGE_UPGRADES, RUN_DURATION_SEC } from './data.js';
import { loadSave, writeSave } from './storage.js';
import { sound } from './audio.js';
import { GameEngine } from './engine.js';
import { GameRenderer } from './renderer.js';

const canvas = document.getElementById('game-canvas');
const renderer = new GameRenderer(canvas);

let saveData = loadSave();
sound.setEnabled(saveData.settings.sound);

let engine = null;
let rafId = null;
let lastFrameTime = 0;
let activePointerId = null;
let pointerStart = { x: 0, y: 0 };
let lastTapTime = 0;
let runRecorded = false;
let deferredInstallPrompt = null;

// DOM elements
const lobbyScreen = document.getElementById('lobby-screen');
const hud = document.getElementById('hud');
const heroListEl = document.getElementById('hero-list');
const lobbyCoinsEl = document.getElementById('lobby-coins');
const lobbyBestTimeEl = document.getElementById('lobby-best-time');
const lobbyBestKillsEl = document.getElementById('lobby-best-kills');

const hudXpFill = document.getElementById('hud-xp-fill');
const hudLevel = document.getElementById('hud-level');
const hudHpText = document.getElementById('hud-hp-text');
const hudKills = document.getElementById('hud-kills');
const hudCoins = document.getElementById('hud-coins');
const hudTimer = document.getElementById('hud-timer');
const hudGoalLabel = document.getElementById('hud-goal-label');
const hudSlots = document.getElementById('hud-slots');
const bossBarWrap = document.getElementById('boss-bar-wrap');
const bossNameEl = document.getElementById('boss-name');
const bossBarFill = document.getElementById('boss-bar-fill');
const eventBanner = document.getElementById('event-banner');
const eventBannerTitle = document.getElementById('event-banner-title');
const eventBannerSub = document.getElementById('event-banner-sub');
const btnDash = document.getElementById('btn-dash');
const dashCdText = document.getElementById('dash-cd-text');

const forgeModal = document.getElementById('forge-modal');
const forgeCoinsEl = document.getElementById('forge-coins');
const forgeListEl = document.getElementById('forge-list');
const guideModal = document.getElementById('guide-modal');
const levelupModal = document.getElementById('levelup-modal');
const levelupChoicesEl = document.getElementById('levelup-choices');
const chestModal = document.getElementById('chest-modal');
const chestRewardBox = document.getElementById('chest-reward-box');
const pauseModal = document.getElementById('pause-modal');
const pauseBuildSummary = document.getElementById('pause-build-summary');
const resultModal = document.getElementById('result-modal');

const btnInstallPwa = document.getElementById('btn-install-pwa');

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function vibrate(pattern) {
  if (!saveData.settings.haptics) return;
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore on unsupported browsers
    }
  }
}

function renderLobby() {
  lobbyCoinsEl.textContent = `🪙 ${saveData.coins}`;
  lobbyBestTimeEl.textContent = formatTime(saveData.bestTimeSec);
  lobbyBestKillsEl.textContent = String(saveData.bestKills);

  heroListEl.innerHTML = '';
  for (const h of HEROES) {
    const weapon = WEAPONS[h.weaponId];
    const selected = saveData.selectedHeroId === h.id;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `hero-card${selected ? ' selected' : ''}`;
    card.setAttribute('role', 'radio');
    card.setAttribute('aria-checked', String(selected));
    card.innerHTML = `
      <div class="hero-avatar" style="border: 2px solid ${h.color}">${weapon.icon}</div>
      <div class="hero-info">
        <div class="hero-name-row">
          <span class="hero-name">${h.name}</span>
          <span class="hero-role">${h.title}</span>
        </div>
        <div class="hero-trait">${h.trait}</div>
        <div class="hero-desc">${h.desc}</div>
      </div>
    `;
    card.addEventListener('click', () => {
      sound.unlock();
      saveData.selectedHeroId = h.id;
      writeSave(saveData);
      renderLobby();
    });
    heroListEl.appendChild(card);
  }
}

function renderForge() {
  forgeCoinsEl.textContent = `🪙 ${saveData.coins}`;
  forgeListEl.innerHTML = '';
  for (const upg of FORGE_UPGRADES) {
    const lv = saveData.forge[upg.id] || 0;
    const isMax = lv >= upg.maxLevel;
    const cost = isMax ? null : upg.costs[lv];

    let pips = '';
    for (let i = 0; i < upg.maxLevel; i++) {
      pips += `<span class="pip${i < lv ? ' filled' : ''}"></span>`;
    }

    const row = document.createElement('div');
    row.className = 'forge-row';
    row.innerHTML = `
      <div class="forge-info">
        <div class="forge-name">${upg.icon} ${upg.name} <small>(Lv.${lv}/${upg.maxLevel})</small></div>
        <div class="forge-desc">${upg.desc}</div>
        <div class="forge-pips">${pips}</div>
      </div>
      <button class="forge-buy-btn" type="button" ${isMax || saveData.coins < cost ? 'disabled' : ''}>
        ${isMax ? 'MAX' : `🪙 ${cost}`}
      </button>
    `;
    const btn = row.querySelector('button');
    btn.addEventListener('click', () => {
      if (isMax || saveData.coins < cost) return;
      sound.unlock();
      sound.playLevelUp();
      vibrate(25);
      saveData.coins -= cost;
      saveData.forge[upg.id] = lv + 1;
      writeSave(saveData);
      renderForge();
      renderLobby();
    });
    forgeListEl.appendChild(row);
  }
}

function syncSettingsUI() {
  document.getElementById('toggle-sound').checked = saveData.settings.sound;
  document.getElementById('toggle-haptics').checked = saveData.settings.haptics;
  document.getElementById('toggle-shake').checked = saveData.settings.screenShake;
  document.getElementById('pause-toggle-sound').checked = saveData.settings.sound;
  document.getElementById('pause-toggle-haptics').checked = saveData.settings.haptics;
}

function startRun() {
  sound.unlock();
  vibrate(20);
  runRecorded = false;
  lobbyScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  resultModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  chestModal.classList.add('hidden');

  renderer.resize();

  engine = new GameEngine({
    heroId: saveData.selectedHeroId,
    saveData,
    callbacks: {
      onEvent: handleEngineEvent,
    },
  });

  lastFrameTime = performance.now();
  if (rafId) cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(gameLoop);
}

function handleEngineEvent(event, payload) {
  switch (event) {
    case 'gem':
      sound.playGem();
      break;
    case 'hit':
      sound.playHit(payload?.isCrit);
      break;
    case 'dash':
      sound.playDash();
      vibrate(15);
      break;
    case 'playerHurt':
      sound.playPlayerHurt();
      vibrate([30, 20, 30]);
      break;
    case 'levelUp':
      sound.playLevelUp();
      vibrate(40);
      showLevelUpModal();
      break;
    case 'chest':
      sound.playChest();
      vibrate([30, 30, 60]);
      showChestModal();
      break;
    case 'bossWarn':
      sound.playBossWarn();
      vibrate([50, 40, 80]);
      break;
    case 'bomb':
      sound.playBomb();
      vibrate(60);
      break;
    case 'victory':
      sound.playVictory();
      vibrate([40, 30, 40, 30, 90]);
      recordRunProgress(true);
      showResultModal(true);
      break;
    case 'gameover':
      sound.playDefeat();
      vibrate([80, 40, 80]);
      recordRunProgress(false);
      showResultModal(false);
      break;
  }
}

function recordRunProgress(isVictory) {
  if (runRecorded || !engine) return;
  runRecorded = true;
  saveData.coins += engine.player.coins;
  saveData.totalKills += engine.player.kills;
  saveData.totalRuns += 1;
  if (isVictory) saveData.victories += 1;
  if (engine.elapsed > saveData.bestTimeSec) {
    saveData.bestTimeSec = Math.floor(engine.elapsed);
  }
  if (engine.player.kills > saveData.bestKills) {
    saveData.bestKills = engine.player.kills;
  }
  writeSave(saveData);
}

function renderSlots(container) {
  if (!engine) return;
  let html = '';
  for (const w of engine.weapons) {
    const def = WEAPONS[w.id];
    html += `<span class="slot-chip${w.evolved ? ' evolved' : ''}">${def.icon} ${w.evolved ? '★' : `Lv.${w.level}`}</span>`;
  }
  for (const [pid, lv] of Object.entries(engine.passives)) {
    const def = PASSIVES[pid];
    html += `<span class="slot-chip">${def.icon} Lv.${lv}</span>`;
  }
  container.innerHTML = html;
}

function updateHUD() {
  if (!engine) return;
  const p = engine.player;
  const xpPct = Math.min(100, (p.xp / p.xpToNext) * 100);
  hudXpFill.style.width = `${xpPct.toFixed(1)}%`;
  hudLevel.textContent = `LV.${p.level}`;
  hudHpText.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
  hudKills.textContent = `☠ ${p.kills}`;
  hudCoins.textContent = `🪙 ${p.coins}`;
  hudTimer.textContent = formatTime(engine.elapsed);
  hudGoalLabel.textContent = engine.endlessMode
    ? 'ENDLESS'
    : engine.elapsed >= RUN_DURATION_SEC
      ? 'BOSS FIGHT'
      : 'TARGET 05:00';

  renderSlots(hudSlots);

  // Dash button cooldown
  if (p.dashCooldown > 0) {
    btnDash.classList.add('cooling');
    dashCdText.textContent = `${p.dashCooldown.toFixed(1)}s`;
  } else {
    btnDash.classList.remove('cooling');
    dashCdText.textContent = 'READY';
  }

  // Boss HP bar
  const boss = engine.enemies.find((e) => e.isBoss);
  if (boss) {
    bossBarWrap.classList.remove('hidden');
    bossNameEl.textContent = boss.name;
    bossBarFill.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100).toFixed(1)}%`;
  } else {
    bossBarWrap.classList.add('hidden');
  }

  // Event banner
  if (engine.banner) {
    eventBanner.classList.remove('hidden');
    eventBannerTitle.textContent = engine.banner.text;
    eventBannerTitle.style.color = engine.banner.color;
    eventBannerSub.textContent = engine.banner.subtext;
  } else {
    eventBanner.classList.add('hidden');
  }
}

function showLevelUpModal() {
  if (!engine) return;
  engine.setJoystick(false);
  activePointerId = null;
  levelupChoicesEl.innerHTML = '';

  engine.pendingChoices.forEach((c, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `choice-card${c.kind === 'evolve' ? ' evolve' : ''}`;
    btn.innerHTML = `
      <div class="choice-icon">${c.icon}</div>
      <div class="choice-body">
        <div class="choice-top">
          <span class="choice-name">${c.name}</span>
          <span class="choice-tag">${c.tag}</span>
        </div>
        <div class="choice-desc">${c.desc}</div>
        ${c.synergy ? `<div class="choice-synergy">${c.synergy}</div>` : ''}
      </div>
    `;
    btn.addEventListener('click', () => {
      sound.unlock();
      vibrate(20);
      engine.selectLevelUpChoice(idx);
      levelupModal.classList.add('hidden');
      lastFrameTime = performance.now();
    });
    levelupChoicesEl.appendChild(btn);
  });

  levelupModal.classList.remove('hidden');
}

function showChestModal() {
  if (!engine || !engine.lastChestReward) return;
  engine.setJoystick(false);
  activePointerId = null;
  const r = engine.lastChestReward;
  chestRewardBox.innerHTML = `
    <div class="chest-icon-big">${r.icon}</div>
    <div class="chest-reward-title">${r.title}</div>
    <div class="chest-reward-desc">${r.desc}</div>
    <div class="chest-coins">+${r.coins} 🪙 / HP +20</div>
  `;
  chestModal.classList.remove('hidden');
}

function showResultModal(isVictory) {
  if (!engine) return;
  engine.setJoystick(false);
  activePointerId = null;

  document.getElementById('result-eyebrow').textContent = isVictory ? 'VICTORY!' : 'DEFEATED';
  document.getElementById('result-title').textContent = isVictory
    ? '魔王イグニスを撃破！'
    : '力尽きた…';
  document.getElementById('result-subtitle').textContent = isVictory
    ? '見事5分間の激戦を生き抜き、戦場を制覇した！'
    : '鍛冶場で基礎能力を強化して再挑戦しよう！';

  document.getElementById('res-time').textContent = formatTime(engine.elapsed);
  document.getElementById('res-level').textContent = String(engine.player.level);
  document.getElementById('res-kills').textContent = String(engine.player.kills);
  document.getElementById('res-coins').textContent = `+${engine.player.coins}G`;

  const resWeapons = document.getElementById('res-weapons');
  renderSlots(resWeapons);

  const btnEndless = document.getElementById('btn-endless');
  if (isVictory && !engine.endlessMode) {
    btnEndless.classList.remove('hidden');
  } else {
    btnEndless.classList.add('hidden');
  }

  resultModal.classList.remove('hidden');
}

function returnToLobby() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  engine = null;
  hud.classList.add('hidden');
  pauseModal.classList.add('hidden');
  resultModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  chestModal.classList.add('hidden');
  lobbyScreen.classList.remove('hidden');
  renderLobby();
}

function gameLoop(now) {
  const dt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;

  if (engine) {
    engine.update(dt);
    renderer.render(engine, saveData.settings.screenShake);
    updateHUD();
  }

  rafId = requestAnimationFrame(gameLoop);
}

// Pointer Controls (Floating Thumb Joystick + Double-Tap Dash)
canvas.addEventListener('pointerdown', (e) => {
  if (!engine || engine.state !== 'playing') return;
  sound.unlock();
  if (activePointerId !== null) return;

  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  const now = performance.now();
  if (now - lastTapTime < 260) {
    engine.triggerDash();
    lastTapTime = 0;
  } else {
    lastTapTime = now;
  }

  activePointerId = e.pointerId;
  pointerStart = { x, y };
  canvas.setPointerCapture?.(e.pointerId);
  engine.setJoystick(true, x, y, x, y);
});

canvas.addEventListener('pointermove', (e) => {
  if (!engine || e.pointerId !== activePointerId) return;
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  engine.setJoystick(true, pointerStart.x, pointerStart.y, x, y);
});

function releaseJoystick(e) {
  if (!engine || e.pointerId !== activePointerId) return;
  activePointerId = null;
  engine.setJoystick(false);
}
canvas.addEventListener('pointerup', releaseJoystick);
canvas.addEventListener('pointercancel', releaseJoystick);

// Keyboard support for desktop / emulator play
window.addEventListener('keydown', (e) => {
  if (!engine) return;
  if (e.code === 'Escape') {
    if (engine.state === 'playing') openPause();
    else if (engine.state === 'paused') closePause();
    return;
  }
  engine.setKey(e.code, true);
});
window.addEventListener('keyup', (e) => {
  if (!engine) return;
  engine.setKey(e.code, false);
});

function openPause() {
  if (!engine || engine.state !== 'playing') return;
  engine.pause();
  engine.setJoystick(false);
  activePointerId = null;
  renderSlots(pauseBuildSummary);
  syncSettingsUI();
  pauseModal.classList.remove('hidden');
}

function closePause() {
  if (!engine || engine.state !== 'paused') return;
  pauseModal.classList.add('hidden');
  engine.resume();
  lastFrameTime = performance.now();
}

// Button Bindings
document.getElementById('btn-start-run').addEventListener('click', startRun);
btnDash.addEventListener('click', () => {
  if (!engine) return;
  sound.unlock();
  engine.triggerDash();
});
document.getElementById('btn-pause').addEventListener('click', openPause);
document.getElementById('btn-resume').addEventListener('click', closePause);
document.getElementById('btn-retire').addEventListener('click', () => {
  recordRunProgress(false);
  returnToLobby();
});

document.getElementById('btn-close-chest').addEventListener('click', () => {
  if (!engine) return;
  engine.closeChest();
  chestModal.classList.add('hidden');
  lastFrameTime = performance.now();
});

document.getElementById('btn-open-forge').addEventListener('click', () => {
  sound.unlock();
  renderForge();
  forgeModal.classList.remove('hidden');
});
document.getElementById('btn-close-forge').addEventListener('click', () => {
  forgeModal.classList.add('hidden');
});

document.getElementById('btn-open-guide').addEventListener('click', () => {
  sound.unlock();
  syncSettingsUI();
  guideModal.classList.remove('hidden');
});
document.getElementById('btn-close-guide').addEventListener('click', () => {
  guideModal.classList.add('hidden');
});

document.getElementById('btn-retry').addEventListener('click', startRun);
document.getElementById('btn-back-lobby').addEventListener('click', returnToLobby);
document.getElementById('btn-endless').addEventListener('click', () => {
  if (!engine) return;
  runRecorded = false; // Allow recording final endless stats later
  resultModal.classList.add('hidden');
  engine.continueEndless();
  lastFrameTime = performance.now();
});

// Settings toggles
function bindToggle(id, key) {
  document.getElementById(id).addEventListener('change', (e) => {
    saveData.settings[key] = e.target.checked;
    if (key === 'sound') sound.setEnabled(e.target.checked);
    writeSave(saveData);
    syncSettingsUI();
  });
}
bindToggle('toggle-sound', 'sound');
bindToggle('toggle-haptics', 'haptics');
bindToggle('toggle-shake', 'screenShake');
bindToggle('pause-toggle-sound', 'sound');
bindToggle('pause-toggle-haptics', 'haptics');

// Auto-pause if app goes background on Android
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine && engine.state === 'playing') {
    openPause();
  }
});

window.addEventListener('resize', () => {
  renderer.resize();
});

// PWA Service Worker & Install Prompt
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  btnInstallPwa.classList.remove('hidden');
});

btnInstallPwa.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  btnInstallPwa.classList.add('hidden');
});

// Initial render
renderer.resize();
renderLobby();
syncSettingsUI();
