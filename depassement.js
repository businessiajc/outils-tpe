/* Dépassement des plafonds micro et des seuils de franchise de TVA, année par année.
   Règles : service-public.fr F32353 (vérifiée le 21/02/2026) et F21746 (vérifiée le 01/01/2026), lues le 04/12/2026.
   Plafonds micro 2026-2028 : impots.gouv.fr. Seuils de TVA 2027 et 2028 : ceux de 2026 repris par hypothèse. */
(function (root) {
  var P = { v: 203100, s: 83600 };                       // plafonds micro 2026 à 2028
  var T = { v: [85000, 93500], s: [37500, 41250] };      // franchise TVA : seuil, seuil majoré
  function bissextile(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function joursAn(y) { return bissextile(y) ? 366 : 365; }
  // jours d'existence l'année de création, 1er jour et 31/12 compris (F32353 : créée le 31/01/2026 -> 335 jours)
  function joursExistence(iso) {
    var p = iso.split('-').map(Number), y = p[0];
    var debut = Date.UTC(y, p[1] - 1, p[2]), fin = Date.UTC(y, 11, 31);
    return Math.round((fin - debut) / 86400000) + 1;
  }
  // act : 'v' ou 's' ; ca : {2025: x, 2026: y, 2027: z} (absent = inconnu) ; creation : 'AAAA-MM-JJ' ou null (avant 2025)
  function calcule(act, ca, creation) {
    var C = creation ? Number(creation.slice(0, 4)) : 0;
    var jC = creation ? joursExistence(creation) : 0;
    function connu(y) { return y >= C && typeof ca[y] === 'number' && isFinite(ca[y]); }
    function plafondMicro(y) { return y === C ? Math.round(P[act] * jC / 365) : P[act]; }
    function depasseMicro(y) {
      if (C && y < C) return false;          // l'entreprise n'existait pas
      if (!connu(y)) return null;
      return ca[y] > plafondMicro(y);
    }
    function caAnnuel(y) { return y === C ? ca[y] * joursAn(y) / jC : ca[y]; }
    var out = { micro: {}, tva: {}, plafond: {}, caAnnuel: {} };
    [2025, 2026, 2027].forEach(function (y) {
      if (y === C) { out.plafond[y] = plafondMicro(y); if (connu(y)) out.caAnnuel[y] = Math.round(caAnnuel(y)); }
    });
    // Micro au 1er janvier N : perdue si dépassement en N-1 ET en N-2 ; automatique l'année de création et la suivante
    [2027, 2028].forEach(function (n) {
      if (C && n <= C + 1) { out.micro[n] = { etat: 'oui', motif: 'creation' }; return; }
      var a = depasseMicro(n - 2), b = depasseMicro(n - 1);
      if (a === false || b === false) out.micro[n] = { etat: 'oui', motif: a === false && b === false ? 'sous' : 'un-seul' };
      else if (a === true && b === true) out.micro[n] = { etat: 'non', motif: 'deux-ans' };
      else out.micro[n] = { etat: 'inconnu' };
    });
    // retour en micro après une sortie : non décrit sur F32353, on ne conclut pas
    if (out.micro[2027].etat === 'non' && out.micro[2028].etat === 'oui') out.micro[2028] = { etat: 'inconnu', motif: 'apres-sortie' };
    // TVA : franchise au 1er janvier N si CA N-1 (annualisé l'année de création) <= seuil ; perdue en cours d'année N au-delà du seuil majoré
    [2026, 2027, 2028].forEach(function (n) {
      var r = {};
      if (C && n < C) { out.tva[n] = { debut: 'sans-objet' }; return; }
      if (C && n === C) r.debut = 'oui';
      else if (C && n - 1 < C) r.debut = 'oui';
      else if (!connu(n - 1)) r.debut = 'inconnu';
      else r.debut = caAnnuel(n - 1) > T[act][0] ? 'non' : 'oui';
      if (r.debut === 'oui') {
        if (n === C) r.enCours = 'creation';
        else if (!connu(n)) r.enCours = 'inconnu';
        else if (ca[n] > T[act][1]) r.enCours = 'perdue';
        else if (ca[n] > T[act][0]) r.enCours = 'fin-annee';
        else r.enCours = 'garde';
      }
      out.tva[n] = r;
    });
    return out;
  }
  var api = { calcule: calcule, joursExistence: joursExistence, P: P, T: T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Depassement = api;
})(this);
