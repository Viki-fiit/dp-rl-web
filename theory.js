/* Odkazy „Ďalej →“ v teórii: prepnú na danú záložku */
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("a.goto");
  if (!a) return;
  e.preventDefault();
  var tab = document.querySelector('.page-tab[data-page="' + a.dataset.goto + '"]');
  if (tab) { tab.click(); window.scrollTo({ top: 0, behavior: "smooth" }); }
});
