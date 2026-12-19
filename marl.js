/* ════════════════════════════════════════════════════════════════
   marl.js — MARL Quoridor JSON Replay Player
   ─────────────────────────────────────────────────────────────
   Architektúra: Unity exportuje epizódy ako JSON súbory.
   Tento súbor ich načíta a prehrá BEZ akéhokoľvek backendu.
   Žiadny Flask, žiadny Python, žiadna duplikácia hrovej logiky.

   JSON formát (episode_XXXXX.json):
   {
     "episode_index": 0,
     "total_steps": 42,
     "winner": 0,         // 0, 1, alebo null
     "steps": [
       {
         "step": 0,
         "turn": 0,
         "agent0": {"row": 0, "col": 3},
         "agent1": {"row": 7, "col": 3},
         "walls_left": [10, 10],
         "walls_h": [[col, row, owner], ...],
         "walls_v": [[col, row, owner], ...],
         "action": 1,            // 0-136
         "action_probs": [...],  // 137 hodnôt (voliteľné)
         "observation": [...],   // prvých 6 hodnôt (voliteľné)
         "reward": [0.0, 0.0]
       }, ...
     ]
   }
════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ── Konštanty ── */
  const BOARD_SIZE = 8;
  const WALL_SLOTS = 7;
  const CELL_COLORS = {
    agent0: '#2a78d6',
    agent1: '#e34948',
    goal0:  'rgba(42,120,214,0.18)',
    goal1:  'rgba(227,73,72,0.18)',
  };

  // Zobrazované názvy akcií
  // 0-3: pohyb, 4-7: skok, 8: pass, 9-72: H-stena (64), 73-136: V-stena (64)
  const ACTION_NAMES = [
    '↑ Hore', '↓ Dole', '← Vľavo', '→ Vpravo',
    '⤴ Skok↑', '⤵ Skok↓', '⬱ Skok←', '⬱ Skok→',
    '⏸ Pass',
    '🧱 H-stena', '🧱 V-stena',
  ];

  /* ── Replay stav ── */
  let episode   = null;   // načítané JSON dáta
  let stepIndex = 0;      // aktuálny krok v epizóde
  let running   = false;
  let timer     = null;
  let speed     = 600;    // ms medzi krokmi

  /* ── Aktuálny zobrazený stav (pre canvas) ── */
  let state = createEmptyState();

  function createEmptyState() {
    return {
      agent0:     { row: 0, col: 3 },
      agent1:     { row: 7, col: 3 },
      walls_h:    [],
      walls_v:    [],
      walls_left: [10, 10],
      turn:       0,
      step:       0,
      done:       false,
      winner:     null,
    };
  }

  /* ──────────────────────────────────────────────────────────────
     CANVAS RENDERER
  ────────────────────────────────────────────────────────────── */
  const canvas = document.getElementById('marlBoard');
  const ctx    = canvas ? canvas.getContext('2d') : null;

  function resizeCanvas() {
    if (!canvas) return;
    const w    = canvas.parentElement.clientWidth - 20;
    const size = Math.min(w, 440);
    canvas.width  = size;
    canvas.height = size;
    drawBoard();
  }

  function drawBoard() {
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const PAD   = 6;
    const cellW = (W - 2 * PAD) / BOARD_SIZE;
    const cellH = (H - 2 * PAD) / BOARD_SIZE;
    const wallT = Math.max(4, cellW * 0.13);

    ctx.clearRect(0, 0, W, H);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark' ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches &&
       document.documentElement.getAttribute('data-theme') !== 'light');

    const bgCell  = isDark ? '#1e2330' : '#f4f6fb';
    const bgGrid  = isDark ? '#2a2f3e' : '#dde3f0';
    const lineCol = isDark ? '#3a3f52' : '#c8d0e0';

    // Pozadie
    ctx.fillStyle = bgGrid;
    ctx.fillRect(0, 0, W, H);

    // Políčka
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const x = PAD + c * cellW;
        const y = PAD + r * cellH;
        ctx.fillStyle = bgCell;
        ctx.fillRect(x + 1, y + 1, cellW - 2, cellH - 2);
      }
    }

    // Cieľové riadky
    // Agent0 štartuje riadok 0, cieľ je riadok 7
    // Agent1 štartuje riadok 7, cieľ je riadok 0
    for (let c = 0; c < BOARD_SIZE; c++) {
      ctx.fillStyle = CELL_COLORS.goal0;
      ctx.fillRect(PAD + c * cellW + 1, PAD + 7 * cellH + 1, cellW - 2, cellH - 2);
      ctx.fillStyle = CELL_COLORS.goal1;
      ctx.fillRect(PAD + c * cellW + 1, PAD + 0 * cellH + 1, cellW - 2, cellH - 2);
    }

    // Mriežkové čiary
    ctx.strokeStyle = lineCol;
    ctx.lineWidth   = 1;
    for (let i = 0; i <= BOARD_SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(PAD + i * cellW, PAD);
      ctx.lineTo(PAD + i * cellW, PAD + BOARD_SIZE * cellH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(PAD, PAD + i * cellH);
      ctx.lineTo(PAD + BOARD_SIZE * cellW, PAD + i * cellH);
      ctx.stroke();
    }

    // ── Horizontálne steny ─────────────────────────────────────
    // Formát: [col, row, owner]  (col = wx, row = wy)
    // Stena zaberá 2 políčka: od (col, row) doprava
    (state.walls_h || []).forEach(w => {
      const c     = Array.isArray(w) ? w[0] : w.col;
      const r     = Array.isArray(w) ? w[1] : w.row;
      const owner = Array.isArray(w) ? w[2] : w.owner;
      if (r == null || r < 0 || r >= WALL_SLOTS || c < 0 || c >= WALL_SLOTS) return;
      const x = PAD + c * cellW;
      const y = PAD + (r + 1) * cellH - wallT / 2;
      ctx.fillStyle = owner === 0 ? 'rgba(42,120,214,0.85)'
                    : owner === 1 ? 'rgba(227,73,72,0.85)'
                    : '#888';
      ctx.beginPath();
      ctx.roundRect(x + 1, y, cellW * 2 - 2, wallT, 2);
      ctx.fill();
    });

    // ── Vertikálne steny ───────────────────────────────────────
    // Stena zaberá 2 políčka: od (col, row) nadol
    (state.walls_v || []).forEach(w => {
      const c     = Array.isArray(w) ? w[0] : w.col;
      const r     = Array.isArray(w) ? w[1] : w.row;
      const owner = Array.isArray(w) ? w[2] : w.owner;
      if (r == null || r < 0 || r >= WALL_SLOTS || c < 0 || c >= WALL_SLOTS) return;
      const x = PAD + (c + 1) * cellW - wallT / 2;
      const y = PAD + r * cellH;
      ctx.fillStyle = owner === 0 ? 'rgba(42,120,214,0.85)'
                    : owner === 1 ? 'rgba(227,73,72,0.85)'
                    : '#888';
      ctx.beginPath();
      ctx.roundRect(x, y + 1, wallT, cellH * 2 - 2, 2);
      ctx.fill();
    });

    // Agenti
    drawAgent(state.agent0.row, state.agent0.col, CELL_COLORS.agent0, '0', PAD, cellW, cellH);
    drawAgent(state.agent1.row, state.agent1.col, CELL_COLORS.agent1, '1', PAD, cellW, cellH);
  }

  function drawAgent(row, col, color, label, PAD, cellW, cellH) {
    const cx = PAD + col * cellW + cellW / 2;
    const cy = PAD + row * cellH + cellH / 2;
    const r  = Math.min(cellW, cellH) * 0.36;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(r * 0.9)}px var(--mono, monospace)`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);
  }

  /* ──────────────────────────────────────────────────────────────
     NETWORK PANEL RENDERER
  ────────────────────────────────────────────────────────────── */

  function buildInputRows(containerEl, obs, agentIdx) {
    if (!containerEl) return;
    if (!obs || obs.length === 0) {
      containerEl.innerHTML = '<span class="net-input-placeholder">– nie sú dáta –</span>';
      return;
    }
    const labels = ['Môj riadok', 'Môj stĺpec', 'Súperov riadok', 'Súperov stĺpec',
                    'Moje múry', 'Súperove múry'];
    containerEl.innerHTML = '';
    const show = Math.min(obs.length, 6);
    for (let i = 0; i < show; i++) {
      const v    = obs[i] ?? 0;
      const norm = Math.min(1, Math.abs(v) / 10);  // normalizuj voľne
      const lbl  = labels[i] || `obs[${i}]`;
      const row  = document.createElement('div');
      row.className = 'net-input-row';
      row.innerHTML = `
        <span class="net-input-name" title="${lbl}">${lbl}</span>
        <div class="net-input-bar-wrap">
          <div class="net-input-bar" style="width:${(norm*100).toFixed(1)}%;
            background:${agentIdx===0?'#2a78d6':'#e34948'}"></div>
        </div>
        <span class="net-input-val">${typeof v === 'number' ? v.toFixed(2) : v}</span>`;
      containerEl.appendChild(row);
    }
  }

  function buildOutputRows(containerEl, probs, actionIdx, agentIdx) {
    if (!containerEl) return;
    containerEl.innerHTML = '';

    // Zobraziť 9 základných akcií + zhrnutie stien
    const displayActions = ACTION_NAMES.slice(0, 9); // pohyb + skok + pass
    const isWallAction = actionIdx != null && actionIdx >= 9;

    // Ak máme probs pre 137 akcií, zhrň steny do jednej hodnoty
    let displayProbs;
    if (probs && probs.length >= 9) {
      displayProbs = probs.slice(0, 9);
      // H-steny (9-72): max hodnota
      const hProbs = probs.slice(9, 73);
      const vProbs = probs.slice(73, 137);
      const bestH  = hProbs.length ? Math.max(...hProbs) : 0;
      const bestV  = vProbs.length ? Math.max(...vProbs) : 0;
      displayProbs.push(bestH);  // index 9 = najlepšia H-stena
      displayProbs.push(bestV);  // index 10 = najlepšia V-stena
    } else if (probs) {
      displayProbs = [...probs];
      while (displayProbs.length < 11) displayProbs.push(0);
    } else {
      displayProbs = Array(11).fill(1 / 11);
    }

    // Zobraziť 11 riadkov
    const fullNames = [...ACTION_NAMES];
    for (let i = 0; i < fullNames.length; i++) {
      // Zvýrazni vykonanú akciu
      const isChosen = actionIdx != null && (
        (i < 9  && i === actionIdx) ||
        (i === 9  && actionIdx >= 9  && actionIdx <= 72) ||
        (i === 10 && actionIdx >= 73 && actionIdx <= 136)
      );
      const row = document.createElement('div');
      row.className = 'marl-out-row' + (isChosen ? ' marl-best' : '');
      const pct = ((displayProbs[i] ?? 0) * 100).toFixed(0);
      row.innerHTML = `
        <span class="marl-out-label">${fullNames[i]}</span>
        <div class="marl-out-bar-wrap">
          <div class="marl-out-bar" style="width:${((displayProbs[i]??0)*100).toFixed(1)}%"></div>
        </div>
        <span class="marl-out-prob">${pct}%</span>`;
      containerEl.appendChild(row);
    }
  }

  function updateNetPanel(agentIdx, stepRec) {
    const sfx = agentIdx === 0 ? 'A0' : 'A1';

    // Vstupné pozorovania (len ak je tento agent na ťahu)
    const obs = (stepRec.turn === agentIdx) ? stepRec.observation : null;
    buildInputRows(document.getElementById(`marlInputs${sfx}`), obs, agentIdx);

    // Skrytá vrstva — nie je v JSON (model je v Unity), ukáž placeholder
    const layerEl = document.getElementById(`marlLayer${sfx}`);
    if (layerEl) {
      layerEl.innerHTML = '<span class="net-input-placeholder">– aktivácie nie sú exportované –</span>';
    }

    // Výstupné pravdepodobnosti
    const probs  = (stepRec.turn === agentIdx) ? stepRec.action_probs : null;
    const action = (stepRec.turn === agentIdx) ? stepRec.action       : null;
    buildOutputRows(document.getElementById(`marlOutputs${sfx}`), probs, action, agentIdx);

    // Zobrazenie rozhodnutia
    const dec = document.getElementById(`marlDecision${sfx}`);
    if (dec) {
      if (stepRec.turn !== agentIdx) {
        dec.textContent = '– čaká –';
      } else if (action != null) {
        dec.textContent = actionToName(action);
      } else {
        dec.textContent = '–';
      }
    }
  }

  function actionToName(actionIdx) {
    if (actionIdx <= 3)  return ACTION_NAMES[actionIdx];
    if (actionIdx <= 7)  return ACTION_NAMES[actionIdx];
    if (actionIdx === 8) return ACTION_NAMES[8];
    if (actionIdx <= 72) {
      const slot = actionIdx - 9;
      const col  = slot % 8;
      const row  = Math.floor(slot / 8);
      return `🧱 H-stena [${col},${row}]`;
    }
    const slot = actionIdx - 73;
    const col  = slot % 8;
    const row  = Math.floor(slot / 8);
    return `🧱 V-stena [${col},${row}]`;
  }

  function updateTurnUI(turn) {
    const dot   = document.getElementById('marlTurnDot');
    const label = document.getElementById('marlTurnLabel');
    if (dot)   dot.style.background = turn === 0 ? '#2a78d6' : '#e34948';
    if (label) label.textContent = turn === 0 ? 'Agent 0 na ťahu' : 'Agent 1 na ťahu';

    const cardA0 = document.getElementById('marlNetA0');
    const cardA1 = document.getElementById('marlNetA1');
    const tag0   = document.getElementById('marlActiveTag0');
    const tag1   = document.getElementById('marlActiveTag1');

    if (cardA0) {
      cardA0.classList.toggle('agent0-active', turn === 0);
      cardA0.classList.toggle('marl-inactive', turn !== 0);
    }
    if (cardA1) {
      cardA1.classList.toggle('agent1-active', turn === 1);
      cardA1.classList.toggle('marl-inactive', turn !== 1);
    }
    if (tag0) tag0.style.display = turn === 0 ? '' : 'none';
    if (tag1) tag1.style.display = turn === 1 ? '' : 'none';
  }

  function updateStats() {
    const el = id => document.getElementById(id);
    const totalSteps = episode ? episode.steps.length - 1 : 0;
    if (el('marlStep'))    el('marlStep').textContent    = `${state.step} / ${totalSteps}`;
    if (el('marlWallsA0')) el('marlWallsA0').textContent = state.walls_left[0];
    if (el('marlWallsA1')) el('marlWallsA1').textContent = state.walls_left[1];
    if (el('marlWinner'))  el('marlWinner').textContent  = state.winner != null
      ? `Agent ${state.winner}` : '–';

    // Badge: JSON replay (nie live model)
    const modelBadge = document.getElementById('marlModelBadge');
    if (modelBadge) {
      if (episode) {
        modelBadge.textContent = `📼 Epizóda #${episode.episode_index}`;
        modelBadge.style.color = '#2ab56b';
      } else {
        modelBadge.textContent = '📂 Načítaj epizódu';
        modelBadge.style.color = '#999';
      }
    }
  }

  /* ──────────────────────────────────────────────────────────────
     REPLAY LOGIKA
  ────────────────────────────────────────────────────────────── */

  function applyStepRecord(stepRec) {
    if (!stepRec) return;

    state.agent0     = stepRec.agent0     ?? state.agent0;
    state.agent1     = stepRec.agent1     ?? state.agent1;
    state.walls_h    = stepRec.walls_h    ?? state.walls_h;
    state.walls_v    = stepRec.walls_v    ?? state.walls_v;
    state.walls_left = stepRec.walls_left ?? state.walls_left;
    state.turn       = stepRec.turn       ?? state.turn;
    state.step       = stepRec.step       ?? state.step;

    // Skontroluj, či je toto posledný krok
    const isLast = episode && stepIndex >= episode.steps.length - 1;
    state.done   = isLast;
    state.winner = isLast ? (episode.winner ?? null) : null;

    drawBoard();
    updateTurnUI(state.turn);
    updateStats();
    updateNetPanel(0, stepRec);
    updateNetPanel(1, stepRec);

    const info = document.getElementById('marlBoardInfo');
    if (info) {
      if (state.done) {
        info.textContent = state.winner != null
          ? `🏆 Vyhral Agent ${state.winner}! (${state.step} krokov)`
          : `Koniec po ${state.step} krokoch`;
      } else {
        info.textContent = `Krok ${state.step} — Agent ${state.turn} hrá`;
      }
    }
  }

  function doStep() {
    if (!episode) return;
    if (stepIndex >= episode.steps.length - 1) {
      stopSim();
      // Ukáž posledný krok
      applyStepRecord(episode.steps[episode.steps.length - 1]);
      return;
    }
    stepIndex++;
    applyStepRecord(episode.steps[stepIndex]);
  }

  function doPrevStep() {
    if (!episode || stepIndex <= 0) return;
    stepIndex--;
    applyStepRecord(episode.steps[stepIndex]);
  }

  function doReset() {
    stopSim();
    stepIndex = 0;
    state = createEmptyState();

    if (episode && episode.steps && episode.steps.length > 0) {
      applyStepRecord(episode.steps[0]);
    } else {
      drawBoard();
      updateTurnUI(0);
      updateStats();
    }

    const btn = document.getElementById('marlPlayBtn');
    if (btn) btn.textContent = '▶ Spustiť';
  }

  function startSim() {
    if (!episode) {
      showNoEpisodeMessage();
      return;
    }
    if (running) return;
    if (state.done) { doReset(); return; }
    running = true;
    const btn = document.getElementById('marlPlayBtn');
    if (btn) btn.textContent = '⏸ Pauza';
    timer = setInterval(doStep, speed);
  }

  function stopSim() {
    running = false;
    clearInterval(timer);
    timer = null;
    const btn = document.getElementById('marlPlayBtn');
    if (btn) btn.textContent = '▶ Spustiť';
  }

  /* ──────────────────────────────────────────────────────────────
     NAČÍTANIE JSON EPIZÓDY
  ────────────────────────────────────────────────────────────── */

  /**
   * Načíta epizódu zo zadanej URL (relatívna cesta funguje cez http-server).
   * Napr.: loadEpisodeFromUrl('episodes/episode_00001.json')
   */
  async function loadEpisodeFromUrl(url) {
    try {
      showLoadingState(true);
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${url}`);
      const data = await resp.json();
      loadEpisodeData(data);
    } catch (e) {
      console.error('[MARL] Chyba načítania epizódy:', e);
      showError(`Epizódu sa nepodarilo načítať: ${e.message}`);
    } finally {
      showLoadingState(false);
    }
  }

  /**
   * Načíta epizódu z File objektu (drag & drop alebo file input).
   */
  function loadEpisodeFromFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        loadEpisodeData(data);
      } catch (err) {
        showError('Neplatný JSON súbor: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  function loadEpisodeData(data) {
    if (!data.steps || !Array.isArray(data.steps) || data.steps.length === 0) {
      showError('Epizóda neobsahuje kroky (steps).');
      return;
    }
    episode   = data;
    stepIndex = 0;
    doReset();

    const info = document.getElementById('marlBoardInfo');
    if (info) info.textContent = `Epizóda #${data.episode_index} načítaná (${data.steps.length} krokov)`;
    console.log(`[MARL] Načítaná epizóda #${data.episode_index}, ${data.steps.length} krokov`);
  }

  /* ──────────────────────────────────────────────────────────────
     NAČÍTANIE EPIZÓD — bundle alebo fetch
  ────────────────────────────────────────────────────────────── */

  function loadEpisodeIndex() {
    // Primárne: episodes_bundle.js (window.QUORIDOR_EPISODES) — bez fetch, bez servera
    if (window.QUORIDOR_EPISODES && window.QUORIDOR_EPISODES.length > 0) {
      populateEpisodeSelectorFromBundle(window.QUORIDOR_EPISODES);
      return;
    }
    // Záloha: fetch z ../quoridor_episodes/index.json (HTTP server)
    fetch('../quoridor_episodes/index.json')
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(idx => populateEpisodeSelectorFromUrls(idx.episodes || []))
      .catch(() => {
        const sel = document.getElementById('marlEpisodeSelect');
        if (sel) sel.innerHTML = '<option value="">— žiadne epizódy —</option>';
      });
  }

  function populateEpisodeSelectorFromBundle(episodes) {
    const sel = document.getElementById('marlEpisodeSelect');
    if (!sel) return;
    sel.innerHTML = '';
    episodes.forEach((ep, i) => {
      const opt = document.createElement('option');
      opt.value = '__bundle__' + i;
      opt.textContent = `Epizóda #${String(i).padStart(5, '0')}`;
      sel.appendChild(opt);
    });
    // Auto-načítaj prvú
    sel.value = '__bundle__0';
    loadEpisodeData(episodes[0]);
  }

  function populateEpisodeSelectorFromUrls(episodeFiles) {
    const sel = document.getElementById('marlEpisodeSelect');
    if (!sel) return;
    sel.innerHTML = '';
    const baseDir = '../quoridor_episodes/';
    episodeFiles.forEach(filename => {
      const opt = document.createElement('option');
      opt.value = baseDir + filename;
      opt.textContent = filename.replace('.json', '').replace('episode_', 'Epizóda #');
      sel.appendChild(opt);
    });
    if (episodeFiles.length > 0) {
      const firstUrl = baseDir + episodeFiles[0];
      sel.value = firstUrl;
      loadEpisodeFromUrl(firstUrl);
    } else {
      sel.innerHTML = '<option value="">— žiadne epizódy —</option>';
    }
  }

  /* ──────────────────────────────────────────────────────────────
     UI POMOCNÍCI
  ────────────────────────────────────────────────────────────── */

  function showLoadingState(loading) {
    const info = document.getElementById('marlBoardInfo');
    if (info && loading) info.textContent = '⏳ Načítavam epizódu...';
  }

  function showError(msg) {
    const info = document.getElementById('marlBoardInfo');
    if (info) info.textContent = '⚠️ ' + msg;
    console.error('[MARL]', msg);
  }

  function showNoEpisodeMessage() {
    const info = document.getElementById('marlBoardInfo');
    if (info) info.textContent = '📂 Najprv načítaj JSON epizódu (pretiahnuť súbor alebo vybrať zo zoznamu)';
  }

  /* ──────────────────────────────────────────────────────────────
     INICIALIZÁCIA
  ────────────────────────────────────────────────────────────── */

  function init() {
    if (!canvas) return;

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Zobraz prázdnu dosku
    drawBoard();
    updateStats();

    // Načítaj epizódy (z bundle alebo fetch)
    loadEpisodeIndex();

    /* ── Tlačidlá ── */
    const playBtn  = document.getElementById('marlPlayBtn');
    const stepBtn  = document.getElementById('marlStepBtn');
    const prevBtn  = document.getElementById('marlPrevBtn');
    const resetBtn = document.getElementById('marlResetBtn');
    const slider   = document.getElementById('marlSpeedSlider');
    const speedLbl = document.getElementById('marlSpeedLabel');

    if (playBtn)  playBtn.addEventListener('click',  () => running ? stopSim() : startSim());
    if (stepBtn)  stepBtn.addEventListener('click',  () => { stopSim(); doStep(); });
    if (prevBtn)  prevBtn.addEventListener('click',  () => { stopSim(); doPrevStep(); });
    if (resetBtn) resetBtn.addEventListener('click', () => doReset());

    if (slider) slider.addEventListener('input', () => {
      speed = parseInt(slider.value, 10);
      if (speedLbl) speedLbl.textContent = `${speed} ms`;
      if (running) { stopSim(); startSim(); }
    });

    /* ── Výber epizódy zo selectboxu ── */
    const episodeSel = document.getElementById('marlEpisodeSelect');
    if (episodeSel) {
      episodeSel.addEventListener('change', () => {
        const val = episodeSel.value;
        if (!val) return;
        if (val.startsWith('__bundle__')) {
          const idx = parseInt(val.replace('__bundle__', ''), 10);
          loadEpisodeData(window.QUORIDOR_EPISODES[idx]);
        } else {
          loadEpisodeFromUrl(val);
        }
      });
    }

    /* ── Sub-taby ── */
    document.querySelectorAll('#page-marl .sub-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#page-marl .sub-tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('#page-marl .sub-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const target = document.getElementById('sub-' + btn.dataset.sub);
        if (target) target.classList.add('active');
      });
    });

    /* ── Resize keď sa switchuje na MARL tab ── */
    document.querySelectorAll('.page-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        if (tab.dataset.page === 'marl') requestAnimationFrame(resizeCanvas);
      });
    });
  }

  /* ── Spustenie ── */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
