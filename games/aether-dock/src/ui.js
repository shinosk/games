import {
  ASCEND_MIN_ALTITUDE,
  BUILDING_DEFS,
  COOP_SKILLS,
  CREW_DEFS,
  EXPEDITIONS,
  ISLANDS,
  LEGACY_PERKS,
  RESOURCE_META,
  TECH_DEFS,
} from './data.js';
import {
  canAfford,
  computeEconomy,
  getAscendReward,
  getBuildingCost,
  getClickYield,
  getLegacyPerkCost,
  isIslandUnlocked,
} from './state.js';

function fmt(num) {
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e4) return `${(num / 1e3).toFixed(1)}K`;
  return Math.floor(num).toLocaleString('ja-JP');
}

function fmtRate(num) {
  if (num <= 0.01) return '+0.0/s';
  return `+${num.toFixed(1)}/s`;
}

function costHtml(cost, resources) {
  const parts = [];
  for (const key of ['timber', 'aether', 'bio', 'bond']) {
    const val = cost[key] || 0;
    if (val <= 0) continue;
    const ok = (resources[key] || 0) >= val;
    parts.push(
      `<span class="cost-pill ${ok ? 'ok' : 'short'}">${RESOURCE_META[key].label} ${fmt(val)}</span>`
    );
  }
  return parts.join('');
}

export class GameUI {
  constructor(handlers) {
    this.handlers = handlers;
    this.activeTab = 'build'; // 'build' | 'coop' | 'voyage'
    this.lastTechCount = -1;
    this.lastLegacyAsc = -1;
    this.lastUnlockedKey = '';
    this.lastExpState = '';

    this.el = {
      resTimber: document.getElementById('res-timber'),
      rateTimber: document.getElementById('rate-timber'),
      resAether: document.getElementById('res-aether'),
      rateAether: document.getElementById('rate-aether'),
      resBio: document.getElementById('res-bio'),
      rateBio: document.getElementById('rate-bio'),
      resBond: document.getElementById('res-bond'),
      rateBond: document.getElementById('rate-bond'),
      powerText: document.getElementById('power-text'),
      powerFill: document.getElementById('power-fill'),
      altitudeText: document.getElementById('altitude-text'),
      altitudeRate: document.getElementById('altitude-rate'),
      weatherBadge: document.getElementById('weather-badge'),
      synergyFill: document.getElementById('synergy-fill'),
      synergyText: document.getElementById('synergy-text'),
      comboBadge: document.getElementById('combo-badge'),
      btnTwoPlayer: document.getElementById('btn-two-player'),
      btnMute: document.getElementById('btn-mute'),
      btnSave: document.getElementById('btn-save'),
      btnReset: document.getElementById('btn-reset'),
      tabButtons: document.querySelectorAll('.tab-btn'),
      panelBuild: document.getElementById('tab-build'),
      panelCoop: document.getElementById('tab-coop'),
      panelVoyage: document.getElementById('tab-voyage'),
      logList: document.getElementById('log-list'),
      clickHintBtn: document.getElementById('btn-quick-harvest'),
      p2HintBar: document.getElementById('p2-hint-bar'),
    };

    this.bindEvents();
    this.buildStaticPanels();
  }

  bindEvents() {
    this.el.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTab(btn.dataset.tab);
      });
    });

    this.el.btnTwoPlayer.addEventListener('click', () => this.handlers.onToggleTwoPlayer());
    this.el.btnMute.addEventListener('click', () => this.handlers.onToggleMute());
    this.el.btnSave.addEventListener('click', () => this.handlers.onManualSave());
    this.el.btnReset.addEventListener('click', () => this.handlers.onHardReset());
    this.el.clickHintBtn.addEventListener('click', () => this.handlers.onQuickHarvest());

    // Event delegation for panels
    this.el.panelBuild.addEventListener('click', (e) => {
      const buildBtn = e.target.closest('[data-upgrade-building]');
      if (buildBtn) {
        this.handlers.onUpgradeBuilding(buildBtn.dataset.upgradeBuilding);
        return;
      }
      const selectCard = e.target.closest('[data-select-building]');
      if (selectCard) {
        this.handlers.onSelectBuilding(selectCard.dataset.selectBuilding);
        return;
      }
      const techBtn = e.target.closest('[data-unlock-tech]');
      if (techBtn) {
        this.handlers.onUnlockTech(techBtn.dataset.unlockTech);
      }
    });

    this.el.panelCoop.addEventListener('click', (e) => {
      const skillBtn = e.target.closest('[data-coop-skill]');
      if (skillBtn) {
        this.handlers.onActivateSkill(skillBtn.dataset.coopSkill);
        return;
      }
      const cheerBtn = e.target.closest('[data-cheer-crew]');
      if (cheerBtn) {
        this.handlers.onCheerCrew(cheerBtn.dataset.cheerCrew);
        return;
      }
      const tacticBtn = e.target.closest('[data-crew-tactic]');
      if (tacticBtn) {
        this.handlers.onSetTactic(tacticBtn.dataset.crewId, tacticBtn.dataset.crewTactic);
      }
    });

    this.el.panelVoyage.addEventListener('click', (e) => {
      const expBtn = e.target.closest('[data-start-expedition]');
      if (expBtn) {
        this.handlers.onStartExpedition(expBtn.dataset.startExpedition);
        return;
      }
      const perkBtn = e.target.closest('[data-buy-perk]');
      if (perkBtn) {
        this.handlers.onBuyLegacyPerk(perkBtn.dataset.buyPerk);
        return;
      }
      const ascendBtn = e.target.closest('#btn-ascend');
      if (ascendBtn) {
        this.handlers.onAscend();
      }
    });
  }

  setTab(tabId) {
    this.activeTab = tabId;
    this.el.tabButtons.forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabId);
    });
    this.el.panelBuild.classList.toggle('hidden', tabId !== 'build');
    this.el.panelCoop.classList.toggle('hidden', tabId !== 'coop');
    this.el.panelVoyage.classList.toggle('hidden', tabId !== 'voyage');
  }

  buildStaticPanels() {
    // Build Tab Skeleton
    const bCards = BUILDING_DEFS.map(
      (def) => `
      <div class="item-card" id="bcard-${def.id}" data-select-building="${def.id}">
        <div class="item-head">
          <div>
            <div class="item-title">${def.name} <span class="lv-badge" id="blv-${def.id}">Lv.0</span></div>
            <div class="item-sub" id="bsub-${def.id}">${def.description}</div>
          </div>
          <button class="action-btn" id="bbtn-${def.id}" data-upgrade-building="${def.id}">建設</button>
        </div>
        <div class="item-foot">
          <div class="cost-row" id="bcost-${def.id}"></div>
          <div class="power-tag" id="bpow-${def.id}"></div>
        </div>
      </div>`
    ).join('');

    const tCards = TECH_DEFS.map(
      (tech) => `
      <div class="item-card tech-card" id="tcard-${tech.id}">
        <div class="item-head">
          <div>
            <div class="item-title">${tech.name}</div>
            <div class="item-sub">${tech.description}</div>
          </div>
          <button class="action-btn" id="tbtn-${tech.id}" data-unlock-tech="${tech.id}">開発</button>
        </div>
        <div class="item-foot">
          <div class="cost-row" id="tcost-${tech.id}"></div>
        </div>
      </div>`
    ).join('');

    this.el.panelBuild.innerHTML = `
      <section class="panel-group">
        <h2 class="group-title">空島施設</h2>
        <div class="card-stack">${bCards}</div>
      </section>
      <section class="panel-group">
        <h2 class="group-title">船団テクノロジー</h2>
        <div class="card-stack">${tCards}</div>
      </section>
    `;

    // Coop Tab Skeleton
    const skillCards = COOP_SKILLS.map(
      (sk) => `
      <div class="item-card skill-card" id="skcard-${sk.id}">
        <div class="item-head">
          <div>
            <div class="item-title">${sk.name} <span class="lv-badge">協力Pt ${sk.synergyCost}</span></div>
            <div class="item-sub">${sk.description}</div>
          </div>
          <button class="action-btn coop-btn" id="skbtn-${sk.id}" data-coop-skill="${sk.id}">発動</button>
        </div>
      </div>`
    ).join('');

    const crewCards = CREW_DEFS.map(
      (c) => `
      <div class="item-card crew-card" id="ccard-${c.id}">
        <div class="item-head">
          <div>
            <div class="item-title">
              <span class="crew-dot" style="background:${c.color}"></span>
              ${c.name} <span class="role-label">${c.role}</span>
              <span class="lv-badge" id="clv-${c.id}">絆Lv.1</span>
            </div>
            <div class="item-sub" id="cstatus-${c.id}">待機中</div>
          </div>
          <button class="action-btn" id="ccheer-${c.id}" data-cheer-crew="${c.id}">差し入れ (食糧12)</button>
        </div>
        <div class="stamina-wrap">
          <span class="stamina-label">スタミナ</span>
          <div class="meter-track"><div class="meter-fill bio" id="cstam-${c.id}" style="width:100%"></div></div>
        </div>
        <div class="tactic-row">
          ${c.tactics
            .map(
              (t) =>
                `<button class="tactic-btn" id="ctac-${c.id}-${t.id}" data-crew-id="${c.id}" data-crew-tactic="${t.id}">${t.label}</button>`
            )
            .join('')}
        </div>
      </div>`
    ).join('');

    this.el.panelCoop.innerHTML = `
      <section class="panel-group">
        <h2 class="group-title">協力作戦（シナジーゲージ消費）</h2>
        <div class="card-stack">${skillCards}</div>
      </section>
      <section class="panel-group">
        <h2 class="group-title">船団パートナー</h2>
        <div class="card-stack">${crewCards}</div>
      </section>
    `;

    // Voyage / Prestige Tab Skeleton
    const expCards = EXPEDITIONS.map(
      (ex) => `
      <div class="item-card" id="ecard-${ex.id}">
        <div class="item-head">
          <div>
            <div class="item-title">${ex.name} <span class="lv-badge">${ex.riskLabel} / ${ex.duration}s</span></div>
            <div class="item-sub">${ex.description}</div>
          </div>
          <button class="action-btn" id="ebtn-${ex.id}" data-start-expedition="${ex.id}">出航</button>
        </div>
        <div class="item-foot">
          <div class="cost-row" id="ecost-${ex.id}"></div>
          <span class="power-tag">高度+${ex.altitudeBonus}m</span>
        </div>
      </div>`
    ).join('');

    const perkCards = LEGACY_PERKS.map(
      (pk) => `
      <div class="item-card" id="pcard-${pk.id}">
        <div class="item-head">
          <div>
            <div class="item-title">${pk.name} <span class="lv-badge" id="plv-${pk.id}">0/${pk.maxRank}</span></div>
            <div class="item-sub">${pk.description}</div>
          </div>
          <button class="action-btn" id="pbtn-${pk.id}" data-buy-perk="${pk.id}">習得</button>
        </div>
      </div>`
    ).join('');

    this.el.panelVoyage.innerHTML = `
      <section class="panel-group">
        <h2 class="group-title">飛行船遠征</h2>
        <div id="expedition-status" class="exp-banner"></div>
        <div class="card-stack">${expCards}</div>
      </section>
      <section class="panel-group">
        <h2 class="group-title">新空域への出航（転生・永続強化）</h2>
        <div class="ascend-box">
          <div class="ascend-info">
            <div>所持 開拓の星: <strong id="legacy-stars">0</strong> ★（転生回数: <span id="legacy-count">0</span>）</div>
            <div class="item-sub" id="ascend-desc">高度 ${ASCEND_MIN_ALTITUDE}m に到達すると、船団を新空域へ導き永続スキルを解放できます。</div>
          </div>
          <button class="action-btn ascend-btn" id="btn-ascend" disabled>新空域へ出航</button>
        </div>
        <div class="card-stack">${perkCards}</div>
      </section>
    `;
  }

  update(state, soundMuted) {
    const econ = computeEconomy(state);
    const r = state.resources;

    // Top HUD
    this.el.resTimber.textContent = fmt(r.timber);
    this.el.rateTimber.textContent = fmtRate(econ.rates.timber);
    this.el.resAether.textContent = fmt(r.aether);
    this.el.rateAether.textContent = fmtRate(econ.rates.aether);
    this.el.resBio.textContent = fmt(r.bio);
    this.el.rateBio.textContent = fmtRate(econ.rates.bio);
    this.el.resBond.textContent = fmt(r.bond);
    this.el.rateBond.textContent = fmtRate(econ.rates.bond);

    const pPct = Math.round(econ.powerRatio * 100);
    this.el.powerText.textContent = `電力 ${econ.powerSupply}/${econ.powerDemand} (${pPct}%)`;
    this.el.powerFill.style.width = `${Math.min(100, pPct)}%`;
    this.el.powerFill.classList.toggle('low', pPct < 80);

    this.el.altitudeText.textContent = `${Math.floor(state.altitude)} m`;
    this.el.altitudeRate.textContent = `+${econ.altitudeRate.toFixed(1)} m/s`;

    const weatherLabels = {
      clear: '晴天・安定',
      sunburst: '陽光追い風 (+35%)',
      storm: 'エーテル嵐 (警戒)',
    };
    this.el.weatherBadge.textContent = weatherLabels[state.weather.type] || '晴天';
    this.el.weatherBadge.dataset.weather = state.weather.type;

    const synPct = Math.round(state.synergy);
    this.el.synergyFill.style.width = `${synPct}%`;
    this.el.synergyText.textContent = `協力Pt ${synPct}/100`;

    if (state.syncCombo > 0) {
      this.el.comboBadge.textContent = `SYNC x${state.syncCombo}`;
      this.el.comboBadge.classList.remove('hidden');
    } else {
      this.el.comboBadge.classList.add('hidden');
    }

    const yieldAmt = getClickYield(state);
    this.el.clickHintBtn.textContent = `ハース採掘 (+${yieldAmt.timber}材 / +${yieldAmt.aether}E)`;

    this.el.btnTwoPlayer.classList.toggle('active', state.twoPlayerMode);
    this.el.btnTwoPlayer.textContent = state.twoPlayerMode ? '2P協力: ON' : '2P協力: OFF';
    this.el.p2HintBar.classList.toggle('hidden', !state.twoPlayerMode);
    this.el.btnMute.textContent = soundMuted ? '音声: OFF' : '音声: ON';

    // Update Buildings
    for (const def of BUILDING_DEFS) {
      const bState = state.buildings[def.id];
      const unlocked = isIslandUnlocked(state, def.island);
      const card = document.getElementById(`bcard-${def.id}`);
      const lvEl = document.getElementById(`blv-${def.id}`);
      const btnEl = document.getElementById(`bbtn-${def.id}`);
      const costEl = document.getElementById(`bcost-${def.id}`);
      const powEl = document.getElementById(`bpow-${def.id}`);
      if (!card) continue;

      card.classList.toggle('locked', !unlocked);
      card.classList.toggle('selected', state.selectedBuildingId === def.id);

      const isl = ISLANDS.find((i) => i.id === def.island);
      if (!unlocked) {
        lvEl.textContent = `未解放 (${isl?.unlockDesc || ''})`;
        btnEl.disabled = true;
        btnEl.textContent = '未解放';
        costEl.innerHTML = '';
        powEl.textContent = '';
        continue;
      }

      lvEl.textContent = `Lv.${bState.level}${bState.hp < 90 ? ` (耐久${Math.round(bState.hp)}%)` : ''}`;
      if (bState.level >= def.maxLevel) {
        btnEl.disabled = true;
        btnEl.textContent = 'MAX';
        costEl.innerHTML = '<span class="cost-pill ok">最大強化済み</span>';
      } else {
        const cost = getBuildingCost(state, def.id);
        const afford = canAfford(r, cost);
        btnEl.disabled = !afford;
        btnEl.textContent = bState.level === 0 ? '建設' : '強化';
        costEl.innerHTML = costHtml(cost, r);
      }
      powEl.textContent = def.powerDelta >= 0 ? `発電 +${def.powerDelta}` : `消費 ${def.powerDelta}`;
    }

    // Update Techs
    for (const tech of TECH_DEFS) {
      const done = Boolean(state.techs[tech.id]);
      const card = document.getElementById(`tcard-${tech.id}`);
      const btn = document.getElementById(`tbtn-${tech.id}`);
      const costEl = document.getElementById(`tcost-${tech.id}`);
      if (!card) continue;

      card.classList.toggle('completed', done);
      if (done) {
        btn.disabled = true;
        btn.textContent = '開発済';
        costEl.innerHTML = '<span class="cost-pill ok">適用中</span>';
      } else {
        const afford = canAfford(r, tech.cost);
        btn.disabled = !afford;
        btn.textContent = '開発';
        costEl.innerHTML = costHtml(tech.cost, r);
      }
    }

    // Update Co-op Skills
    for (const sk of COOP_SKILLS) {
      const btn = document.getElementById(`skbtn-${sk.id}`);
      if (!btn) continue;
      const activeLeft =
        sk.id === 'overdrive'
          ? state.activeBuffs.overdrive
          : sk.id === 'aegis'
          ? state.activeBuffs.aegis
          : 0;
      if (activeLeft > 0) {
        btn.disabled = true;
        btn.textContent = `発動中 (${Math.ceil(activeLeft)}s)`;
      } else {
        btn.disabled = state.synergy < sk.synergyCost;
        btn.textContent = '発動';
      }
    }

    // Update Crew
    for (const def of CREW_DEFS) {
      const c = state.crew[def.id];
      const card = document.getElementById(`ccard-${def.id}`);
      const lvEl = document.getElementById(`clv-${def.id}`);
      const statusEl = document.getElementById(`cstatus-${def.id}`);
      const stamEl = document.getElementById(`cstam-${def.id}`);
      const cheerBtn = document.getElementById(`ccheer-${def.id}`);
      if (!card || !c) continue;

      card.classList.toggle('locked', !c.unlocked);
      if (!c.unlocked) {
        const unlockName = def.unlockBuilding === 'biodome' ? '光合成ドーム建設で合流' : '飛行船ドック建設（または高度110m）で合流';
        statusEl.textContent = unlockName;
        cheerBtn.disabled = true;
        continue;
      }

      lvEl.textContent = `絆Lv.${c.bondLevel}`;
      const targetDef = BUILDING_DEFS.find((b) => b.id === c.targetBuilding);
      const actLabel =
        c.state === 'resting' ? '休憩回復中' : c.state === 'moving' ? '移動中' : '協力稼働中';
      statusEl.textContent = `${targetDef?.short || ''}で${actLabel}`;
      stamEl.style.width = `${Math.round(c.stamina)}%`;
      cheerBtn.disabled = r.bio < 12;

      for (const t of def.tactics) {
        const tBtn = document.getElementById(`ctac-${def.id}-${t.id}`);
        if (tBtn) tBtn.classList.toggle('active', c.tactic === t.id);
      }
    }

    // Update Expeditions & Legacy
    const expBanner = document.getElementById('expedition-status');
    const dockBuilt = (state.buildings.dock?.level || 0) > 0;
    if (expBanner) {
      if (!dockBuilt) {
        expBanner.textContent = '雲海桟橋島の「飛行船ドック」を建設すると遠征へ出発できます。';
      } else if (state.expedition) {
        const eDef = EXPEDITIONS.find((e) => e.id === state.expedition.id);
        expBanner.textContent = `遠征中: ${eDef?.name || ''} — 帰還まで ${Math.ceil(state.expedition.remaining)}秒`;
      } else {
        expBanner.textContent = '飛行船は待機中です。行き先を選んで出航しましょう！';
      }
    }

    for (const ex of EXPEDITIONS) {
      const btn = document.getElementById(`ebtn-${ex.id}`);
      const costEl = document.getElementById(`ecost-${ex.id}`);
      if (!btn) continue;
      btn.disabled = !dockBuilt || Boolean(state.expedition) || !canAfford(r, ex.cost);
      btn.textContent = state.expedition?.id === ex.id ? '航行中' : '出航';
      costEl.innerHTML = costHtml(ex.cost, r);
    }

    const legacyStars = document.getElementById('legacy-stars');
    const legacyCount = document.getElementById('legacy-count');
    const ascendBtn = document.getElementById('btn-ascend');
    const ascendDesc = document.getElementById('ascend-desc');
    const reward = getAscendReward(state);

    if (legacyStars) legacyStars.textContent = String(state.legacy.stars);
    if (legacyCount) legacyCount.textContent = String(state.legacy.ascensions);
    if (ascendBtn) {
      ascendBtn.disabled = reward <= 0;
      ascendBtn.textContent = reward > 0 ? `出航する (+${reward} ★)` : `高度 ${ASCEND_MIN_ALTITUDE}m で解放`;
    }
    if (ascendDesc) {
      ascendDesc.textContent =
        reward > 0
          ? `今すぐ新空域へ出航すると、永続通貨「開拓の星 +${reward} ★」を獲得できます！`
          : `高度 ${ASCEND_MIN_ALTITUDE}m 到達で新空域へ出航可能（現在 ${Math.floor(state.altitude)}m）。`;
    }

    for (const pk of LEGACY_PERKS) {
      const rank = state.legacy.perks[pk.id] || 0;
      const lvEl = document.getElementById(`plv-${pk.id}`);
      const btn = document.getElementById(`pbtn-${pk.id}`);
      if (!lvEl || !btn) continue;
      lvEl.textContent = `${rank}/${pk.maxRank}`;
      if (rank >= pk.maxRank) {
        btn.disabled = true;
        btn.textContent = 'MAX';
      } else {
        const cost = getLegacyPerkCost(pk, rank);
        btn.disabled = state.legacy.stars < cost;
        btn.textContent = `★${cost} で習得`;
      }
    }

    // Logs
    const logSig = state.logs[0]?.text + state.logs.length;
    if (logSig !== this._lastLogSig) {
      this._lastLogSig = logSig;
      this.el.logList.innerHTML = state.logs
        .slice(0, 6)
        .map(
          (l) =>
            `<li class="log-item ${l.kind}"><span class="log-time">[${l.time}]</span> ${l.text}</li>`
        )
        .join('');
    }
  }
}
