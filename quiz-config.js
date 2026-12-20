/* ═══════════════════════════════════════════════════════════════
   Nastavenie kvízu — sem vlož údaje z tvojho Google Formulára.
   Postup je v súbore README_KVIZ.md.

   FORM_URL: adresa končiaca na /formResponse, napr.
     https://docs.google.com/forms/d/e/1FAIpQLSd.../formResponse
   FIELDS: identifikátory otázok ("entry.123456789") v tvojom formulári.

   Kým je FORM_URL prázdny, výsledky sa uložia len v prehliadači účastníka
   a zostanú tam, kým sa FORM_URL nenastaví (pošlú sa pri ďalšej návšteve).
═══════════════════════════════════════════════════════════════ */
window.QUIZ_CONFIG = {
  FORM_URL: "https://docs.google.com/forms/d/e/1FAIpQLSfq7hi_EPlr7K2PV5sa0sbMaKReOzPeQYgfrV6dsa-TQKTWSQ/formResponse",
  FIELDS: {
    id:          "entry.1930784658",   // kód účastníka
    phase:       "entry.302748950",   // pred / po
    lang:        "entry.1819425068",   // sk / en
    score:       "entry.2001645577",   // počet správnych odpovedí
    total:       "entry.1669077526",   // počet otázok
    answers:     "entry.454593009",   // odpovede, napr. 1:b;2:c;3:x ...
    selfRating:  "entry.37624948",   // sebahodnotenie znalostí (1–5)
    usefulness:  "entry.1699907848",   // užitočnosť aplikácie (1–5), len po kvíze
    duration:    "entry.1078666058",   // trvanie v sekundách
    feedback:    "entry.1208296773",   // voľný komentár
    timestamp:   "entry.1598895530",   // čas odoslania (ISO)
    timeApp:     "entry.1799478207",   // aktívny čas v aplikácii v sekundách (do odoslania kvízu)
    timePages:   "entry.1811205010",    // čas po záložkách, napr. training:120;network:45;...
    // Úvodné otázky (posielajú sa len pri vstupnom kvíze) — sem vlož entry.NNN z nových polí formulára.
    // Kým je pole prázdne (""), odpoveď sa neodošle.
    gender:      "entry.1435568332",   // pohlavie
    age:         "entry.997419311",   // vek (interval)
    education:   "entry.1044449465",   // najvyššie vzdelanie
    field:       "entry.82603900",   // oblasť vzdelania
    work:        "entry.1009214282"    // oblasť aktuálnej práce
  },
  VERSION: "2"
};
