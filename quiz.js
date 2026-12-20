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
  if (params.get("quiz") === "reset") {
    try { Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); }); } catch (e) {}
    /* Reset sa vykoná len raz: parameter sa hneď odstráni z adresy, aby ho nezopakovalo
       ani prepnutie jazyka (to stránku znova načíta s rovnakou adresou). */
    try { var cu = new URL(location.href); cu.searchParams.delete("quiz"); history.replaceState(null, "", cu.toString()); } catch (e) {}
  }
  /* Režim správcu: ?admin zapne (uloží sa v tomto prehliadači), ?admin=off vypne.
     V ňom sa kvíz nezobrazuje, nemeria sa čas a nič sa neodosiela. ?noquiz platí len pre jedno načítanie. */
  if (params.get("admin") === "off") { try { localStorage.removeItem("rl_admin"); } catch (e) {} }
  else if (params.has("admin")) { try { localStorage.setItem("rl_admin", "1"); } catch (e) {} }
  var ADMIN = false; try { ADMIN = localStorage.getItem("rl_admin") === "1"; } catch (e) {}
  var SKIP = params.has("noquiz") || ADMIN;

  /* ─── Otázky (poradie aj možnosti sú pri oboch kvízoch rovnaké; správna odpoveď je na rôznych miestach) ─── */
  var Q = [
    { sk: "Čo je v posilňovanom učení odmena?",
      en: "What is a reward in reinforcement learning?",
      o: { sk: ["Číselný odhad, ako dobrý je stav z dlhodobého hľadiska", "Číselný signál od prostredia, ktorý hodnotí akciu agenta", "Číselný signál od učiteľa, ktorý určuje správnu akciu v stave", "Pravdepodobnosť, s akou agent v stave zvolí danú akciu"],
           en: ["A numerical estimate of how good a state is in the long run", "A numerical signal from the environment that evaluates the agent's action", "A numerical signal from a teacher that gives the correct action in a state", "The probability with which the agent chooses a given action in a state"] },
      a: 1,
      e: { sk: "Odmena je číselná spätná väzba od prostredia. Agent nedostáva správne odpovede, iba odmeny.", en: "A reward is numerical feedback from the environment. The agent never gets correct answers, only rewards." } },
    { sk: "Čo je politika agenta?",
      en: "What is an agent's policy?",
      o: { sk: ["Odhad celkovej budúcej odmeny, ktorú agent získa zo stavu", "Model prostredia, ktorý predpovedá nasledujúci stav po akcii", "Zobrazenie stavov na pravdepodobnosti akcií, ktoré agent volí", "Súčet odmien, ktoré agent získal počas jednej epizódy"],
           en: ["An estimate of the total future reward the agent gets from a state", "A model of the environment that predicts the next state after an action", "A mapping from states to the probabilities of the actions the agent chooses", "The sum of the rewards the agent received during one episode"] },
      a: 2,
      e: { sk: "Politika π(a|s) priraďuje stavu pravdepodobnosti akcií. V mriežke ju vidíš ako šípky.", en: "A policy π(a|s) assigns action probabilities to a state. In the grid you see it as arrows." } },
    { sk: "Agent dostane odmenu len po dosiahnutí cieľa, inak 0. Aká je to odmena a aký to má dôsledok?",
      en: "The agent only gets a reward when it reaches the goal, otherwise 0. What kind of reward is this and what does it cause?",
      o: { sk: ["Riedka, agent musí cieľ najprv nájsť náhodou, preto je začiatok učenia pomalý", "Riedka, agent dostáva signál často, preto sa učí rýchlejšie ako pri hustej", "Hustá, agent musí cieľ najprv nájsť náhodou, preto je začiatok učenia pomalý", "Hustá, agent dostáva signál len v cieli, preto sa učí stabilnejšie"],
           en: ["Sparse, the agent must first find the goal by chance, so the start of learning is slow", "Sparse, the agent gets a signal often, so it learns faster than with a dense reward", "Dense, the agent must first find the goal by chance, so the start of learning is slow", "Dense, the agent gets a signal only at the goal, so it learns more stably"] },
      a: 0,
      e: { sk: "Riedka odmena je správna, ale agent musí cieľ najprv náhodou nájsť, kým dostane akýkoľvek signál.", en: "A sparse reward is correct, but the agent has to find the goal by chance before it gets any signal." } },
    { sk: "Čo sa môže stať, ak agent dostáva za každý krok kladnú odmenu +0,5 a epizóda sa končí v cieli?",
      en: "What can happen if the agent gets a positive reward of +0.5 for every step and the episode ends at the goal?",
      o: { sk: ["Agent sa naučí ísť k cieľu najkratšou cestou, lebo odmeny za kroky chce získať čo najskôr", "Hodnotová funkcia diverguje, lebo súčet odmien je neohraničený, a učenie sa zastaví", "Agent sa zameria na rýchle ukončenie epizódy, lebo dlhé epizódy zvyšujú rozptyl odmeny", "Agent sa môže naučiť epizódu predlžovať, lebo sa mu oplatí robiť viac krokov"],
           en: ["The agent learns to take the shortest path to the goal, because it wants the step rewards as early as possible", "The value function diverges because the sum of rewards is unbounded, and learning stops", "The agent focuses on ending the episode quickly, because long episodes increase the variance of the reward", "The agent may learn to prolong the episode, because taking more steps pays off"] },
      a: 3,
      e: { sk: "Zle navrhnutá odmena motivuje nechcené správanie (angl. reward hacking): kým sa oplatí robiť kroky, agent sa cieľu vyhýba.", en: "A badly designed reward motivates unwanted behaviour (reward hacking): while steps pay off, the agent avoids the goal." } },
    { sk: "Čo znamená vysoká entropia politiky?",
      en: "What does a high policy entropy mean?",
      o: { sk: ["Pravdepodobnosť je sústredená na jednu akciu, agent je takmer deterministický", "Pravdepodobnosti akcií sú rozptýlené, agent skúma viac", "Hodnotová funkcia sa medzi po sebe idúcimi krokmi výrazne mení", "Odmeny z jednotlivých epizód majú veľký rozptyl"],
           en: ["The probability is concentrated on one action, the agent is almost deterministic", "The action probabilities are spread out, the agent explores more", "The value function changes strongly between consecutive steps", "The rewards of individual episodes have a large variance"] },
      a: 1,
      e: { sk: "Entropia meria neistotu rozdelenia pravdepodobností. Na začiatku tréningu je vysoká, neskôr klesá.", en: "Entropy measures the uncertainty of the probability distribution. It starts high and falls during training." } },
    { sk: "Aký je rozdiel medzi BFS a A*?",
      en: "What is the difference between BFS and A*?",
      o: { sk: ["A* nájde kratšiu cestu ako BFS, lebo používa heuristiku", "BFS využíva odhad vzdialenosti k cieľu, preto preskúma menej buniek", "Obe garantujú najkratšiu cestu len v mriežke bez prekážok", "Obe nájdu najkratšiu cestu, A* využíva heuristiku a zvyčajne preskúma menej buniek"],
           en: ["A* finds a shorter path than BFS because it uses a heuristic", "BFS uses a distance estimate to the goal, so it searches fewer cells", "Both guarantee the shortest path only on a grid without obstacles", "Both find the shortest path, A* uses a heuristic and usually searches fewer cells"] },
      a: 3,
      e: { sk: "A* je BFS usmerňované odhadom (Manhattanovská vzdialenosť), preto prehľadá menej buniek.", en: "A* is BFS guided by an estimate (Manhattan distance), so it searches fewer cells." } },
    { sk: "Čím sa natrénovaný RL agent líši od BFS pri hľadaní cesty?",
      en: "How does a trained RL agent differ from BFS when finding a path?",
      o: { sk: ["Rozhoduje sa na základe naučenej politiky, preto nemá záruku najkratšej cesty", "Rozhoduje sa na základe odhadu vzdialenosti k cieľu, preto vždy nájde najkratšiu cestu", "Rozhoduje sa na základe prehľadania okolia do hĺbky, preto nájde aj cesty, ktoré BFS nenájde", "Rozhoduje sa na základe zapamätanej mapy z tréningu, preto nezvládne žiadne nové rozloženie prekážok"],
           en: ["It decides using a learned policy, so it has no guarantee of the shortest path", "It decides using a distance estimate to the goal, so it always finds the shortest path", "It decides by searching its surroundings in depth, so it finds paths BFS cannot find", "It decides using a map memorised in training, so it cannot handle any new layout of obstacles"] },
      a: 0,
      e: { sk: "RL agent robí jedno vyhodnotenie siete na krok, ale optimálnosť nie je zaručená.", en: "The RL agent makes one network evaluation per step, but optimality is not guaranteed." } },
    { sk: "Prečo slepý agent potrebuje pamäť (LSTM)?",
      en: "Why does the blind agent need memory (LSTM)?",
      o: { sk: ["Lokálny výhľad je zašumený, pamäť z neho odfiltruje chybné hodnoty", "Sieť s pamäťou má menej parametrov, preto sa učí rýchlejšie", "Rovnaký lokálny výhľad sa vyskytuje na rôznych miestach, pamäť pomáha situácie odlíšiť", "Pamäť uchováva predchádzajúce odmeny, aby agent vedel, koľko už získal"],
           en: ["The local view is noisy, memory filters out the wrong values", "A network with memory has fewer parameters, so it learns faster", "The same local view occurs in many places, memory helps tell the situations apart", "Memory stores the previous rewards so the agent knows how much it has already received"] },
      a: 2,
      e: { sk: "Pri čiastočnom pozorovaní (POMDP) samotný aktuálny vstup nestačí, preto sa používa rekurentná pamäť.", en: "With partial observation (POMDP) the current input alone is not enough, so recurrent memory is used." } },
    { sk: "Prečo je učenie viacerých agentov (MARL) ťažšie než jedného?",
      en: "Why is multi-agent learning (MARL) harder than single-agent learning?",
      o: { sk: ["Priestor akcií je vždy menší, preto sa agent nemá z čoho učiť", "Politiky ostatných agentov sa menia, preto prostredie pre jedného agenta nie je stacionárne", "Počet pozorovaní rastie exponenciálne, preto sa nedajú použiť neurónové siete", "Agenti sa musia učiť sekvenčne, jeden po druhom"],
           en: ["The action space is always smaller, so the agent has nothing to learn from", "The other agents' policies change, so the environment is not stationary for a single agent", "The number of observations grows exponentially, so neural networks cannot be used", "Agents have to learn sequentially, one after another"] },
      a: 1,
      e: { sk: "Tento problém sa nazýva nestacionárnosť prostredia.", en: "This problem is called non-stationarity of the environment." } },
    { sk: "Čo je hra proti sebe (self-play)?",
      en: "What is self-play?",
      o: { sk: ["Agent hrá proti pevnému pravidlovému súperovi, ktorý sa nemení", "Dvaja agenti zdieľajú jednu politiku a majú spoločnú odmenu", "Agent hrá proti náhodnému súperovi a odmeny sa priemerujú", "Súper je kópia vlastnej politiky z minulosti, náročnosť rastie spolu s agentom"],
           en: ["The agent plays against a fixed rule-based opponent that never changes", "Two agents share one policy and have a common reward", "The agent plays against a random opponent and the rewards are averaged", "The opponent is a copy of its own past policy, the difficulty grows with the agent"] },
      a: 3,
      e: { sk: "Súper sa tak zlepšuje spolu s agentom a úloha zostáva primerane ťažká.", en: "The opponent improves together with the agent, so the task stays appropriately hard." } },
    { sk: "V kooperatívnej úlohe dostanú oba agenti spoločnú odmenu. Aký problém z toho vzniká?",
      en: "In a cooperative task both agents get a shared reward. What problem does this create?",
      o: { sk: ["Z celkovej odmeny sa ťažko určí, ktorý agent a ktorá akcia k úspechu prispeli", "Agenti musia hrať rovnakú rolu, preto sa nedokážu špecializovať", "Spoločná odmena je vždy riedka, preto sa učenie nezačne", "Agenti si navzájom prepisujú váhy siete, takže sa politiky zmiešajú"],
           en: ["It is hard to tell from the total reward which agent and which action contributed to success", "Agents must play the same role, so they cannot specialise", "A shared reward is always sparse, so learning never starts", "Agents overwrite each other's network weights, so the policies get mixed"] },
      a: 0,
      e: { sk: "Ide o priraďovanie zásluh (angl. credit assignment). MA-POCA ho rieši centralizovaným kritikom a kontrafaktuálnou výhodou.", en: "This is credit assignment. MA-POCA solves it with a centralized critic and a counterfactual advantage." } },
    { sk: "Čo vyjadruje hodnotenie ELO?",
      en: "What does an ELO rating express?",
      o: { sk: ["Priemernú odmenu agenta za epizódu počas celého tréningu", "Poradie agenta podľa celkového počtu výhier v zápasoch", "Relatívnu silu agenta odhadnutú z výsledkov zápasov proti súperom", "Mieru, s akou sa politika agenta mení medzi aktualizáciami"],
           en: ["The agent's average reward per episode over the whole training", "The agent's rank by the total number of wins in matches", "The agent's relative strength estimated from match results against opponents", "The degree to which the agent's policy changes between updates"] },
      a: 2,
      e: { sk: "Víťazstvo nad silnejším súperom zvýši ELO viac než víťazstvo nad slabším.", en: "Beating a stronger opponent raises ELO more than beating a weaker one." } },
    { sk: "Čo robí v PPO orezávanie (clip) pomeru pravdepodobností s parametrom ε?",
      en: "What does clipping the probability ratio with parameter ε do in PPO?",
      o: { sk: ["Obmedzuje odmenu z jedného kroku na interval [1−ε, 1+ε]", "Zaručuje, že agent vyberie akciu s najvyššou pravdepodobnosťou", "Zdola obmedzuje entropiu politiky, aby agent stále skúmal", "Obmedzuje, ako veľmi sa môže nová politika odchýliť od starej v jednej aktualizácii"],
           en: ["It limits the reward of a single step to the interval [1−ε, 1+ε]", "It guarantees that the agent picks the action with the highest probability", "It bounds the policy entropy from below so the agent keeps exploring", "It limits how far the new policy may deviate from the old one in a single update"] },
      a: 3,
      e: { sk: "Pomer pravdepodobností novej a starej politiky sa orezáva na [1−ε, 1+ε], takže jedna aktualizácia politiku príliš nezmení (v aplikácii ε = 0,2).", en: "The ratio of the new to the old policy probability is clipped to [1−ε, 1+ε], so a single update cannot change the policy too much (ε = 0.2 in the application)." } },
    { sk: "Agent s očakávanou pravdepodobnosťou výhry E = 0,9 vyhrá (W = 1). Ako sa zmení jeho ELO podľa ΔE = K · (W − E)?",
      en: "An agent with an expected win probability E = 0.9 wins (W = 1). How does its ELO change according to ΔE = K · (W − E)?",
      o: { sk: ["Vzrastie o 0,9·K, lebo sa pripočíta pravdepodobnosť výhry", "Vzrastie o 0,1·K, lebo výhra bola veľmi pravdepodobná", "Nezmení sa, lebo výhra bola s vysokou pravdepodobnosťou očakávaná", "Vzrastie o 1,9·K, lebo sa sčíta výsledok aj pravdepodobnosť"],
           en: ["It rises by 0.9·K, because the win probability is added", "It rises by 0.1·K, because the win was very likely", "It does not change, because the win was expected with high probability", "It rises by 1.9·K, because the result and the probability are added"] },
      a: 1,
      e: { sk: "ΔE = K·(1 − 0,9) = 0,1·K. Očakávaná výhra prinesie málo, prekvapivá výhra by priniesla veľa.", en: "ΔE = K·(1 − 0.9) = 0.1·K. An expected win brings little, a surprising win would bring a lot." } }
  ];

  /* ─── Úvodné otázky o účastníkovi (len vo vstupnom kvíze, nehodnotia sa).
         Do Google Formulára sa posiela slovenský text možnosti, aby bol v Tabuľke čitateľný. ─── */
  var PROFILE = [
    { key: "gender", sk: "Pohlavie", en: "Gender",
      o: { sk: ["Žena", "Muž", "Iné", "Nechcem uviesť"], en: ["Female", "Male", "Other", "Prefer not to say"] } },
    { key: "age", sk: "Vek", en: "Age",
      o: { sk: ["do 18", "18–24", "25–34", "35–44", "45–54", "55 a viac", "Nechcem uviesť"], en: ["under 18", "18–24", "25–34", "35–44", "45–54", "55 or more", "Prefer not to say"] } },
    { key: "education", sk: "Najvyššie dosiahnuté vzdelanie", en: "Highest level of education",
      o: { sk: ["Základoškolské", "Stredoškolské bez maturity", "Stredoškolské s maturitou", "Vyššie odborné", "Vysokoškolské, bakalárske", "Vysokoškolské, magisterské alebo inžinierske", "Vysokoškolské, doktorandské", "Nechcem uviesť"],
           en: ["Primary school", "Secondary school without school-leaving exam", "Secondary school with school-leaving exam", "Higher vocational", "University, bachelor's", "University, master's or engineering", "University, doctorate", "Prefer not to say"] } },
    { key: "field", sk: "Oblasť vzdelania", en: "Field of education",
      o: { sk: ["Informatika a IT", "Matematika, fyzika a inžinierstvo", "Prírodné vedy a medicína", "Ekonómia a manažment", "Humanitné, sociálne a právo", "Pedagogika a umenie", "Iná", "Nechcem uviesť"],
           en: ["Computer science and IT", "Mathematics, physics and engineering", "Natural sciences and medicine", "Economics and management", "Humanities, social sciences and law", "Education and arts", "Other", "Prefer not to say"] } },
    { key: "work", sk: "Oblasť aktuálnej práce", en: "Current field of work",
      o: { sk: ["IT (vývoj softvéru, dáta, AI)", "Priemysel a výroba", "Stavebníctvo a architektúra", "Zdravotníctvo a sociálne služby", "Školstvo a veda", "Ekonomika, financie a právo", "Obchod a služby", "Doprava a logistika", "Umenie, médiá a kreatívne odvetvia", "Verejná správa", "Študent", "Nepracujem", "Iná", "Nechcem uviesť"],
           en: ["IT (software development, data, AI)", "Industry and manufacturing", "Construction and architecture", "Healthcare and social services", "Education and science", "Economics, finance and law", "Trade and services", "Transport and logistics", "Arts, media and creative industries", "Public administration", "Student", "Not working", "Other", "Prefer not to say"] } }
  ];

  /* ─── Texty používateľského rozhrania kvízu ─── */
  var U = {
    sk: {
      titlePre: "Vstupný kvíz", titlePost: "Záverečný kvíz", aboutYou: "O tebe (nehodnotí sa)",
      leadPre: "Aplikácia je súčasťou diplomovej práce o posilňovanom učení. Pred jej použitím vyplň krátky kvíz (niekoľko otázok o tebe a 14 vedomostných otázok, asi 8 minút). Zisťujeme, čo už vieš — neznámu odpoveď neháduj, vyber „Neviem“. Po prejdení všetkých záložiek ťa čaká rovnaký kvíz, aby sme zistili, čo ti aplikácia dala.",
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
      titlePre: "Entry quiz", titlePost: "Final quiz", aboutYou: "About you (not scored)",
      leadPre: "This application is part of a diploma thesis on reinforcement learning. Before using it, please complete a short quiz (a few questions about you and 14 knowledge questions, about 8 minutes). We want to know what you already know — do not guess, choose “I don't know”. After you have visited all tabs you will be asked the same quiz again to measure what the application gave you.",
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
        if (CFG.FIELDS[k] && rec[k] !== undefined && rec[k] !== null) body.append(CFG.FIELDS[k], String(rec[k]));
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
    if (draft.phase !== phase) draft = { phase: phase, ans: {}, self: null, use: null, fb: "", prof: {} };
    if (!draft.prof) draft.prof = {};
    var t0 = draft.t0 || Date.now(); draft.t0 = t0; ss(K.draft, draft);

    var html = '<div class="quiz-overlay" role="dialog" aria-modal="true"><div class="quiz-card">' + langBar() +
      '<h2>' + (phase === "pre" ? T_.titlePre : T_.titlePost) + '</h2>' +
      '<p class="lead">' + (phase === "pre" ? T_.leadPre : T_.leadPost) + '</p>' +
      '<p class="quiz-note">' + T_.privacy + '</p>' +
      '<div class="quiz-progress"><i id="qzBar"></i></div><div class="quiz-note" id="qzCount"></div>';

    if (phase === "pre") {
      html += '<div class="quiz-q"><div class="quiz-q-text" style="font-size:1rem">' + T_.aboutYou + '</div></div>';
      PROFILE.forEach(function (pq) {
        html += '<div class="quiz-q"><div class="quiz-q-text">' + esc(pq[LANG]) + '</div>';
        pq.o[LANG].forEach(function (opt, j) {
          html += '<label class="quiz-opt"><input type="radio" name="p_' + pq.key + '" value="' + j + '"' + (String(draft.prof[pq.key]) === String(j) ? " checked" : "") + '><span>' + esc(opt) + '</span></label>';
        });
        html += '</div>';
      });
    }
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
      var d = { phase: phase, ans: {}, self: null, use: null, fb: "", t0: t0, prof: {} };
      PROFILE.forEach(function (pq) { var c = overlay.querySelector('input[name="p_' + pq.key + '"]:checked'); if (c) d.prof[pq.key] = Number(c.value); });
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
      var okProf = phase !== "pre" || PROFILE.every(function (pq) { return d.prof[pq.key] !== undefined; });
      if (Object.keys(d.ans).length < Q.length || d.self === null || !okPost || !okProf) {
        overlay.querySelector("#qzErr").textContent = T_.missing; return;
      }
      var score = 0, ansStr = [];
      Q.forEach(function (q, i) { if (d.ans[i] === LETTERS[q.a]) score++; ansStr.push((i + 1) + ":" + d.ans[i]); });
      var rec = {
        id: pid(), phase: phase === "pre" ? "pred" : "po", lang: LANG, score: score, total: Q.length,
        answers: ansStr.join(";"), selfRating: d.self, usefulness: d.use === null ? "" : d.use,
        duration: Math.round((Date.now() - t0) / 1000), feedback: d.fb || "", timestamp: new Date().toISOString()
      };
      if (phase === "pre") PROFILE.forEach(function (pq) { rec[pq.key] = pq.o.sk[d.prof[pq.key]]; });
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
