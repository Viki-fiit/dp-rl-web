/* ═══════════════════════════════════════════════════════════════
   i18n.js — slovenčina (základ) + angličtina.

   Zdrojový jazyk stránky je slovenský. Pri zapnutej angličtine sa:
     • texty v DOM (aj tie, čo JavaScript dopĺňa neskôr) prekladajú
       podľa slovníka I18N_EN (kľúč = slovenský text),
     • texty vykreslené do canvasu (fillText) a názvy v grafoch
       prekladajú cez funkciu T().
   Jazyk sa ukladá do localStorage; prepnutie stránku načíta znova.
   Netranslated text zostane po slovensky (nič sa nerozbije).
═══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  var stored = null;
  try { stored = localStorage.getItem("rl_lang"); } catch (e) {}
  var q = new URLSearchParams(location.search).get("lang");
  var LANG = (q === "en" || q === "sk") ? q : (stored === "en" || stored === "sk" ? stored : "sk");
  window.LANG = LANG;
  document.documentElement.lang = LANG;

  var DICT = window.I18N_EN || {};
  var RULES = window.I18N_RULES || [];     // [ [RegExp, function(match...) -> string], ... ]
  var norm = function (s) { return s.replace(/\s+/g, " ").trim(); };

  function translate(sk) {
    if (LANG === "sk" || !sk) return sk;
    var core = norm(sk);
    if (!core) return sk;
    var out = DICT[core];
    if (out === undefined) {
      for (var i = 0; i < RULES.length; i++) {
        var m = core.match(RULES[i][0]);
        if (m) { out = RULES[i][1].apply(null, m); break; }
      }
    }
    if (out === undefined) return sk;
    var lead = sk.match(/^\s*/)[0], trail = sk.match(/\s*$/)[0];
    return lead + out + trail;
  }
  window.T = translate;

  window.setLang = function (l) {
    try { localStorage.setItem("rl_lang", l); } catch (e) {}
    var u = new URL(location.href); u.searchParams.delete("lang"); location.href = u.toString();
  };

  /* ── Canvas text ── */
  if (LANG === "en" && window.CanvasRenderingContext2D) {
    ["fillText", "strokeText"].forEach(function (fn) {
      var orig = CanvasRenderingContext2D.prototype[fn];
      CanvasRenderingContext2D.prototype[fn] = function (text) {
        var a = Array.prototype.slice.call(arguments);
        if (typeof text === "string") a[0] = translate(text);
        return orig.apply(this, a);
      };
    });
  }

  /* ── DOM ── */
  var ATTRS = ["title", "placeholder", "aria-label", "alt"];
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 0 };
  var ownWrite = new WeakMap();

  function doText(node) {
    var v = node.nodeValue;
    if (!v || !v.trim()) return;
    if (ownWrite.get(node) === v) return;           // už preložené
    var t = translate(v);
    if (t !== v) { ownWrite.set(node, t); node.nodeValue = t; }
  }
  function doAttrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute && el.getAttribute(ATTRS[i]);
      if (v) { var t = translate(v); if (t !== v) el.setAttribute(ATTRS[i], t); }
    }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { if (!root.parentNode || !SKIP[root.parentNode.nodeName]) doText(root); return; }
    if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
    if (root.closest && root.closest(".quiz-overlay")) return;  // kvíz si jazyk rieši sám
    doAttrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
    var n = w.nextNode();
    while (n) {
      if (n.nodeType === 3) { if (!SKIP[n.parentNode.nodeName] && !(n.parentNode.closest && n.parentNode.closest(".quiz-overlay"))) doText(n); }
      else if (!SKIP[n.nodeName]) doAttrs(n);
      n = w.nextNode();
    }
  }

  function start() {
    // tlačidlá prepínača v hlavičke
    document.querySelectorAll(".header-meta .lang-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.lang === LANG);
      b.addEventListener("click", function () { if (b.dataset.lang !== LANG) window.setLang(b.dataset.lang); });
    });
    if (LANG !== "en") return;
    document.title = translate(document.title);
    walk(document.body);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === "characterData") { if (m.target.parentNode) doText(m.target); }
        else if (m.type === "attributes") { doAttrs(m.target); }
        else m.addedNodes.forEach(function (n) { walk(n); });
      });
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
