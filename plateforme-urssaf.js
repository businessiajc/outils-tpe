/* Fichiers mensuels « Plateforme numérique » de l'Urssaf : identification (DPID), déclaration principale (DPDE) et régularisation (DPRE).
   Écrit d'après les contrats d'interface publiés par l'Urssaf (Identification V2026-3, Déclaration V2026-3) et leurs annexes XSD,
   et la fiche pratique 08 pour la régularisation.
   Tout se passe dans le navigateur : aucune donnée n'est envoyée. Sans dépendance. Fonctionne aussi sous Node (tests). */
(function (root) {
  "use strict";

  var NATURES = {
    NA01: "VTC, chauffeur", NA02: "Livraison", NA03: "Location meublée, cas général", NA04: "Meublé de tourisme classé",
    NA05: "Location de biens", NA06: "Vente de biens et assimilé", NA07: "Prestation artisanale ou commerciale",
    NA08: "Prestation libérale", NA09: "Restaurateur", NA10: "Chambres d'hôtes"
  };
  var LETTRES = "a-zA-ZàáâäãåçèéêëìíîïòóôöõñùúûüýÿÀÁÂÄÃÅÇÈÉÊËÌÍÎÏÒÓÔÖÕÑÙÚÛÜÝ";
  var PERIODE = /^20\d{2}-(0[1-9]|1[0-2])$/;

  /* ---------- CSV ---------- */
  function lireCSV(texte) {
    texte = String(texte).replace(/^\uFEFF/, "");
    var tete = texte.split(/\r?\n/, 1)[0], sep = ";", max = -1;
    [";", "\t", ","].forEach(function (s) { var n = tete.split(s).length; if (n > max) { max = n; sep = s; } });
    var lignes = [], l = [], c = "", g = false;
    for (var i = 0; i < texte.length; i++) {
      var x = texte[i];
      if (g) {
        if (x === '"') { if (texte[i + 1] === '"') { c += '"'; i++; } else g = false; } else c += x;
      } else if (x === '"' && c.trim() === "") { g = true; c = ""; }
      else if (x === sep) { l.push(c); c = ""; }
      else if (x === "\n" || x === "\r") { if (x === "\r" && texte[i + 1] === "\n") i++; l.push(c); lignes.push(l); l = []; c = ""; }
      else c += x;
    }
    if (c !== "" || l.length) { l.push(c); lignes.push(l); }
    if (g) throw new Error("Un guillemet ouvert n'est jamais refermé dans le tableau.");
    lignes = lignes.filter(function (r) { return r.some(function (v) { return v.trim() !== ""; }); });
    return { entetes: (lignes.shift() || []).map(function (v) { return v.trim(); }), lignes: lignes };
  }

  var ALIAS = {
    siret: ["siret", "siren", "siretousiren", "sirenousiret", "in", "numerosiret", "nsiret"],
    nom: ["nom", "nomdefamille", "lastname", "raisonsociale", "denomination", "denominationsociale"],
    prenom: ["prenom", "prenoms", "firstname"],
    naissance: ["datedenaissance", "datenaissance", "naissance", "birthdate"],
    lieu: ["lieudenaissance", "lieunaissance", "villedenaissance", "placeofbirth"],
    ref: ["reference", "ref", "id", "identifiant", "userrefid", "iduser", "idutilisateur"],
    adresse1: ["adresse", "adresse1", "rue", "voie", "street1"],
    adresse2: ["adresse2", "complement", "complementadresse", "street2"],
    cp: ["codepostal", "cp", "postalcode"],
    ville: ["ville", "city", "commune"],
    pays: ["pays", "country"],
    email: ["email", "mail", "courriel", "emailaddress", "adressecourriel", "adresseemail"],
    tel: ["telephone", "tel", "phonenumber", "mobile", "portable"],
    nature: ["nature", "code", "codenature", "natureactivite", "codeactivite", "activite"],
    ca: ["ca", "chiffredaffaires", "chiffreaffaires", "turnover", "montant", "montantca"],
    preleve: ["preleve", "montantpreleve", "contributionamount", "cotisation", "cotisations"],
    tva: ["numerotva", "ntva", "tva", "tvaintracommunautaire", "vatidentificationnumber"],
    mois: ["mois", "moisdeprelevement", "moisprelevement", "moisconcerne", "periode", "reportingperiod"],
    cacorrige: ["cacorrige", "chiffredaffairescorrige", "nouveauca", "carectifie", "chiffredaffairesrectifie"],
    complement: ["complementpreleve", "complementdeprelevement", "complementprelevement", "complementdecotisations", "complementcotisations"],
    horstva: ["horstva", "indicateurtva", "tvadeduite", "vatdeductedfromsalesindicator"]
  };
  function cle(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function colonnes(entetes) {
    var r = {};
    entetes.forEach(function (e, i) {
      var k = cle(e);
      Object.keys(ALIAS).forEach(function (a) { if (r[a] === undefined && ALIAS[a].indexOf(k) >= 0) r[a] = i; });
    });
    return r;
  }
  function objets(csv) {
    var c = colonnes(csv.entetes);
    return { colonnes: c, lignes: csv.lignes.map(function (l, i) {
      var o = { ligne: i + 2 };
      Object.keys(c).forEach(function (k) { o[k] = (l[c[k]] || "").trim(); });
      return o;
    }) };
  }

  /* ---------- contrôles ---------- */
  function luhn(s) {
    var t = 0;
    for (var i = 0; i < s.length; i++) { var n = +s[s.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } t += n; }
    return t % 10 === 0;
  }
  /* Renvoie {val} ou {err}. Un SIRET douteux est ramené au SIREN, que l'Urssaf accepte à défaut. */
  function controleIN(brut) {
    if (!brut) return { err: ["PNRA_S001", "SIREN ou SIRET absent"] };
    if (/^\d([.,]\d+)?E\+?\d+$/i.test(brut)) return { err: ["PNRA_S002", "numéro abîmé par le tableur (« " + brut + " ») : mettre la colonne au format Texte et ressaisir"] };
    var s = brut.replace(/[\s.\u00a0\u202f-]/g, "");
    if (!/^\d+$/.test(s)) return { err: ["PNRA_S002", "SIREN ou SIRET non numérique : « " + brut + " »"] };
    if (s.length !== 9 && s.length !== 14) return { err: ["PNRA_S003", s.length + " chiffres au lieu de 9 ou 14 : « " + brut + " » (un zéro en tête a pu être perdu)"] };
    if (!luhn(s.slice(0, 9))) return { err: ["PNRA_S003", "SIREN invalide (clé de contrôle) : « " + brut + " »"] };
    if (s.length === 14 && !luhn(s) && s.slice(0, 9) !== "356000000") return { val: s.slice(0, 9), note: "clé du SIRET fausse : seul le SIREN est transmis" };
    return { val: s };
  }
  function plat(s) { return String(s || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/\s+/g, " ").trim(); }
  function alpha(s) {
    var p = plat(s).normalize("NFC").replace(/[’ʼ`´]/g, "'").replace(/[‐‑–—]/g, "-").replace(/œ/g, "oe").replace(/Œ/g, "OE").replace(/æ/g, "ae").replace(/Æ/g, "AE");
    var r = p.replace(new RegExp("[^" + LETTRES + "\\s'-]", "g"), " ").replace(/\s+/g, " ").trim();
    if (!new RegExp("[" + LETTRES + "]").test(r)) r = "";
    return { val: r, change: r !== p };
  }
  function dateISO(s) {
    s = plat(s); var m;
    if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/))) s = m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    var d = new Date(s + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === s ? s : "";
  }
  function telephone(s) {
    var p = plat(s).replace(/^(\+|00)33\s*(\(0\))?/, "0").replace(/[\s.\-()]/g, "");
    if (/^[1-9]\d{8}$/.test(p)) p = "0" + p; // zéro de tête perdu par le tableur
    return /^\d{10}$/.test(p) ? p : "";
  }
  function reference(s) { return plat(s).replace(/;/g, ",").slice(0, 88); }

  /* Champs communs aux deux fichiers. signale(code, texte) reçoit chaque remarque. */
  function identite(o, signale) {
    var r = {}, a;
    if (o.nom) { a = alpha(o.nom); r.nom = a.val; if (a.change) signale("RT53", "nom « " + o.nom + " » transmis « " + (a.val || "(vide)") + " » : un caractère interdit ferait rejeter tout le fichier"); }
    if (!r.nom) signale("RT41", "nom absent");
    if (o.prenom) { a = alpha(o.prenom); r.prenom = a.val; if (a.change) signale("XSD", "prénom « " + o.prenom + " » transmis « " + (a.val || "(vide)") + " »"); }
    if (!r.prenom) signale("RT42", "prénom absent");
    if (o.naissance) {
      r.naissance = dateISO(o.naissance);
      if (!r.naissance) signale("RT43", "date de naissance illisible, non transmise : « " + o.naissance + " »");
      else if (r.naissance > new Date().toISOString().slice(0, 10)) { signale("RT55", "date de naissance dans le futur, non transmise"); r.naissance = ""; }
    }
    if (o.lieu) { a = alpha(o.lieu); r.lieu = a.val; if (a.change) signale("RT59", "lieu de naissance « " + o.lieu + " » transmis « " + (a.val || "(vide)") + " »"); }
    if (o.ref) { r.ref = reference(o.ref); if (r.ref !== o.ref) signale("XSD", "référence modifiée (point-virgule ou plus de 88 caractères)"); }
    ["adresse1", "adresse2", "cp", "ville", "pays"].forEach(function (k) { r[k] = plat(o[k]); });
    if (/^\d{4}$/.test(r.cp) && (!r.pays || /^france$/i.test(r.pays))) { r.cp = "0" + r.cp; signale("INFO", "code postal complété : " + r.cp); }
    if (o.email) { r.email = plat(o.email); if (!/^\S+@\S+\.\S+$/.test(r.email)) { signale("RT47", "courriel invalide, non transmis : « " + o.email + " »"); r.email = ""; } }
    if (o.tel) { r.tel = telephone(o.tel); if (!r.tel) signale("RT52", "téléphone hors format (10 chiffres), non transmis : « " + o.tel + " »"); }
    if (!(r.adresse1 || r.adresse2 || r.cp || r.ville || r.pays || r.email || r.tel)) signale("RT56", "aucune coordonnée de contact");
    return r;
  }

  /* ---------- XML ---------- */
  function ech(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function bal(n, v) { return v === undefined || v === null || v === "" ? "" : "<" + n + ">" + ech(v) + "</" + n + ">"; }
  function xmlIdentite(u) {
    var ad = bal("Street1", u.adresse1) + bal("Street2", u.adresse2) + bal("PostalCode", u.cp) + bal("City", u.ville) + bal("Country", u.pays);
    return bal("IN", u.IN) + bal("LastName", u.nom) + bal("FirstName", u.prenom) + bal("BirthDate", u.naissance) + bal("PlaceOfBirth", u.lieu) + bal("UserRefId", u.ref) +
      "<ContactDetails>" + (ad && "<PostalAddress>" + ad + "</PostalAddress>") + bal("EmailAddress", u.email) + bal("PhoneNumber", u.tel) + "</ContactDetails>";
  }
  function verifierTete(t) {
    if (!/^\d{7}$/.test(t.plateforme || "")) throw new Error("L'identifiant de plateforme fourni par l'Urssaf compte 7 chiffres.");
    if (!PERIODE.test(t.periode || "")) throw new Error("Le mois de prélèvement doit être au format AAAA-MM.");
    if (!/^\d{3}$/.test(t.sequence || "") || t.sequence === "000") throw new Error("Le numéro de séquence compte 3 chiffres, à partir de 001.");
  }

  /* ---------- 1. identification ---------- */
  function identification(lignes, t) {
    verifierTete(t);
    var type = t.reel ? "DPID" : "DPIDSB", sig = [], vus = {}, us = [];
    lignes.forEach(function (o) {
      var s = function (c, m) { sig.push({ ligne: o.ligne, code: /^RT/.test(c) ? "PNID_" + c : c, texte: m, bloque: false }); };
      var k = controleIN(o.siret);
      if (k.err) { sig.push({ ligne: o.ligne, code: k.err[0], texte: k.err[1], bloque: true }); return; }
      if (k.note) s("INFO", k.note);
      if (vus[k.val]) { sig.push({ ligne: o.ligne, code: "DOUBLON", texte: k.val + " déjà présent ligne " + vus[k.val] + " : ligne ignorée", bloque: true }); return; }
      vus[k.val] = o.ligne;
      var u = identite(o, s); u.IN = k.val; us.push(u);
    });
    if (!us.length) throw new Error("Aucun utilisateur exploitable dans ce tableau.");
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n<DPID_UCN xmlns="urn:UCN:ties:dpid" version="1.0">\n<MessageSpec>' +
      bal("MessageType", type) + bal("PlatformId", t.plateforme) + bal("ReportingPeriod", t.periode) + bal("MessageRefId", reference(t.ref)) + "</MessageSpec>\n<DPIDBody>\n" +
      us.map(function (u) { return "<EntityUserIdentification>" + xmlIdentite(u) + "</EntityUserIdentification>\n"; }).join("") + "</DPIDBody>\n</DPID_UCN>\n";
    return { nom: type + "_" + t.plateforme + "_" + t.periode + "_" + t.sequence + ".xml", xml: xml, signalements: sig, utilisateurs: us.length };
  }

  /* ---------- 2. fichier retour : utilisateurs à prélever ---------- */
  function lireTaux(xml) {
    var x = String(xml).replace(/<!--[\s\S]*?-->/g, "").replace(/(<\/?)[\w.-]+:/g, "$1");
    if (!/<DPRA_UCN[\s>]/.test(x)) throw new Error("Ce n'est pas le « fichier des utilisateurs à prélever » (élément DPRA_UCN absent).");
    var v = function (b, n) { var m = b.match(new RegExp("<" + n + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + n + ">")); return m ? m[1].trim().replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&") : ""; };
    var tete = v(x, "MessageSpec"), taux = {}, liste = [];
    (x.match(/<EntityUserRate[\s>][\s\S]*?<\/EntityUserRate>/g) || []).forEach(function (b) {
      var u = { IN: v(b, "IN"), nom: v(b, "LastName"), prenom: v(b, "FirstName"), ref: v(b, "UserRefId"), taux: {} };
      (b.match(/<Rate[\s>][\s\S]*?<\/Rate>/g) || []).forEach(function (r) {
        var c = v(r, "Code"), val = v(r, "Value").replace(/\s/g, "");
        if (!/^\d{1,2}(\.\d{1,3})?$/.test(val)) throw new Error("Taux illisible pour " + u.IN + " : « " + val + " »");
        u.taux[c] = val;
      });
      var s = u.IN.slice(0, 9); taux[s] = Object.assign(taux[s] || {}, u.taux); liste.push(u);
    });
    return { periode: v(tete, "ReportingPeriod"), plateforme: v(tete, "PlatformId"), bacASable: v(tete, "MessageType") === "DPRASB", taux: taux, liste: liste };
  }

  /* Le fichier retour doit concerner la même plateforme, le même mois et le même environnement que la déclaration. */
  function verifierRetour(r, t) {
    if (r.plateforme && r.plateforme !== t.plateforme) throw new Error("Le fichier retour concerne la plateforme " + r.plateforme + ", pas " + t.plateforme + ".");
    if (r.periode && r.periode !== t.periode) throw new Error("Le fichier retour donne les taux de " + r.periode + ", pas de " + t.periode + ".");
    if (r.bacASable && t.reel) throw new Error("Ce fichier retour vient du bac à sable : ses taux sont fictifs, ils ne peuvent pas servir à une déclaration réelle.");
  }

  /* ---------- montants, en centimes entiers ---------- */
  function centimes(s) {
    s = String(s || "").replace(/[\s\u00a0\u202f€]/g, "");
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return null; // 1,234 ou 1,234.50 : ambigu, on refuse
    var m = s.match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
    if (!m) return null;
    var n = BigInt(m[2]) * 100n + BigInt((m[3] || "0").padEnd(2, "0"));
    return m[1] ? -n : n;
  }
  function euros(c) { var neg = c < 0n; if (neg) c = -c; return (neg ? "-" : "") + (c / 100n) + "." + String(c % 100n).padStart(2, "0"); }
  /* Arrondi au centime le plus proche, demi-centime vers le haut (23,505 donne 23,51 ; 23,504 donne 23,50). */
  function cotisation(caCentimes, taux) {
    var p = String(taux).split("."), t = BigInt(p[0]) * 1000n + BigInt((p[1] || "0").padEnd(3, "0")), n = caCentimes * t;
    return n >= 0n ? (n + 50000n) / 100000n : -((-n + 50000n) / 100000n);
  }

  /* ---------- 3. déclaration principale ---------- */
  function declaration(lignes, t, taux) {
    verifierTete(t);
    var type = t.reel ? "DPDE" : "DPDESB", sig = [], sirets = {}, g = {}, ordre = [];
    lignes.forEach(function (o) {
      var refus = function (c, m) { sig.push({ ligne: o.ligne, code: c, texte: m, bloque: true }); };
      var info = function (c, m) { sig.push({ ligne: o.ligne, code: /^RT/.test(c) ? "PNDE_" + c : c, texte: m, bloque: false }); };
      var k = controleIN(o.siret);
      if (k.err) return refus(k.err[0], k.err[1]);
      var siren = k.val.slice(0, 9), code = plat(o.nature).toUpperCase();
      if (!NATURES[code]) return refus("PNDE_SD001", "nature d'activité inconnue : « " + (o.nature || "") + " » (attendu NA01 à NA10)");
      var ca = centimes(o.ca);
      if (ca === null) return refus("MONTANT", "chiffre d'affaires illisible : « " + (o.ca || "") + " »");
      if (ca < 0n) return refus("MONTANT", "montant négatif (" + euros(ca) + " €) : si la vente annulée n'a pas encore été déclarée, retirez-la du tableau ; si elle l'a été, passez par la régularisation (étape 3)");
      if (ca === 0n) return refus("CA", "chiffre d'affaires nul, non déclaré (l'Urssaf n'attend que les montants positifs)");
      var tx = ((taux || {})[siren] || {})[code], pre;
      if (o.preleve) {
        pre = centimes(o.preleve);
        if (pre === null) return refus("MONTANT", "montant prélevé illisible : « " + o.preleve + " »");
        if (tx !== undefined && pre !== cotisation(ca, tx)) info("PNDE_SD004", "prélevé " + euros(pre) + " € alors que " + tx + " % de " + euros(ca) + " € donne " + euros(cotisation(ca, tx)) + " €");
      } else if (tx === undefined) {
        return refus("TAUX", siren + " / " + code + " : ni montant prélevé dans le tableau, ni taux dans le fichier retour de l'Urssaf. Un vendeur absent de ce fichier ne doit pas être prélevé.");
      } else pre = cotisation(ca, tx);
      var cl = siren + "|" + code, e = g[cl];
      if (!e) { e = g[cl] = { siren: siren, code: code, ca: 0n, pre: 0n, n: 0, id: identite(o, info), tva: "", ind: "", ligne: o.ligne }; ordre.push(cl); }
      (sirets[siren] = sirets[siren] || {})[k.val] = 1;
      e.ca += ca; e.pre += pre; e.n++;
      var tva = plat(o.tva).replace(/[\s.]/g, "").toUpperCase(), ind = cle(o.horstva || "");
      ind = /^(1|oui|vrai|true|o|yes)$/.test(ind) ? "1" : /^(0|non|faux|false|n|no)$/.test(ind) ? "0" : ind ? "?" : "";
      if (ind === "?") return info("PNDE_SD007", "indicateur TVA illisible : « " + o.horstva + " » (attendu 0 ou 1)");
      if (tva) { if (e.tva && e.tva !== tva) info("PNDE_SU006", "deux numéros de TVA différents pour " + siren); e.tva = e.tva || tva; }
      if (ind) { if (e.ind && e.ind !== ind) info("TVA", "indicateur TVA contradictoire pour " + siren + " / " + code + " : le premier est gardé"); e.ind = e.ind || ind; }
    });
    var total = 0n, totalCA = 0n, decl = [];
    ordre.forEach(function (cl) {
      var e = g[cl], r = function (c, m) { sig.push({ ligne: e.ligne, code: c, texte: e.siren + " / " + e.code + " : " + m, bloque: true }); };
      if (e.pre < 0n) return r("MONTANT", "montant prélevé négatif");
      if (e.pre > e.ca) return r("PNDE_SD002", "montant prélevé supérieur au chiffre d'affaires");
      if (e.tva && !e.ind) return r("PNDE_SD007", "numéro de TVA sans indicateur « hors TVA » (0 ou 1)");
      if (e.ind && !e.tva) return r("PNDE_SD006", "indicateur « hors TVA » sans numéro de TVA");
      var s = Object.keys(sirets[e.siren]);
      e.id.IN = s.length === 1 ? s[0] : e.siren;
      total += e.pre; totalCA += e.ca; decl.push(e);
    });
    if (!decl.length) throw new Error("Aucune déclaration exploitable dans ce tableau. " + sig.filter(function (x) { return x.bloque; }).slice(0, 1).map(function (x) { return "Première cause, ligne " + x.ligne + " : " + x.texte; }).join(""));
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n<DPDE_UCN xmlns="urn:UCN:ties:dpde" version="1.0">\n<MessageSpec>' +
      bal("MessageType", type) + bal("PlatformId", t.plateforme) + bal("RefDate", t.periode) + bal("SequenceNumber", t.sequence) + bal("MessageRefId", reference(t.ref)) + "</MessageSpec>\n<DPDEBody>\n" +
      decl.map(function (e) {
        return "<EntityUserDeclaration>" + xmlIdentite(e.id) + "<Activity>" + bal("Code", e.code) + bal("Turnover", euros(e.ca)) + bal("ContributionAmount", euros(e.pre)) +
          bal("VATIdentificationNumber", e.tva) + bal("VATDeductedFromSalesIndicator", e.ind) + "</Activity></EntityUserDeclaration>\n";
      }).join("") + "</DPDEBody>\n</DPDE_UCN>\n";
    return { nom: type + "_" + t.plateforme + "_" + t.periode + "_" + t.sequence + ".xml", xml: xml, signalements: sig, declarations: decl.length,
      utilisateurs: Object.keys(decl.reduce(function (a, e) { a[e.siren] = 1; return a; }, {})).length, total: euros(total), totalCA: euros(totalCA) };
  }

  /* ---------- 4. régularisation (DPRE) ----------
     Même racine DPDE_UCN que la déclaration (annexe 4). t.periode = mois de création du fichier ; le mois corrigé est sur chaque ligne.
     Le CA remplace l'ancien total du mois, le prélèvement est un complément. Aucun montant négatif n'est admis par le schéma. */
  var MOISFR = ["jan", "fev", "mar", "avr", "mai", "juin", "juil", "aou", "sep", "oct", "nov", "dec"];
  function lireMois(s) {
    var m, r; s = plat(s);
    if ((m = s.match(/^(\d{4})[-\/](\d{1,2})$/))) r = m[1] + "-" + m[2].padStart(2, "0");
    else if ((m = s.match(/^(?:0?1\/)?(\d{1,2})[-\/](\d{4})$/))) r = m[2] + "-" + m[1].padStart(2, "0");
    else if ((m = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/^([a-z]{3,9})\.?[- ](\d{2}|\d{4})$/))) { // « janv-27 », écrit par le tableur
      var i = MOISFR.findIndex(function (x) { return m[1].indexOf(x) === 0; });
      r = i < 0 ? "" : (m[2].length === 2 ? "20" : "") + m[2] + "-" + String(i + 1).padStart(2, "0");
    }
    return PERIODE.test(r || "") ? r : "";
  }
  function regularisation(tableau, t) {
    verifierTete(t);
    var c = tableau.colonnes, sig = [], vus = {}, decl = [], total = 0n;
    if (c.cacorrige === undefined && c.complement === undefined) throw new Error("Il faut une colonne « CA corrigé » ou une colonne « complément prélevé ». Une colonne « CA » seule ne dit pas si le montant est l'ancien ou le nouveau.");
    var prets = tableau.lignes.map(function (o) {
      var k = controleIN(o.siret), x = { o: o, k: k, code: plat(o.nature).toUpperCase(), mois: lireMois(o.mois) };
      if (!k.err) { x.cl = k.val.slice(0, 9) + "|" + x.code + "|" + x.mois; vus[x.cl] = (vus[x.cl] || []).concat(o.ligne); }
      return x;
    });
    prets.forEach(function (x) {
      var o = x.o, refus = function (co, m) { sig.push({ ligne: o.ligne, code: co, texte: m, bloque: true }); };
      var info = function (co, m) { sig.push({ ligne: o.ligne, code: /^RT/.test(co) ? "PNRE_" + co : co, texte: m, bloque: false }); };
      if (x.k.err) return refus(x.k.err[0], x.k.err[1]);
      if (!NATURES[x.code]) return refus("PNRE_SD001", "nature d'activité inconnue : « " + (o.nature || "") + " » (attendu NA01 à NA10)");
      if (!x.mois) return refus("MOIS", "mois corrigé illisible : « " + (o.mois || "") + " » (attendu AAAA-MM)");
      if (x.mois >= t.periode) return refus("PNRE_RF02", "le mois corrigé (" + x.mois + ") doit précéder le mois de création du fichier (" + t.periode + ")");
      if (x.mois < "2026-10") return refus("PNRE_RF02", "le dispositif n'existait pas en " + x.mois);
      if (vus[x.cl].length > 1) return refus("PNRE_SU004", "même vendeur, même activité et même mois aux lignes " + vus[x.cl].join(", ") + " : mettez une seule ligne avec le nouveau total du mois");
      if (/^-?\d+([.,]\d{1,2})?$/.test(o.adresse2 || "")) return refus("COLONNE", "la colonne « complément » est lue comme un complément d'adresse : renommez-la « complément prélevé »");
      var ca = null, co = null;
      if (o.cacorrige) {
        ca = centimes(o.cacorrige);
        if (ca === null) return refus("MONTANT", "CA corrigé illisible : « " + o.cacorrige + " »");
        if (ca < 0n) return refus("MONTANT", "CA corrigé négatif : indiquez le nouveau total du mois, pas la différence (0 si tout est annulé)");
      }
      if (o.complement) {
        co = centimes(o.complement);
        if (co === null) return refus("MONTANT", "complément prélevé illisible : « " + o.complement + " »");
        if (co < 0n) return refus("MONTANT", "complément négatif : laissez vide, c'est l'Urssaf qui rembourse le trop-prélevé au vendeur");
        if (co === 0n) co = null; // sans complément, le champ ne doit pas être transmis
      }
      if (ca === null && co === null) return refus("PNRE_SD010", "ni CA corrigé, ni complément prélevé");
      if (ca !== null && co !== null && co > ca) return refus("PNRE_SD002", "complément prélevé supérieur au chiffre d'affaires");
      var tva = plat(o.tva).replace(/[\s.]/g, "").toUpperCase(), ind = cle(o.horstva || "");
      ind = /^(1|oui|vrai|true|o|yes)$/.test(ind) ? "1" : /^(0|non|faux|false|n|no)$/.test(ind) ? "0" : ind ? "?" : "";
      if (ind === "?") return refus("PNRE_SD007", "indicateur TVA illisible : « " + o.horstva + " » (attendu 0 ou 1)");
      if (tva && !ind) return refus("PNRE_SD007", "numéro de TVA sans indicateur « hors TVA » (0 ou 1)");
      if (ind && !tva) return refus("PNRE_SD006", "indicateur « hors TVA » sans numéro de TVA");
      if (x.k.note) info("INFO", x.k.note);
      var id = identite(o, info); id.IN = x.k.val; total += co || 0n;
      decl.push({ id: id, code: x.code, mois: x.mois, ca: ca, co: co, tva: tva, ind: ind });
    });
    if (!decl.length) throw new Error("Aucune régularisation exploitable dans ce tableau. " + sig.filter(function (x) { return x.bloque; }).slice(0, 1).map(function (x) { return "Première cause, ligne " + x.ligne + " : " + x.texte; }).join(""));
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n<DPDE_UCN xmlns="urn:UCN:ties:dpde" version="1.0">\n<MessageSpec>' +
      bal("MessageType", "DPRE") + bal("PlatformId", t.plateforme) + bal("RefDate", t.periode) + bal("SequenceNumber", t.sequence) + bal("MessageRefId", reference(t.ref)) + "</MessageSpec>\n<DPDEBody>\n" +
      decl.map(function (e) {
        return "<EntityUserDeclaration>" + xmlIdentite(e.id) + "<Activity>" + bal("ReportingPeriod", e.mois) + bal("Code", e.code) + (e.ca === null ? "" : bal("Turnover", euros(e.ca))) + (e.co === null ? "" : bal("ContributionAmount", euros(e.co))) +
          bal("VATIdentificationNumber", e.tva) + bal("VATDeductedFromSalesIndicator", e.ind) + "</Activity></EntityUserDeclaration>\n";
      }).join("") + "</DPDEBody>\n</DPDE_UCN>\n";
    return { nom: "DPRE_" + t.plateforme + "_" + t.periode + "_" + t.sequence + ".xml", xml: xml, signalements: sig, regularisations: decl.length, total: euros(total) };
  }

  /* ---------- dates limites ---------- */
  function paques(a) {
    var g = a % 19, c = a / 100 | 0, h = (c - (c / 4 | 0) - ((8 * c + 13) / 25 | 0) + 19 * g + 15) % 30, i = h - (h / 28 | 0) * (1 - (29 / (h + 1) | 0) * ((21 - g) / 11 | 0));
    var j = (a + (a / 4 | 0) + i + 2 - c + (c / 4 | 0)) % 7, l = i - j, m = 3 + ((l + 40) / 44 | 0);
    return Date.UTC(a, m - 1, l + 28 - 31 * (m / 4 | 0));
  }
  function ouvre(d) {
    var a = d.getUTCFullYear(), md = d.toISOString().slice(5, 10), e = (d.getTime() - paques(a)) / 864e5;
    return d.getUTCDay() % 6 !== 0 && ["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25"].indexOf(md) < 0 && [1, 39, 50].indexOf(e) < 0;
  }
  function echeances(periode) {
    if (!PERIODE.test(periode)) throw new Error("Mois au format AAAA-MM.");
    var a = +periode.slice(0, 4), m = +periode.slice(5);
    var fin = new Date(Date.UTC(a, m - 1, 0)); fin.setUTCDate(fin.getUTCDate() - 3); // 3 jours avant le dernier jour du mois précédent
    var dix = new Date(Date.UTC(a, m, 10)); while (!ouvre(dix)) dix.setUTCDate(dix.getUTCDate() - 1);
    return { identification: fin.toISOString().slice(0, 10), declaration: dix.toISOString().slice(0, 10) };
  }

  /* ---------- gzip avec nom d'origine dans l'en-tête (champ FNAME, RFC 1952) ---------- */
  function crc32(o) {
    var c, t = crc32.t || (crc32.t = Array.from({ length: 256 }, function (_, n) { c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }));
    var r = 0xffffffff; for (var i = 0; i < o.length; i++) r = t[(r ^ o[i]) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0;
  }
  function gzip(nom, texte) {
    var o = new TextEncoder().encode(texte), n = new TextEncoder().encode(nom);
    return new Response(new Blob([o]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer().then(function (b) {
      var corps = new Uint8Array(b), r = new Uint8Array(10 + n.length + 1 + corps.length + 8), v = new DataView(r.buffer);
      r.set([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 255]); r.set(n, 10); r.set(corps, 11 + n.length);
      v.setUint32(r.length - 8, crc32(o), true); v.setUint32(r.length - 4, o.length, true); return r;
    });
  }

  var api = { NATURES: NATURES, lireCSV: lireCSV, objets: objets, luhn: luhn, controleIN: controleIN, alpha: alpha, dateISO: dateISO, telephone: telephone, identification: identification,
    lireTaux: lireTaux, verifierRetour: verifierRetour, centimes: centimes, euros: euros, cotisation: cotisation, declaration: declaration, lireMois: lireMois, regularisation: regularisation, echeances: echeances, gzip: gzip };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PFU = api;
})(this);
