/* ═══════════════════════════════════════════════════════════════
   Vstupný a výstupný kvíz (rovnaké otázky pred a po).
   - vstupný kvíz zablokuje aplikáciu, kým ho účastník nedokončí
   - výstupný kvíz sa odomkne po prejdení všetkých 7 záložiek
   - výsledky: Google Formulár (quiz-config.js) + záloha v prehliadači
═══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  var CFG = window.QUIZ_CONFIG || {};
  var LANG = window.LANG || "sk";
  var PAGES = ["training", "network", "simulate", "compare-algo", "blind", "marl", "coop"];
  var K = { pid: "rl_pid", pre: "rl_pre", post: "rl_post", vis: "rl_visited", queue: "rl_queue", draft: "rl_draft", time: "rl_time" };

  function ls(k, v) {
    try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { return null; }
  }
  function ss(k, v) {
    try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k)); sessionStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { return null; }
  }

  var params = new URLSearchParams(location.search);
  if (params.get("quiz") === "reset") { try { Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); }); } catch (e) {} }
  /* Režim správcu: ?admin zapne (uloží sa v tomto prehliadači), ?admin=off vypne.
     V ňom sa kvíz nezobrazuje, nemeria sa čas a nič sa neodosiela. ?noquiz platí len pre jedno načítanie. */
  if (params.get("admin") === "off") { try { localStorage.removeItem("rl_admin"); } catch (e) {} }
  else if (params.has("admin")) { try { localStorage.setItem("rl_admin", "1"); } catch (e) {} }
  var ADMIN = false; try { ADMIN = localStorage.getItem("rl_admin") === "1"; } catch (e) {}
  var SKIP = params.has("noquiz") || ADMIN;

  /* ─── Otázky (poradie aj možnosti sú pri oboch kvízoch rovnaké) ─── */
  var Q = [
    { sk: "Čo je v posilňovanom učení odmena?",
      en: "What is a reward in reinforcement learning?",
      o: { sk: ["Správna odpoveď, ktorú učiteľ priradí ku každému vstupu", "Číselný signál, ktorý agent dostane od prostredia po svojej akcii", "Počet krokov, ktoré agent urobil", "Rýchlosť, akou sa sieť učí"],
           en: ["The correct answer a teacher attaches to every input", "A numerical signal the agent receives from the environment after its action", "The number of steps the agent has taken", "The speed at which the network learns"] },
      a: 1,
      e: { sk: "Odmena je číselná spätná väzba od prostredia. Agent nedostáva správne odpovede, iba odmeny.", en: "A reward is numerical feedback from the environment. The agent never gets correct answers, only rewards." } },
    { sk: "Čo je politika agenta?",
      en: "What is an agent's policy?",
      o: { sk: ["Zoznam pravidiel, ktoré programátor napísal ručne", "Mapa prostredia", "Predpis, ktorý pre každý stav určuje, akú akciu (alebo s akou pravdepodobnosťou) agent zvolí", "Súčet všetkých odmien v epizóde"],
           en: ["A list of rules written by hand by a programmer", "A map of the environment", "A rule that says, for every state, which action (or with what probability) the agent chooses", "The sum of all rewards in an episode"] },
      a: 2,
      e: { sk: "Politika π(a|s) priraďuje stavu pravdepodobnosti akcií. V mriežke ju vidíš ako šípky.", en: "A policy π(a|s) assigns action probabilities to a state. In the grid you see it as arrows." } },
    { sk: "Agent dostane odmenu iba po dosiahnutí cieľa, inak 0. Ako sa takáto odmena volá a čo spôsobuje?",
      en: "The agent only gets a reward when it reaches the goal, otherwise 0. What is such a reward called and what does it cause?",
      o: { sk: ["Hustá — učenie je rýchlejšie, lebo agent dostáva veľa spätnej väzby", "Riedka — učenie je zvyčajne pomalšie, lebo agent dlho nedostáva spätnú väzbu", "Riedka — agent sa nenaučí nič", "Príliš hustá — agent sa naučí blúdiť"],
           en: ["Dense — learning is faster because the agent gets lots of feedback", "Sparse — learning is usually slower because the agent gets no feedback for a long time", "Sparse — the agent cannot learn anything", "Too dense — the agent learns to wander"] },
      a: 1,
      e: { sk: "Riedka odmena je správna, ale agent musí cieľ najprv náhodou nájsť, kým dostane akýkoľvek signál.", en: "A sparse reward is correct, but the agent has to find the goal by chance before it gets any signal." } },
    { sk: "Čo sa môže stať, ak agent dostáva za každý krok veľkú kladnú odmenu (napr. +0,5)?",
      en: "What can happen if the agent gets a large positive reward for every step (e.g. +0.5)?",
      o: { sk: ["Najrýchlejšie nájde najkratšiu cestu", "Môže sa naučiť blúdiť, lebo sa mu oplatí robiť veľa krokov", "Nič, výsledok sa nezmení", "Odmena sa automaticky zníži"],
           en: ["It finds the shortest path fastest", "It may learn to wander, because taking many steps pays off", "Nothing, the result stays the same", "The reward is reduced automatically"] },
      a: 1,
      e: { sk: "Zle navrhnutá odmena motivuje nechcené správanie (angl. reward hacking).", en: "A badly designed reward motivates unwanted behaviour (reward hacking)." } },
    { sk: "Čo znamená vysoká entropia politiky?",
      en: "What does a high policy entropy mean?",
      o: { sk: ["Agent je si veľmi istý svojou akciou", "Agent váha medzi viacerými akciami — rozhodnutie je neisté", "Agent dosiahol cieľ", "Sieť je príliš veľká"],
           en: ["The agent is very sure about its action", "The agent hesitates between several actions — the decision is uncertain", "The agent has reached the goal", "The network is too large"] },
      a: 1,
      e: { sk: "Entropia meria neistotu rozdelenia pravdepodobností. Na začiatku tréningu je vysoká, neskôr klesá.", en: "Entropy measures the uncertainty of the probability distribution. It starts high and falls during training." } },
    { sk: "Aký je rozdiel medzi prehľadávaním BFS a A*?",
      en: "What is the difference between BFS and A* search?",
      o: { sk: ["BFS používa odhad vzdialenosti k cieľu, A* nie", "Obidva nájdu najkratšiu cestu, ale A* vďaka odhadu vzdialenosti zvyčajne prehľadá menej buniek", "A* nájde vždy dlhšiu cestu ako BFS", "BFS ide stále jedným smerom do hĺbky"],
           en: ["BFS uses a distance estimate to the goal, A* does not", "Both find the shortest path, but A* usually searches fewer cells thanks to the distance estimate", "A* always finds a longer path than BFS", "BFS keeps going in one direction as deep as possible"] },
      a: 1,
      e: { sk: "A* je BFS usmerňované odhadom (Manhattanovská vzdialenosť), preto prehľadá menej buniek.", en: "A* is BFS guided by an estimate (Manhattan distance), so it searches fewer cells." } },
    { sk: "Čím sa natrénovaný RL agent líši od BFS pri hľadaní cesty?",
      en: "How does a trained RL agent differ from BFS when finding a path?",
      o: { sk: ["Nič neprehľadáva, len použije naučenú politiku — ale nemá záruku najkratšej cesty", "Vždy nájde najkratšiu cestu", "Potrebuje poznať celú mapu", "Prehľadá všetky bunky mriežky"],
           en: ["It does not search at all, it just uses the learned policy — but it has no guarantee of the shortest path", "It always finds the shortest path", "It needs to know the whole map", "It searches every cell of the grid"] },
      a: 0,
      e: { sk: "RL agent robí jedno vyhodnotenie siete na krok, ale optimálnosť nie je zaručená.", en: "The RL agent makes one network evaluation per step, but optimality is not guaranteed." } },
    { sk: "Prečo slepý agent potrebuje pamäť (LSTM)?",
      en: "Why does the blind agent need memory (LSTM)?",
      o: { sk: ["Aby sa rýchlejšie hýbal", "Vidí iba okolie a rovnaký lokálny vstup nastane na rôznych miestach — pamäť uchová informáciu z minulých krokov", "Nemá žiadnu odmenu", "Má viac akcií ako ostatní agenti"],
           en: ["To move faster", "It only sees its surroundings and the same local input occurs in many places — memory keeps information from earlier steps", "It receives no reward", "It has more actions than other agents"] },
      a: 1,
      e: { sk: "Pri čiastočnom pozorovaní (POMDP) samotný aktuálny vstup nestačí, preto sa používa rekurentná pamäť.", en: "With partial observation (POMDP) the current input alone is not enough, so recurrent memory is used." } },
    { sk: "V čom je učenie viacerých agentov (MARL) ťažšie než jedného?",
      en: "Why is multi-agent learning (MARL) harder than single-agent learning?",
      o: { sk: ["Agenti nedostávajú odmeny", "Správanie ostatných agentov sa počas učenia mení, takže prostredie z pohľadu jedného agenta nie je stále", "Mriežka musí byť väčšia", "Nedajú sa použiť neurónové siete"],
           en: ["Agents receive no rewards", "The other agents' behaviour changes during learning, so the environment is not stable from one agent's point of view", "The grid has to be larger", "Neural networks cannot be used"] },
      a: 1,
      e: { sk: "Tento problém sa nazýva nestacionárnosť prostredia.", en: "This problem is called non-stationarity of the environment." } },
    { sk: "Čo je hra proti sebe (self-play)?",
      en: "What is self-play?",
      o: { sk: ["Agent sa učí hraním proti starším verziám seba samého", "Hrajú dvaja ľudia", "Agent hrá len proti náhodnému súperovi", "Agent sa učí bez prostredia"],
           en: ["The agent learns by playing against older versions of itself", "Two humans play", "The agent only plays against a random opponent", "The agent learns without an environment"] },
      a: 0,
      e: { sk: "Súper sa tak zlepšuje spolu s agentom a úloha zostáva primerane ťažká.", en: "The opponent improves together with the agent, so the task stays appropriately hard." } },
    { sk: "V kooperatívnej úlohe dostanú oba agenti spoločnú odmenu. Aký problém z toho vzniká?",
      en: "In a cooperative task both agents get a shared reward. What problem does this create?",
      o: { sk: ["Ťažko zistiť, aký podiel úspechu patrí ktorému agentovi (priraďovanie zásluh)", "Agenti sa nemôžu hýbať", "Odmena je vždy nulová", "Hra sa stane súťažnou"],
           en: ["It is hard to tell how much of the success belongs to which agent (credit assignment)", "The agents cannot move", "The reward is always zero", "The game becomes competitive"] },
      a: 0,
      e: { sk: "MA-POCA to rieši centralizovaným kritikom a kontrafaktuálnou výhodou.", en: "MA-POCA solves it with a centralized critic and a counterfactual advantage." } },
    { sk: "Čo vyjadruje hodnotenie ELO?",
      en: "What does an ELO rating express?",
      o: { sk: ["Počet krokov v epizóde", "Relatívnu silu hráča alebo agenta odhadnutú z výsledkov zápasov", "Rýchlosť učenia", "Veľkosť neurónovej siete"],
           en: ["The number of steps in an episode", "The relative strength of a player or agent estimated from match results", "The learning speed", "The size of the neural network"] },
      a: 1,
      e: { sk: "Víťazstvo nad silnejším súperom zvýši ELO viac než víťazstvo nad slabším.", en: "Beating a stronger opponent raises ELO more than beating a weaker one." } }
  ];

  /* Poloha správnej odpovede: pevne rozptýlená (rovnaká pri vstupnom aj výstupnom kvíze) */
  (function spread() {
    var target = [1, 2, 0, 3, 1, 0, 2, 3, 0, 1, 3, 2];
    Q.forEach(function (q, i) {
      var t = target[i], c = q.a;
      if (t === c) return;
      ["sk", "en"].forEach(function (l) { var o = q.o[l]; var tmp = o[t]; o[t] = o[c]; o[c] = tmp; });
      q.a = t;
    });
  })();

  /* ─── Texty používateľského rozhrania kvízu ─── */
  var U = {
    sk: {
      titlePre: "Vstupný kvíz", titlePost: "Záverečný kvíz",
      leadPre: "Aplikácia je súčasťou diplomovej práce o posilňovanom učení. Pred jej použitím vyplň krátky kvíz (12 otázok, asi 5 minút). Zisťujeme, čo už vieš — neznámu odpoveď neháduj, vyber „Neviem“. Po prejdení všetkých záložiek ťa čaká rovnaký kvíz, aby sme zistili, čo ti aplikácia dala.",
      leadPost: "Rovnaké otázky ako na začiatku. Ak odpoveď nepoznáš, vyber „Neviem“.",
      privacy: "Kvíz je anonymný. Ukladáme len odpovede, náhodný kód účastníka, jazyk, čas vyplnenia a čas strávený v aplikácii — žiadne osobné údaje.",
      selfRating: "Ako dobre poznáš posilňované učenie? (1 = vôbec, 5 = veľmi dobre)",
      dontKnow: "Neviem", start: "Začať", submit: "Odoslať", next: "Pokračovať do aplikácie",
      answered: "Zodpovedané", missing: "Odpovedz na všetky otázky a vyplň sebahodnotenie.",
      usefulness: "Ako užitočná bola aplikácia pri pochopení témy? (1 = vôbec, 5 = veľmi)",
      feedback: "Čo by sa dalo zlepšiť? (nepovinné)",
      thanks: "Ďakujem!", result: "Tvoj výsledok", before: "pred", after: "po", outOf: "z",
      sent: "Výsledky sa odoslali.", notSent: "Výsledky sú uložené len v tomto prehliadači (odosielanie nie je nastavené alebo zlyhalo).",
      download: "Stiahnuť moje výsledky", code: "Tvoj kód účastníka", review: "Správne odpovede a vysvetlenie",
      locked: "Záverečný kvíz sa odomkne po prejdení všetkých záložiek", btn: "📝 Záverečný kvíz",
      close: "Zavrieť", done: "Záverečný kvíz je vyplnený ✓", correct: "správne", wrong: "nesprávne", unknown: "neviem", yourAnswer: "Tvoja odpoveď", rightAnswer: "Správna odpoveď"
    },
    en: {
      titlePre: "Entry quiz", titlePost: "Final quiz",
      leadPre: "This application is part of a diploma thesis on reinforcement learning. Before using it, please complete a short quiz (12 questions, about 5 minutes). We want to know what you already know — do not guess, choose “I don't know”. After you have visited all tabs you will be asked the same quiz again to measure what the application gave you.",
      leadPost: "The same questions as at the beginning. If you do not know an answer, choose “I don't know”.",
      privacy: "The quiz is anonymous. We only store the answers, a random participant code, the language, the completion time and the time spent in the application — no personal data.",
      selfRating: "How well do you know reinforcement learning? (1 = not at all, 5 = very well)",
      dontKnow: "I don't know", start: "Start", submit: "Submit", next: "Continue to the application",
      answered: "Answered", missing: "Please answer all questions and fill in the self-assessment.",
      usefulness: "How useful was the application for understanding the topic? (1 = not at all, 5 = very)",
      feedback: "What could be improved? (optional)",
      thanks: "Thank you!", result: "Your result", before: "before", after: "after", outOf: "out of",
      sent: "Your results were submitted.", notSent: "Your results are stored only in this browser (submission is not configured or failed).",
      download: "Download my results", code: "Your participant code", review: "Correct answers and explanations",
      locked: "The final quiz unlocks after you visit all tabs", btn: "📝 Final quiz",
      close: "Close", done: "Final quiz completed ✓", correct: "correct", wrong: "wrong", unknown: "don't know", yourAnswer: "Your answer", rightAnswer: "Correct answer"
    }
  };
  var T_ = U[LANG] || U.sk;
  var LETTERS = ["a", "b", "c", "d"];

  function pid() {
    var p = ls(K.pid);
    if (!p) {
      var chars = "abcdefghjkmnpqrstuvwxyz23456789", s = "";
      for (var i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
      p = s; ls(K.pid, p);
    }
    return p;
  }

  /* ─── Meranie času stráveného v aplikácii ───
     Počíta sa len aktívny čas: karta je viditeľná, používateľ sa v posledných 60 s hýbal
     a nie je otvorený kvíz. Čas sa ukladá po záložkách a prežije obnovenie stránky. */
  var TIME = ls(K.time) || { total: 0, pages: {} };
  var curPage = "training", lastAct = Date.now(), lastSave = 0;
  ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "wheel"].forEach(function (ev) {
    window.addEventListener(ev, function () { lastAct = Date.now(); }, { passive: true, capture: true });
  });
  function saveTime() { ls(K.time, TIME); lastSave = Date.now(); }
  setInterval(function () {
    if (document.visibilityState !== "visible" || overlay || SKIP) return;
    if (Date.now() - lastAct > 60000) return;
    TIME.total += 1;
    TIME.pages[curPage] = (TIME.pages[curPage] || 0) + 1;
    if (Date.now() - lastSave > 5000) saveTime();
  }, 1000);
  document.addEventListener("visibilitychange", saveTime);
  window.addEventListener("pagehide", saveTime);
  function timeFields() {
    saveTime();
    return {
      timeApp: TIME.total,
      timePages: PAGES.map(function (p) { return p + ":" + (TIME.pages[p] || 0); }).join(";")
    };
  }

  /* ─── Odosielanie ─── */
  function send(rec) {
    var queue = ls(K.queue) || [];
    queue.push(rec); ls(K.queue, queue);
    return flush();
  }
  function flush() {
    var queue = ls(K.queue) || [];
    if (!queue.length || !CFG.FORM_URL) return Promise.resolve(false);
    var rest = [], jobs = queue.map(function (rec) {
      var body = new URLSearchParams();
      Object.keys(CFG.FIELDS).forEach(function (k) {
        if (rec[k] !== undefined && rec[k] !== null) body.append(CFG.FIELDS[k], String(rec[k]));
      });
      return fetch(CFG.FORM_URL, { method: "POST", mode: "no-cors", body: body })
        .then(function () { return true; }, function () { rest.push(rec); return false; });
    });
    return Promise.all(jobs).then(function (r) { ls(K.queue, rest); return r.every(Boolean); });
  }
  if (!ADMIN) flush();

  /* ─── Vykreslenie ─── */
  var overlay = null;
  function el(html) { var d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstChild; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function langBar() {
    return '<div style="text-align:right;margin-bottom:6px"><span class="lang-switcher"><button class="lang-btn' + (LANG === "sk" ? " active" : "") + '" data-lang="sk" type="button">SK</button><button class="lang-btn' + (LANG === "en" ? " active" : "") + '" data-lang="en" type="button">EN</button></span></div>';
  }

  function openQuiz(phase) {
    if (overlay) overlay.remove();
    var draft = ss(K.draft) || {};
    if (draft.phase !== phase) draft = { phase: phase, ans: {}, self: null, use: null, fb: "" };
    var t0 = draft.t0 || Date.now(); draft.t0 = t0; ss(K.draft, draft);

    var html = '<div class="quiz-overlay" role="dialog" aria-modal="true"><div class="quiz-card">' + langBar() +
      '<h2>' + (phase === "pre" ? T_.titlePre : T_.titlePost) + '</h2>' +
      '<p class="lead">' + (phase === "pre" ? T_.leadPre : T_.leadPost) + '</p>' +
      '<p class="quiz-note">' + T_.privacy + '</p>' +
      '<div class="quiz-progress"><i id="qzBar"></i></div><div class="quiz-note" id="qzCount"></div>';

    html += '<div class="quiz-q"><div class="quiz-q-text">' + T_.selfRating + '</div><div class="quiz-scale">';
    for (var s = 1; s <= 5; s++) html += '<label><input type="radio" name="self" value="' + s + '"' + (draft.self == s ? " checked" : "") + '> ' + s + '</label>';
    html += '</div></div>';

    Q.forEach(function (q, i) {
      html += '<div class="quiz-q"><div class="quiz-q-text">' + (i + 1) + '. ' + esc(q[LANG]) + '</div>';
      q.o[LANG].forEach(function (opt, j) {
        html += '<label class="quiz-opt"><input type="radio" name="q' + i + '" value="' + LETTERS[j] + '"' + (draft.ans[i] === LETTERS[j] ? " checked" : "") + '><span>' + esc(opt) + '</span></label>';
      });
      html += '<label class="quiz-opt"><input type="radio" name="q' + i + '" value="x"' + (draft.ans[i] === "x" ? " checked" : "") + '><span><i>' + T_.dontKnow + '</i></span></label></div>';
    });

    if (phase === "post") {
      html += '<div class="quiz-q"><div class="quiz-q-text">' + T_.usefulness + '</div><div class="quiz-scale">';
      for (var u = 1; u <= 5; u++) html += '<label><input type="radio" name="use" value="' + u + '"' + (draft.use == u ? " checked" : "") + '> ' + u + '</label>';
      html += '</div></div><div class="quiz-q"><div class="quiz-q-text">' + T_.feedback + '</div><textarea class="quiz-text" id="qzFb">' + esc(draft.fb || "") + '</textarea></div>';
    }
    html += '<div class="quiz-actions"><button class="quiz-btn" id="qzSubmit" type="button">' + T_.submit + '</button>' +
      (phase === "post" ? '<button class="quiz-btn secondary" id="qzCancel" type="button">' + T_.close + '</button>' : '') +
      '</div><div class="quiz-err" id="qzErr"></div></div></div>';

    overlay = el(html); document.body.appendChild(overlay);
    document.documentElement.style.overflow = "hidden";

    function collect() {
      var d = { phase: phase, ans: {}, self: null, use: null, fb: "", t0: t0 };
      var r = overlay.querySelector('input[name="self"]:checked'); d.self = r ? Number(r.value) : null;
      Q.forEach(function (_, i) { var c = overlay.querySelector('input[name="q' + i + '"]:checked'); if (c) d.ans[i] = c.value; });
      var u = overlay.querySelector('input[name="use"]:checked'); d.use = u ? Number(u.value) : null;
      var fb = overlay.querySelector("#qzFb"); d.fb = fb ? fb.value : "";
      return d;
    }
    function progress() {
      var d = collect(), n = Object.keys(d.ans).length;
      overlay.querySelector("#qzBar").style.width = (n / Q.length * 100) + "%";
      overlay.querySelector("#qzCount").textContent = T_.answered + ": " + n + " / " + Q.length;
      ss(K.draft, d);
    }
    overlay.addEventListener("input", progress); progress();

    overlay.querySelectorAll(".lang-btn").forEach(function (b) {
      b.addEventListener("click", function () { ss(K.draft, collect()); window.setLang(b.dataset.lang); });
    });
    var cancel = overlay.querySelector("#qzCancel");
    if (cancel) cancel.addEventListener("click", closeQuiz);

    overlay.querySelector("#qzSubmit").addEventListener("click", function () {
      var d = collect();
      var okPost = phase === "pre" || d.use !== null;
      if (Object.keys(d.ans).length < Q.length || d.self === null || !okPost) {
        overlay.querySelector("#qzErr").textContent = T_.missing; return;
      }
      var score = 0, ansStr = [];
      Q.forEach(function (q, i) { if (d.ans[i] === LETTERS[q.a]) score++; ansStr.push((i + 1) + ":" + d.ans[i]); });
      var rec = {
        id: pid(), phase: phase === "pre" ? "pred" : "po", lang: LANG, score: score, total: Q.length,
        answers: ansStr.join(";"), selfRating: d.self, usefulness: d.use === null ? "" : d.use,
        duration: Math.round((Date.now() - t0) / 1000), feedback: d.fb || "", timestamp: new Date().toISOString()
      };
      var tf = timeFields(); rec.timeApp = tf.timeApp; rec.timePages = tf.timePages;
      ls(phase === "pre" ? K.pre : K.post, rec);
      try { sessionStorage.removeItem(K.draft); } catch (e) {}
      send(rec).then(function (ok) { showResult(phase, rec, d, ok); });
    });
  }

  function showResult(phase, rec, d, sent) {
    var card = overlay.querySelector(".quiz-card");
    var h = langBar() + '<h2>' + T_.thanks + '</h2>';
    if (phase === "pre") {
      h += '<p class="lead">' + (LANG === "sk" ? "Teraz môžeš prejsť všetky záložky aplikácie. Po ich prejdení sa odomkne záverečný kvíz (tlačidlo vpravo hore)." : "You can now explore all tabs of the application. After you have visited them, the final quiz unlocks (button at the top right).") + '</p>';
    } else {
      h += '<p class="lead">' + (LANG === "sk" ? "Tvoje odpovede boli zaznamenané. Ďakujem za účasť na výskume." : "Your answers have been recorded. Thank you for taking part in the research.") + '</p>';
    }
    h += '<div class="quiz-actions"><button class="quiz-btn" id="qzNext" type="button">' + T_.next + '</button></div>';
    card.innerHTML = h;
    card.querySelectorAll(".lang-btn").forEach(function (b) { b.addEventListener("click", function () { window.setLang(b.dataset.lang); }); });
    card.querySelector("#qzNext").addEventListener("click", closeQuiz);
    card.scrollIntoView();
    updateButton();
  }

  function closeQuiz() {
    if (overlay) overlay.remove(); overlay = null;
    document.documentElement.style.overflow = "";
  }

  /* ─── Sledovanie navštívených záložiek + tlačidlo záverečného kvízu ─── */
  var visited = ls(K.vis) || [];
  function markVisited(p) {
    if (PAGES.indexOf(p) >= 0 && visited.indexOf(p) < 0) { visited.push(p); ls(K.vis, visited); }
    updateButton();
  }
  function updateButton() {
    var b = document.getElementById("quizHeaderBtn");
    if (!b) return;
    var pre = ls(K.pre), post = ls(K.post);
    if (!pre) { b.hidden = true; return; }
    b.hidden = false;
    if (post) { b.textContent = T_.done; b.disabled = true; b.title = ""; return; }
    var n = visited.length, all = n >= PAGES.length;
    b.textContent = T_.btn + (all ? "" : " (" + n + "/" + PAGES.length + ")");
    b.disabled = !all;
    b.title = all ? "" : T_.locked;
  }
  document.addEventListener("pagechange", function (e) { curPage = e.detail; markVisited(e.detail); });

  function init() {
    markVisited("training");
    var b = document.getElementById("quizHeaderBtn");
    if (b) b.addEventListener("click", function () { if (!b.disabled) openQuiz("post"); });
    updateButton();
    if (!SKIP && !ls(K.pre)) openQuiz("pre");
    // prepnutie jazyka počas rozpracovaného kvízu: obnov ho
    var d = ss(K.draft);
    if (!overlay && d && d.phase === "post" && !ls(K.post) && !SKIP) openQuiz("post");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.RLQuiz = { open: openQuiz, flush: flush };
})();
