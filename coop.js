/* ═══════════════════════════════════════════════════════════════
   coop.js  —  CoopAgentDuo vizualizácia učenia (MA-POCA)
   Dáta: window.COOP_EPISODES  (coop_episodes_bundle.js)

   Bundle štruktúra:
     episode.model_step, .total_steps, .winner (1=výhra, -1=timeout)
     step.blue.x / step.blue.y  (vnorené objekty!)
     step.red.x  / step.red.y
     step.action_blue, step.action_red
     step.probs_blue[], step.probs_red[]
     step.blue_star, step.red_star (bool)
     step.blue_door, step.red_door (bool)
     step.blue_on_sync, step.red_on_sync, step.sync_latched
═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── HERNÉ KONŠTANTY ── */
  const BOARD = 8;
  const BLUE_COL = '#2a78d6';
  const RED_COL  = '#e34948';
  const GREY_WALL = '#6b7280';
  const PAD = 10;

  const BLUE_GOAL   = { x: 1, y: 0 };
  const RED_GOAL    = { x: 6, y: 0 };
  const BLUE_STAR   = { x: 2, y: 5 };
  const RED_STAR    = { x: 5, y: 5 };
  const BLUE_SYNC   = { x: 2, y: 2 };
  const RED_SYNC    = { x: 1, y: 2 };
  const BAR1_Y      = 3;
  const RED_DOOR_X  = 2;
  const BLUE_DOOR_X = 5;
  const DIV_X       = 3;
  const BAR2_Y      = 1;

  const ACT_LABEL = ['↑', '↓', '←', '→'];

  /* ── STAV ── */
  let episodes  = [];
  let curEp     = null;
  let curStep   = 0;
  let playing   = false;
  let timer     = null;
  let lChart    = null;
  let inited    = false;

  /* ── CANVAS ── */
  let canvas, ctx;
  let cellW = 50, cellH = 50;

  function initCanvas() {
    canvas = document.getElementById('coopBoard');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    resizeCanvas();
    new ResizeObserver(resizeCanvas).observe(canvas.parentElement);
  }

  function resizeCanvas() {
    if (!canvas) return;
    const wrap = canvas.parentElement;
    const sz   = Math.min(wrap.clientWidth - 4, 480);
    if (sz < 10) return;
    canvas.width  = sz;
    canvas.height = sz;
    cellW = (sz - 2 * PAD) / BOARD;
    cellH = (sz - 2 * PAD) / BOARD;
    if (curEp && curEp.steps.length) redraw();
  }

  /* y=0 → dole (cieľ), y=7 → hore (štart) */
  function cx(gx) { return PAD + gx * cellW; }
  function cy(gy) { return PAD + (BOARD - 1 - gy) * cellH; }

  /* ── KRESLENIE ── */
  function redraw() {
    if (!curEp || !ctx) return;
    const step = curEp.steps[Math.min(curStep, curEp.steps.length - 1)];
    drawAll(step);
    updateInfo(step);
  }

  function drawAll(s) {
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const st     = getComputedStyle(document.documentElement);
    const bgCell = st.getPropertyValue('--surface').trim() || '#161625';
    const colGrid= st.getPropertyValue('--border').trim()  || '#2e2e45';

    /* ── Mriežka ── */
    for (let r = 0; r < BOARD; r++) {
      for (let c = 0; c < BOARD; c++) {
        ctx.fillStyle   = bgCell;
        ctx.fillRect(cx(c), cy(r), cellW, cellH);
        ctx.strokeStyle = colGrid;
        ctx.lineWidth   = 0.5;
        ctx.strokeRect(cx(c), cy(r), cellW, cellH);
      }
    }

    /* ── Špeciálne bunky ── */
    colOver(BLUE_GOAL.x,  BLUE_GOAL.y,  BLUE_COL, 0.28);
    colOver(RED_GOAL.x,   RED_GOAL.y,   RED_COL,  0.28);
    colOver(BLUE_SYNC.x,  BLUE_SYNC.y,  BLUE_COL, 0.22);
    colOver(RED_SYNC.x,   RED_SYNC.y,   RED_COL,  0.22);

    /* Ikony cieľov */
    icon(BLUE_GOAL.x, BLUE_GOAL.y, '⌂', BLUE_COL, 0.55);
    icon(RED_GOAL.x,  RED_GOAL.y,  '⌂', RED_COL,  0.55);

    /* ── Hviezdy — farebné podľa agenta ── */
    drawStar(BLUE_STAR.x, BLUE_STAR.y, s.blue_star, BLUE_COL);
    drawStar(RED_STAR.x,  RED_STAR.y,  s.red_star,  RED_COL);

    /* ── Steny a bariéry (všetky sivé, dvere farebné) ── */
    drawBar1(s);
    drawBar2(s);
    drawDivWall();

    /* ── Agenti ── */
    const bx = s.blue?.x, by = s.blue?.y;
    const rx = s.red?.x,  ry = s.red?.y;
    if (bx !== undefined && by !== undefined) drawAgent(bx, by, BLUE_COL, 'B');
    if (rx !== undefined && ry !== undefined) drawAgent(rx, ry, RED_COL,  'R');
  }

  function colOver(gx, gy, color, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle   = color;
    ctx.fillRect(cx(gx), cy(gy), cellW, cellH);
    ctx.restore();
  }

  function icon(gx, gy, ch, color, alpha) {
    ctx.save();
    ctx.globalAlpha    = alpha;
    ctx.fillStyle      = color;
    ctx.font           = `${Math.floor(cellW * 0.44)}px sans-serif`;
    ctx.textAlign      = 'center';
    ctx.textBaseline   = 'middle';
    ctx.fillText(ch, cx(gx) + cellW / 2, cy(gy) + cellH / 2);
    ctx.restore();
  }

  function drawStar(gx, gy, active, agentColor) {
    /* vždy farba agenta — len priehľadnosť sa mení */
    const alpha = active ? 1.0 : 0.45;
    colOver(gx, gy, agentColor, active ? 0.12 : 0.05);
    icon(gx, gy, '★', agentColor, alpha);
  }

  function drawBar1(s) {
    /* Horizontálna bariéra y=3: sivá; medzery/dvere farebne podľa agenta */
    const lineY = cy(3);   /* vrchný okraj bunky y=3 (= spodný okraj y=4) */
    for (let c = 0; c < BOARD; c++) {
      const isBlueGap = (c === BLUE_DOOR_X && s.blue_door);
      const isRedGap  = (c === RED_DOOR_X  && s.red_door);
      const isBlueDoor = (c === BLUE_DOOR_X);  /* táto pozícia patrí modrému */
      const isRedDoor  = (c === RED_DOOR_X);   /* táto pozícia patrí červenému */

      ctx.save();
      ctx.lineWidth = 3.5;
      ctx.lineCap   = 'butt';

      if (isBlueGap) {
        /* dvere otvorené — prerušovaná modrá */
        ctx.strokeStyle = BLUE_COL;
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([2, 5]);
      } else if (isRedGap) {
        /* dvere otvorené — prerušovaná červená */
        ctx.strokeStyle = RED_COL;
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([2, 5]);
      } else if (isBlueDoor) {
        /* dvere zatvorené — plná modrá (ukazuje, kto môže otvoriť) */
        ctx.strokeStyle = BLUE_COL;
        ctx.globalAlpha = 0.9;
      } else if (isRedDoor) {
        /* dvere zatvorené — plná červená */
        ctx.strokeStyle = RED_COL;
        ctx.globalAlpha = 0.9;
      } else {
        /* normálna stena — sivá */
        ctx.strokeStyle = GREY_WALL;
        ctx.globalAlpha = 0.85;
      }

      ctx.beginPath();
      ctx.moveTo(cx(c),          lineY);
      ctx.lineTo(cx(c) + cellW,  lineY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  function drawBar2(s) {
    /* Horizontálna bariéra y=1: sivá; priechod ak sync_latched */
    const lineY = cy(1);
    for (let c = 0; c < BOARD; c++) {
      ctx.save();
      ctx.lineWidth = 3.5;
      ctx.lineCap   = 'butt';
      if (s.sync_latched) {
        ctx.strokeStyle = GREY_WALL;
        ctx.globalAlpha = 0.35;
        ctx.setLineDash([2, 5]);
      } else {
        ctx.strokeStyle = GREY_WALL;
        ctx.globalAlpha = 0.85;
      }
      ctx.beginPath();
      ctx.moveTo(cx(c),         lineY);
      ctx.lineTo(cx(c) + cellW, lineY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    /* Sync icon */
    ctx.save();
    ctx.font         = `${Math.floor(cellW * 0.3)}px sans-serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(s.sync_latched ? '🔗' : '⛓', cx(3) + cellW / 2, lineY);
    ctx.restore();
  }

  function drawDivWall() {
    /* Zvislá stena: pravý okraj stĺpca x=3, od vrchu gridu (y=7) až po bar1 (y=4) */
    const wx  = cx(DIV_X) + cellW;
    const yT  = cy(BOARD - 1);           /* vrch bunky y=7 = vrch gridu */
    const yB  = cy(BAR1_Y + 1) + cellH;  /* spodok bunky y=4 = bar1 */
    ctx.save();
    ctx.strokeStyle = GREY_WALL;
    ctx.lineWidth   = 4;
    ctx.lineCap     = 'round';
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(wx, yT);
    ctx.lineTo(wx, yB);
    ctx.stroke();
    ctx.restore();
  }

  function drawAgent(gx, gy, color, letter) {
    const acx = cx(gx) + cellW / 2;
    const acy = cy(gy) + cellH / 2;
    const r   = cellW * 0.33;
    ctx.save();
    /* tieň */
    ctx.shadowColor   = color;
    ctx.shadowBlur    = 6;
    ctx.beginPath();
    ctx.arc(acx, acy, r, 0, Math.PI * 2);
    ctx.fillStyle   = color;
    ctx.fill();
    ctx.shadowBlur  = 0;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth   = 1.5;
    ctx.stroke();
    ctx.fillStyle     = '#fff';
    ctx.font          = `bold ${Math.floor(r * 1.1)}px sans-serif`;
    ctx.textAlign     = 'center';
    ctx.textBaseline  = 'middle';
    ctx.fillText(letter, acx, acy);
    ctx.restore();
  }

  /* ── SELECTOR ── */
  function populateSelector() {
    const sel = document.getElementById('coopEpisodeSelect');
    if (!sel) return;
    sel.innerHTML = '';
    episodes.forEach((ep, i) => {
      const ms  = ep.model_step || 0;
      const lbl = ms >= 1_000_000
        ? (ms / 1_000_000).toFixed(2).replace(/\.?0+$/, '') + 'M'
        : Math.round(ms / 1000) + 'k';
      const won = ep.winner === 1;
      const res = won ? '✓' : '✗ vypršal čas';
      const opt = document.createElement('option');
      opt.value       = i;
      opt.textContent = `Krok ${lbl} — ${ep.total_steps} krokov  ${res}`;
      sel.appendChild(opt);
    });
    const defIdx = episodes.length - 1;
    sel.value = defIdx;
    loadEpisode(defIdx);
  }

  function loadEpisode(idx) {
    stop();
    curEp   = episodes[idx];
    curStep = 0;
    redraw();
    updateEpBadge();
  }

  function updateEpBadge() {
    const badge = document.getElementById('coopEpBadge');
    if (!badge || !curEp) return;
    const ms = curEp.model_step || 0;
    const lbl = ms >= 1_000_000
      ? (ms / 1_000_000).toFixed(2).replace(/\.?0+$/, '') + 'M'
      : Math.round(ms / 1000) + 'k';
    badge.textContent = `Tréning: ${lbl}`;
  }

  /* ── LEARNING CURVE (kroky + reward) ── */
  function buildChart() {
    const el = document.getElementById('coopLearningChart');
    if (!el || !window.Chart) return;
    if (lChart) { lChart.destroy(); lChart = null; }

    const labels = episodes.map(ep => {
      const ms = ep.model_step || 0;
      return ms >= 1_000_000
        ? (ms / 1_000_000).toFixed(1) + 'M'
        : Math.round(ms / 1000) + 'k';
    });

    const stepsData  = episodes.map(ep => Math.min(ep.total_steps, 500));
    const ptColSteps = episodes.map(ep => ep.winner === 1 ? '#22c55e' : '#e34948');

    /* Odhadovaný kumulatívny reward:
       step_penalty = -0.001/krok, win_bonus = +1.0
       reward ≈ -0.001 * total_steps + (1 ak výhra else 0) */
    const rewardData = episodes.map(ep => {
      const stepPenalty = -0.001 * ep.total_steps;
      const winBonus    = ep.winner === 1 ? 1.0 : 0.0;
      return Math.round((stepPenalty + winBonus) * 1000) / 1000;
    });

    const st      = getComputedStyle(document.documentElement);
    const inkMut  = st.getPropertyValue('--ink2').trim()  || '#888';
    const gridCol = 'rgba(128,128,128,0.1)';

    lChart = new Chart(el, {
      data: {
        labels,
        datasets: [
          {
            type: 'line',
            label: 'Kroky / epizóda',
            data: stepsData,
            borderColor: '#2a78d6',
            backgroundColor: 'rgba(42,120,214,0.1)',
            pointBackgroundColor: ptColSteps,
            pointBorderColor: '#fff',
            pointBorderWidth: 1.5,
            pointRadius: 5,
            tension: 0.3,
            fill: true,
            yAxisID: 'ySteps',
            order: 2
          },
          {
            type: 'line',
            label: T('Odmena (odhad)'),
            data: rewardData,
            borderColor: '#f59e0b',
            backgroundColor: 'transparent',
            pointBackgroundColor: '#f59e0b',
            pointRadius: 3,
            tension: 0.3,
            fill: false,
            yAxisID: 'yReward',
            borderDash: [4, 3],
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: true,
            labels: { color: inkMut, font: { size: 10 }, boxWidth: 20, padding: 8 }
          },
          tooltip: {
            callbacks: {
              label: c => {
                if (c.datasetIndex === 0) {
                  const ep = episodes[c.dataIndex];
                  return T(` ${ep.total_steps} krokov — ${ep.winner === 1 ? '✓ výhra' : '✗ vypršal čas'}`);
                }
                return T(` odmena ≈ ${c.parsed.y.toFixed(3)}`);
              }
            }
          }
        },
        scales: {
          x: {
            ticks: { color: inkMut, font: { size: 9 }, maxRotation: 45 },
            grid:  { color: gridCol }
          },
          ySteps: {
            type: 'linear',
            position: 'left',
            ticks: { color: '#2a78d6', font: { size: 9 } },
            grid:  { color: gridCol },
            title: { display: true, text: 'kroky', color: '#2a78d6', font: { size: 9 } }
          },
          yReward: {
            type: 'linear',
            position: 'right',
            ticks: { color: '#f59e0b', font: { size: 9 } },
            grid:  { drawOnChartArea: false },
            title: { display: true, text: T('odmena'), color: '#f59e0b', font: { size: 9 } }
          }
        }
      }
    });
  }

  /* ── INFO PANEL ── */
  function updateInfo(s) {
    const stepEl = document.getElementById('coopStepDisp');
    if (stepEl && curEp) stepEl.textContent = `${curStep + 1} / ${curEp.steps.length}`;

    const resEl = document.getElementById('coopResultDisp');
    if (resEl && curEp) {
      if (curStep >= curEp.steps.length - 1) {
        const won = curEp.winner === 1;
        resEl.textContent = won ? '✓ Výhra' : '✗ Timeout';
        resEl.style.color = won ? 'var(--good, #22c55e)' : 'var(--crit, #e34948)';
      } else {
        resEl.textContent = '▶';
        resEl.style.color = 'var(--muted, #888)';
      }
    }

    const infoEl = document.getElementById('coopBoardInfo');
    if (infoEl) {
      infoEl.textContent =
        `Modrý: ${ACT_LABEL[s.action_blue] ?? '?'}  |  Červený: ${ACT_LABEL[s.action_red] ?? '?'}`;
    }

    updateProbs(s);
    updateIndicators(s);
  }

  function updateProbs(s) {
    renderProbs('coopBlueProbs', s.probs_blue || [.25,.25,.25,.25], s.action_blue, BLUE_COL);
    renderProbs('coopRedProbs',  s.probs_red  || [.25,.25,.25,.25], s.action_red,  RED_COL);
  }

  function renderProbs(id, probs, chosen, color) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '';
    probs.forEach((p, i) => {
      const pct = Math.round(p * 100);
      const sel = i === chosen;
      const row = document.createElement('div');
      row.className = 'coop-prob-row';
      row.innerHTML =
        `<span class="coop-prob-lbl">${ACT_LABEL[i]}</span>` +
        `<div class="coop-prob-track"><div class="coop-prob-bar" style="width:${pct}%;background:${sel ? color : '#888'};opacity:${sel ? 1 : 0.35}"></div></div>` +
        `<span class="coop-prob-pct">${pct}%</span>`;
      el.appendChild(row);
    });
  }

  function updateIndicators(s) {
    setInd('indBlueStar',  s.blue_star,    '⭐ Modrá hviezda');
    setInd('indRedStar',   s.red_star,     '⭐ Červená hviezda');
    setInd('indBlueDoor',  s.blue_door,    '🔓 Modré dvere');
    setInd('indRedDoor',   s.red_door,     '🔓 Červené dvere');
    setInd('indBlueSync',  s.blue_on_sync, '📍 Modrá synchr. bunka');
    setInd('indRedSync',   s.red_on_sync,  '📍 Červená synchr. bunka');
    setInd('indSyncLatch', s.sync_latched, '🔗 Synchronizačný zámok');
  }

  function setInd(id, on, label) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = label;
    el.className   = 'coop-ind ' + (on ? 'coop-ind-on' : 'coop-ind-off');
  }

  /* ── PREHRÁVANIE ── */
  function play() {
    if (!curEp || playing) return;
    if (curStep >= curEp.steps.length - 1) curStep = 0;
    playing = true;
    const btn = document.getElementById('coopPlayBtn');
    if (btn) btn.textContent = '⏸ Pauza';
    tick();
  }

  function stop() {
    playing = false;
    if (timer) { clearTimeout(timer); timer = null; }
    const btn = document.getElementById('coopPlayBtn');
    if (btn) btn.textContent = '▶ Spustiť';
  }

  function tick() {
    if (!playing || !curEp) return;
    const ms = 1300 - parseInt(document.getElementById('coopSpeedSlider')?.value || 600);
    timer = setTimeout(() => {
      if (!playing || !curEp) return;
      if (curStep < curEp.steps.length - 1) {
        curStep++;
        redraw();
        tick();
      } else {
        stop();
      }
    }, Math.max(ms, 80));
  }

  /* ── UDALOSTI ── */
  function wireEvents() {
    document.getElementById('coopPlayBtn')
      ?.addEventListener('click', () => playing ? stop() : play());

    document.getElementById('coopNextBtn')
      ?.addEventListener('click', () => {
        stop();
        if (curEp && curStep < curEp.steps.length - 1) { curStep++; redraw(); }
      });

    document.getElementById('coopPrevBtn')
      ?.addEventListener('click', () => {
        stop();
        if (curStep > 0) { curStep--; redraw(); }
      });

    document.getElementById('coopResetBtn')
      ?.addEventListener('click', () => { stop(); curStep = 0; redraw(); });

    document.getElementById('coopEpisodeSelect')
      ?.addEventListener('change', e => loadEpisode(parseInt(e.target.value)));

    document.getElementById('coopSpeedSlider')
      ?.addEventListener('input', e => {
        const v = parseInt(e.target.value);
        const lbl = document.getElementById('coopSpeedLabel');
        if (lbl) lbl.textContent = `${v} ms`;
      });
  }

  /* ── INIT ── */
  function init() {
    if (inited) return;
    if (!window.COOP_EPISODES?.length) {
      const info = document.getElementById('coopLoadInfo');
      if (info) info.textContent = '⚠ coop_episodes_bundle.js nenájdený';
      return;
    }
    episodes = window.COOP_EPISODES;
    inited   = true;

    initCanvas();
    buildChart();
    populateSelector();
    wireEvents();
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.page-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.page === 'coop') {
          setTimeout(init, 80);
        } else {
          const p = document.getElementById('page-coop');
          if (p) p.classList.remove('active');
        }
      });
    });
  });

})();
