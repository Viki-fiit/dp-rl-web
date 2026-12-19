/* ═══════════════════════════════════════════════════════════════════════
   static-api.js — náhrada Flask backendu (app.py) priamo v prehliadači.

   Princíp: script.js volá fetch(`${API}/...`). Tento súbor zachytí práve tie
   volania (URL začína na "static://api") a odpovie z dát v priečinku data/
   (váhy modelov + odmeny, vyrobené skriptom export_static.py). Neurónová sieť
   sa vyhodnocuje v JavaScripte — tá istá matematika ako v PyTorchi
   (Linear → SiLU → Linear → SiLU → Linear; blind agent navyše LSTM).

   Musí sa načítať PRED script.js.
═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const PREFIX = "static://api";
  const DATA_BASE = "data";
  const GRID_SIZE = 8;
  const VISITED_PENALTY = 5.0;

  // ─── Prostredie Obstacles (zhodné s app.py / GridAgent.cs) ───────────────
  const WALLS = [
    [[1,7],[2,7]], [[1,6],[2,6]], [[1,5],[2,5]], [[1,4],[2,4]], [[1,3],[2,3]],
    [[2,5],[2,6]], [[3,5],[3,6]], [[4,5],[4,6]],
    [[4,3],[5,3]], [[5,3],[6,3]],
    [[4,2],[5,2]], [[4,1],[5,1]],
    [[5,2],[5,3]],
  ];
  const TRAPS = [[1,5],[4,4],[6,2],[3,1]];
  const TRAP_SET = new Set(TRAPS.map(t => t.join(",")));
  const WALL_SET = new Set();
  WALLS.forEach(([[ax, ay], [bx, by]]) => {
    WALL_SET.add(`${ax},${ay}|${bx},${by}`);
    WALL_SET.add(`${bx},${by}|${ax},${ay}`);
  });
  const isWallBetween = (x1, y1, x2, y2) => WALL_SET.has(`${x1},${y1}|${x2},${y2}`);
  const inBounds = (x, y) => x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;

  // poradie smerov: hore, dole, vľavo, vpravo (rovnako ako app.py)
  const DIRS = [[0, 1], [0, -1], [-1, 0], [1, 0]];

  // ─── Matematika siete ────────────────────────────────────────────────────
  const silu = v => v / (1 + Math.exp(-v));
  const sigmoid = v => 1 / (1 + Math.exp(-v));

  function linear(W, b, x, act) {
    const out = new Array(W.length);
    for (let i = 0; i < W.length; i++) {
      const row = W[i];
      let s = b[i];
      for (let j = 0; j < row.length; j++) s += row[j] * x[j];
      out[i] = act ? silu(s) : s;
    }
    return out;
  }

  function softmax(l) {
    const m = Math.max(...l);
    const e = l.map(v => Math.exp(v - m));
    const s = e.reduce((a, b) => a + b, 0);
    return e.map(v => v / s);
  }

  // torch.argmax vracia prvý maximálny prvok
  function argmax(a) {
    let bi = 0;
    for (let i = 1; i < a.length; i++) if (a[i] > a[bi]) bi = i;
    return bi;
  }

  const gridForward = (m, x) => {
    const [l1, l2, l3] = m.layers;
    return linear(l3.W, l3.b, linear(l2.W, l2.b, linear(l1.W, l1.b, x, true), true), false);
  };

  // LSTM: PyTorch poradie brán i, f, g, o
  function lstmStep(L, x, h, c) {
    const H = h.length;
    const gates = new Array(4 * H);
    for (let i = 0; i < 4 * H; i++) {
      let s = L.b_ih[i] + L.b_hh[i];
      const wi = L.W_ih[i], wh = L.W_hh[i];
      for (let j = 0; j < wi.length; j++) s += wi[j] * x[j];
      for (let j = 0; j < wh.length; j++) s += wh[j] * h[j];
      gates[i] = s;
    }
    const hn = new Array(H), cn = new Array(H);
    for (let k = 0; k < H; k++) {
      const ig = sigmoid(gates[k]);
      const fg = sigmoid(gates[H + k]);
      const gg = Math.tanh(gates[2 * H + k]);
      const og = sigmoid(gates[3 * H + k]);
      cn[k] = fg * c[k] + ig * gg;
      hn[k] = og * Math.tanh(cn[k]);
    }
    return [hn, cn];
  }

  // ─── Pozorovania ─────────────────────────────────────────────────────────
  function obsSimple(ax, ay, gx, gy) {
    return [ax / 8, ay / 8, gx / 8, gy / 8];
  }
  function obsObstacles(ax, ay, gx, gy) {
    const blocked = [], trapNb = [];
    for (const [dx, dy] of DIRS) {
      const nx = ax + dx, ny = ay + dy;
      const oob = !inBounds(nx, ny);
      const wall = oob ? false : isWallBetween(ax, ay, nx, ny);
      blocked.push(oob || wall ? 1 : 0);
      trapNb.push(TRAP_SET.has(`${nx},${ny}`) ? 1 : 0);
    }
    return [ax / 8, ay / 8, gx / 8, gy / 8, ...blocked, ...trapNb];
  }
  // rovnako ako make_state_tensor: rozhoduje počet vstupov modelu
  function makeObs(model, ax, ay, gx, gy) {
    return model.layers[0].W[0].length === 12
      ? obsObstacles(ax, ay, gx, gy)
      : obsSimple(ax, ay, gx, gy);
  }

  function blindObs(ax, ay, gx, gy, env) {
    const useObs = env === "obstacles";
    const obs = [];
    for (const [dx, dy] of DIRS) {
      const nx = ax + dx, ny = ay + dy;
      const oob = !inBounds(nx, ny);
      const wall = useObs && !oob && isWallBetween(ax, ay, nx, ny);
      const trap = useObs && !oob && TRAP_SET.has(`${nx},${ny}`);
      const goal = !oob && nx === gx && ny === gy;
      obs.push(oob ? 1 : 0, wall ? 1 : 0, trap ? 1 : 0, goal ? 1 : 0);
    }
    return obs;
  }
  function blindVisible(ax, ay, env) {
    const vis = [[ax, ay]];
    const useObs = env === "obstacles";
    for (const [dx, dy] of DIRS) {
      const nx = ax + dx, ny = ay + dy;
      if (inBounds(nx, ny) && !(useObs && isWallBetween(ax, ay, nx, ny))) vis.push([nx, ny]);
    }
    return vis;
  }

  function applyVisitedPenalty(logits, cx, cy, visited, env) {
    const l = logits.slice();
    DIRS.forEach(([dx, dy], i) => {
      const nx = cx + dx, ny = cy + dy;
      if (visited.has(`${nx},${ny}`)) l[i] -= VISITED_PENALTY;
      else if (env === "obstacles" && inBounds(nx, ny) && isWallBetween(cx, cy, nx, ny)) {
        l[i] -= VISITED_PENALTY;
      }
    });
    return l;
  }

  // ─── Načítanie dát (s cache) ─────────────────────────────────────────────
  let _manifestP = null;
  const _jsonCache = new Map();

  // Rozloženie súborov sa zistí automaticky:
  //   "data/manifest.json" existuje  -> štandardné rozloženie data/<env>/<mód>/...
  //   inak                           -> "ploché": manifest.json a priečinky priamo v koreni
  //                                     a priečinky módov simple (dense, justright, ...) bez "simple/".
  let _baseP = null;
  function detectBase() {
    if (!_baseP) {
      _baseP = fetch("data/manifest.json", { cache: "force-cache" })
        .then(r => (r.ok ? "data/" : ""))
        .catch(() => "");
    }
    return _baseP;
  }
  function urlFor(base, path) {
    if (base === "data/") return "data/" + path;
    return path.startsWith("simple/") ? path.slice("simple/".length) : path;
  }

  function getJSON(path) {
    if (!_jsonCache.has(path)) {
      _jsonCache.set(path, detectBase().then(base =>
        fetch(urlFor(base, path), { cache: "force-cache" })
      ).then(r => {
        if (!r.ok) throw new HttpError(404, `Súbor ${path} neexistuje`);
        return r.json();
      }));
      _jsonCache.get(path).catch(() => _jsonCache.delete(path));
    }
    return _jsonCache.get(path);
  }
  const getManifest = () => (_manifestP = _manifestP || getJSON("manifest.json"));

  class HttpError extends Error {
    constructor(status, msg) { super(msg); this.status = status; }
  }

  async function entry(env, mode) {
    const man = await getManifest();
    const e = man[env] && man[env][mode];
    if (!e || !e.checkpoints.length) {
      throw new HttpError(404, `No trained model for env=${env} mode=${mode}. Train first.`);
    }
    return e;
  }

  async function loadModel(env, mode, step) {
    const e = await entry(env, mode);
    if (step === null || step === undefined) step = e.checkpoints[e.checkpoints.length - 1];
    if (!e.checkpoints.includes(step)) throw new HttpError(404, `Checkpoint ${step} not found`);
    return getJSON(`${env}/${mode}/w_${step}.json`);
  }

  // ─── Endpointy (1:1 s app.py) ────────────────────────────────────────────

  async function epCheckpoints(env, mode) {
    return (await entry(env, mode)).checkpoints;
  }

  async function epPolicy(env, mode, gx, gy, step) {
    const model = await loadModel(env, mode, step);
    const actions = {};
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const raw = gridForward(model, makeObs(model, x, y, gx, gy));
        const adj = applyVisitedPenalty(raw, x, y, new Set([`${x},${y}`]), env);
        actions[`${x},${y}`] = argmax(adj);
      }
    }
    return actions;
  }

  async function epPolicyLogits(env, mode, ax, ay, gx, gy, step) {
    const model = await loadModel(env, mode, step);
    const obs = makeObs(model, ax, ay, gx, gy);
    const logits = gridForward(model, obs);
    return { logits, probs: softmax(logits), action: argmax(logits), obs };
  }

  async function epPath(env, mode, ax, ay, gx, gy, step) {
    const model = await loadModel(env, mode, step);
    const MAX_STEPS = 40;
    const path = [];
    let cx = ax, cy = ay;
    const visited = new Set([`${cx},${cy}`]);
    for (let i = 0; i < MAX_STEPS; i++) {
      const obs = makeObs(model, cx, cy, gx, gy);
      const raw = gridForward(model, obs);
      const adj = applyVisitedPenalty(raw, cx, cy, visited, env);
      const probs = softmax(adj);
      const action = argmax(adj);
      const frame = { x: cx, y: cy, action, logits: adj, raw_logits: raw, probs, obs };
      path.push(frame);
      if (cx === gx && cy === gy) break;
      const [dx, dy] = DIRS[action];
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(nx, ny)) { path.push({ ...frame, stuck: "boundary" }); break; }
      if (env === "obstacles" && isWallBetween(cx, cy, nx, ny)) { path.push({ ...frame, stuck: "wall" }); break; }
      cx = nx; cy = ny;
      visited.add(`${cx},${cy}`);
    }
    return { path, reached_goal: cx === gx && cy === gy };
  }

  async function epRewards(env, mode) {
    const e = await entry(env, mode);
    if (!e.has_rewards) return [];
    return getJSON(`${env}/${mode}/rewards.json`);
  }

  async function epValue(env, mode, gx, gy, step) {
    const model = await loadModel(env, mode, step);
    const GAMMA = 0.99, MAX_STEPS = 30;
    const useWalls = env === "obstacles";
    const values = {};
    for (let sy = 0; sy < GRID_SIZE; sy++) {
      for (let sx = 0; sx < GRID_SIZE; sx++) {
        if (sx === gx && sy === gy) { values[`${sx},${sy}`] = 10.0; continue; }
        let cx = sx, cy = sy, v = 0.0, g = 1.0;
        const visited = new Set([`${cx},${cy}`]);
        for (let i = 0; i < MAX_STEPS; i++) {
          const act = argmax(gridForward(model, makeObs(model, cx, cy, gx, gy)));
          const [dx, dy] = DIRS[act];
          let nx = cx + dx, ny = cy + dy;
          if (!inBounds(nx, ny)) { v -= g * 0.05; break; }
          if (useWalls && isWallBetween(cx, cy, nx, ny)) { nx = cx; ny = cy; }
          cx = nx; cy = ny;
          if (cx === gx && cy === gy) { v += g * 10.0; break; }
          if (visited.has(`${cx},${cy}`)) { v -= g * 0.1; break; }
          visited.add(`${cx},${cy}`);
          v -= g * 0.01;
          g *= GAMMA;
        }
        values[`${sx},${sy}`] = Math.round(v * 1e4) / 1e4;
      }
    }
    return values;
  }

  // ── Blind agent ──
  async function epBlindCheckpoints(mode) {
    const man = await getManifest();
    const e = man.blind && man.blind[mode];
    return e ? e.checkpoints : [];
  }

  async function epBlindRewards(mode) {
    const man = await getManifest();
    const e = man.blind && man.blind[mode];
    if (!e) throw new HttpError(404, `No blind model for mode=${mode}`);
    return e.has_rewards ? getJSON(`blind/${mode}/rewards.json`) : [];
  }

  async function epBlindPath(env, ax, ay, gx, gy, step) {
    if (env !== "simple" && env !== "obstacles") throw new HttpError(400, `Unknown env '${env}'`);
    const model = await loadModel("blind", env, step);
    const NAMES = ["hore", "dole", "vľavo", "vpravo"];
    const MAX_STEPS = 60;
    const H = model.lstm.W_hh[0].length;
    let h = new Array(H).fill(0), c = new Array(H).fill(0);
    const path = [];
    let cx = ax, cy = ay;
    const visitedSet = new Set([`${cx},${cy}`]);
    const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
    const norm = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0));

    for (let i = 0; i < MAX_STEPS; i++) {
      const obs = blindObs(cx, cy, gx, gy, env);
      const visible = blindVisible(cx, cy, env);
      let z = linear(model.enc[0].W, model.enc[0].b, obs, true);
      z = linear(model.enc[1].W, model.enc[1].b, z, true);
      [h, c] = lstmStep(model.lstm, z, h, c);
      const logits = linear(model.head.W, model.head.b, h, false);
      const probs = softmax(logits);
      const action = argmax(logits);
      path.push({
        x: cx, y: cy, step: i, action, action_name: NAMES[action],
        logits, probs, obs, visible,
        visited: [...visitedSet].map(s => s.split(",").map(Number)),
        memory: { h_norm: round(norm(h), 4), c_norm: round(norm(c), 4), h_vals: h.map(v => round(v, 3)) },
      });
      if (cx === gx && cy === gy) break;
      const [dx, dy] = DIRS[action];
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(nx, ny)) break;
      if (env === "obstacles" && isWallBetween(cx, cy, nx, ny)) break;
      cx = nx; cy = ny;
      visitedSet.add(`${cx},${cy}`);
    }
    return { path, reached_goal: cx === gx && cy === gy, total_steps: path.length };
  }

  // ─── Router ──────────────────────────────────────────────────────────────
  const optStep = s => (s === undefined || s === "" ? null : Number(s));

  async function route(url) {
    const parts = url.slice(PREFIX.length).split("?")[0].split("/").filter(Boolean);
    const n = parts.map(p => (/^-?\d+$/.test(p) ? Number(p) : p));
    const [head] = parts;

    if (head === "checkpoints")    return epCheckpoints(n[1], n[2]);
    if (head === "rewards")        return epRewards(n[1], n[2]);
    if (head === "policy")         return epPolicy(n[1], n[2], n[3], n[4], optStep(n[5]));
    if (head === "policy_logits")  return epPolicyLogits(n[1], n[2], n[3], n[4], n[5], n[6], optStep(n[7]));
    if (head === "path")           return epPath(n[1], n[2], n[3], n[4], n[5], n[6], optStep(n[7]));
    if (head === "value")          return epValue(n[1], n[2], n[3], n[4], optStep(n[5]));
    if (head === "blind") {
      if (n[1] === "checkpoints")  return epBlindCheckpoints(n[2]);
      if (n[1] === "rewards")      return epBlindRewards(n[2]);
      if (n[1] === "path")         return epBlindPath(n[2], n[3], n[4], n[5], n[6], optStep(n[7]));
    }
    if (head === "test") return { message: "Statický režim — bez backendu.", static: true };
    throw new HttpError(404, `Neznámy endpoint: ${url}`);
  }

  // ─── Prepísanie fetch pre naše URL ───────────────────────────────────────
  const realFetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (!url.startsWith(PREFIX)) return realFetch(input, init);

    const signal = init && init.signal;
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      if (signal) signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      route(url).then(
        data => resolve(new Response(JSON.stringify(data), {
          status: 200, headers: { "Content-Type": "application/json" } })),
        err => resolve(new Response(JSON.stringify({ error: String(err.message || err) }), {
          status: err.status || 500, headers: { "Content-Type": "application/json" } }))
      );
    });
  };

  // pre testy v Node
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { route, gridForward, lstmStep, makeObs, epPath, epPolicy, epValue, epBlindPath };
  }
})();
