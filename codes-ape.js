// Repère les codes APE de la NAF rév. 2 dans un texte et propose ceux de la NAF 2025 (table Insee, naf2025.json).
(function (g) {
  var RE = /(^|[^\w.])(\d\d)(\.?)( ?)(\d\d)( ?)([A-Za-z])(?!\w)/g;
  function analyser(texte, T) {
    var neufs = {}, a, i;
    for (a in T) for (i = 0; i < T[a][1].length; i++) neufs[T[a][1][i][0]] = T[a][1][i][1];
    var vus = {}, ordre = [], dejaNeufs = {}, n = 0;
    var corrige = texte.replace(RE, function (tout, av, x, pt, e1, y, e2, l) {
      if (e1 && !pt) return tout; // « 62 01Z » : trop ambigu
      var c = x + "." + y + l.toUpperCase();
      if (neufs[c]) { dejaNeufs[c] = 1; return tout; }
      if (!T[c]) return tout;
      n++;
      if (!vus[c]) { vus[c] = 0; ordre.push(c); }
      vus[c]++;
      if (T[c][1].length !== 1) return tout;
      var z = T[c][1][0][0];
      return av + z.slice(0, 2) + pt + e1 + z.slice(3, 5) + e2 + (l === l.toLowerCase() ? z[5].toLowerCase() : z[5]);
    });
    return {
      total: n, neufs: Object.keys(dejaNeufs), corrige: corrige,
      codes: ordre.map(function (c) { return { code: c, fois: vus[c], libelle: T[c][0], vers: T[c][1] }; })
    };
  }
  function csv(r) {
    var q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; };
    var L = [["Ancien code", "Ancien libellé", "Fois", "Nouveau code", "Nouveau libellé", "Cas"]];
    r.codes.forEach(function (c) {
      c.vers.forEach(function (v) { L.push([c.code, c.libelle, c.fois, v[0], v[1], c.vers.length === 1 ? "remplacement direct" : "à choisir parmi " + c.vers.length]); });
    });
    return "\ufeff" + L.map(function (l) { return l.map(q).join(";"); }).join("\r\n");
  }
  if (typeof module !== "undefined") module.exports = { analyser: analyser, csv: csv };
  else g.CodesAPE = { analyser: analyser, csv: csv };
})(this);
