/*
 * Trecheiro: leitura da planilha de NCs em aberto, km pelo GPS e avisos por voz.
 * Carregado tanto no index.html quanto dentro do HTML de vistoria importado (Gemini).
 * O km é calculado com o traçado (KMZ) e as NCs que já vêm no próprio HTML.
 */
(function (raiz) {
  "use strict";

  // ---------- Utilidades ----------
  function norm(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  /** "SPA 343/322   ", "SPA-343/322", "SP0000322" -> chave comparável. */
  function chaveRod(s) {
    var m = String(s || "").toUpperCase().match(/\b(SP[A-Z]?|BR)[\s\-_.]*0*(\d{1,4})(?:\s*\/\s*0*(\d{1,4}))?/);
    if (m) return m[1] + m[2] + (m[3] ? "/" + m[3] : "");
    m = String(s || "").trim().match(/^0*(\d{2,3})$/);
    return m ? "SP" + m[1] : "";
  }
  /** Km em metros. Aceita 338+710, "338,710", 338.71 e km/m em colunas separadas. */
  function kmMetros(km, m) {
    if (km == null || String(km).trim() === "") return null;
    var s = String(km).trim().replace(/^km\s*/i, ""), a = s.match(/^(\d{1,4})\s*\+\s*(\d{1,3})/);
    if (a) return +a[1] * 1000 + +a[2];
    var n = parseFloat(s.replace(",", "."));
    if (!isFinite(n) || n < 0) return null;
    var met = m == null || String(m).trim() === "" ? 0 : parseFloat(String(m).replace(",", "."));
    return Math.round(n * 1000 + (isFinite(met) ? met : 0));
  }
  function fmtKm(m) { m = Math.round(m); return Math.floor(m / 1000) + "+" + String(m % 1000).padStart(3, "0"); }
  function falaKm(m) {
    m = Math.round(m); var k = Math.floor(m / 1000), r = m % 1000;
    return "quilômetro " + k + (r ? " mais " + r : "");
  }
  function falaRod(r) { return String(r).trim().replace(/\s+/g, " ").replace("/", " barra "); }
  function falaDist(d) {
    if (d >= 950) return "1 quilômetro";
    return Math.max(50, Math.round(d / 50) * 50) + " metros";
  }
  function dist(a, b, c, d) {
    var p = Math.PI / 180, x = (d - b) * p * Math.cos((a + c) / 2 * p), y = (c - a) * p;
    return Math.sqrt(x * x + y * y) * 6371000;
  }

  // ---------- Planilha ----------
  function texto(v) {
    if (v == null) return "";
    if (typeof v === "number" && v > 30000 && v < 70000 && v % 1 === 0) { // data do Excel
      var d = new Date(Date.UTC(1899, 11, 30) + v * 864e5);
      return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear();
    }
    return String(v).replace(/\s+/g, " ").trim();
  }
  var REGRAS = [
    ["codigo", /^cod\b|^codigo|^n[ro]?( da)? nc$|^nc$/],
    ["rodovia", /^rodovia|^rod$/],
    ["sentido", /^sentido|^pista/],
    ["statusRet", /^status|^situacao/],
    ["dataRet", /^data (do )?retorno/],
    ["prazo", /^data (do |de )?reparo|^prazo|^data limite|^limite|^vencimento/],
    ["constatacao", /^data (da |de )?(fiscalizacao|constatacao)/],
    ["grupo", /^grupo de atividade|^grupo$/],
    ["atividade", /^atividade|^descricao|^servico/],
    ["kmFim", /^km (final|fim)/],
    ["kmIni", /^km( inicial| ini)?$|^quilometro/]
  ];
  function mapear(linhas, r, duas) {
    var a = linhas[r] || [], b = duas ? linhas[r + 1] || [] : [], c = {}, n = Math.max(a.length, b.length);
    for (var i = 0; i < n; i++) {
      [a[i], b[i]].forEach(function (cel) {
        var t = norm(cel);
        if (!t || t.length > 40) return;
        for (var k = 0; k < REGRAS.length; k++)
          if (c[REGRAS[k][0]] == null && REGRAS[k][1].test(t)) { c[REGRAS[k][0]] = i; break; }
      });
    }
    function ehMetro(i) { return i != null && [a[i + 1], b[i + 1]].some(function (x) { return /^(m|metros?|mts?)( .*)?$/.test(norm(x)); }); }
    if (ehMetro(c.kmIni)) c.mIni = c.kmIni + 1;
    if (ehMetro(c.kmFim)) c.mFim = c.kmFim + 1;
    return c;
  }
  /** Recebe as abas como matrizes e devolve as NCs. */
  function lerAbas(abas) {
    var ncs = [], vistos = {}, ignoradas = 0, achouCab = false;
    abas.forEach(function (linhas) {
      var cab = null, ini = 0;
      for (var r = 0; r < Math.min(linhas.length, 40) && !cab; r++) {
        for (var d = 0; d < 2 && !cab; d++) {
          var c = mapear(linhas, r, d === 1);
          if (c.rodovia != null && c.kmIni != null) { cab = c; ini = r + 1 + d; }
        }
      }
      if (!cab) return;
      achouCab = true;
      for (r = ini; r < linhas.length; r++) {
        var l = linhas[r] || [];
        var v = function (k) { return cab[k] == null ? "" : texto(l[cab[k]]); };
        if (!l.some(function (x) { return texto(x); })) continue;
        var rod = chaveRod(v("rodovia")), km = kmMetros(v("kmIni"), v("mIni"));
        if (!rod || km == null) { ignoradas++; continue; }
        var fim = kmMetros(v("kmFim"), v("mFim"));
        if (fim == null) fim = km;
        var nc = {
          codigo: v("codigo"), rodovia: v("rodovia"), chave: rod,
          ini: Math.min(km, fim), fim: Math.max(km, fim), sentido: v("sentido"),
          grupo: v("grupo"), atividade: v("atividade") || v("grupo"), prazo: v("prazo"),
          status: v("statusRet"), dataRet: v("dataRet")
        };
        var id = nc.codigo || [rod, km, fim, nc.sentido, nc.atividade].join("|");
        if (vistos[id]) continue;
        vistos[id] = 1;
        ncs.push(nc);
      }
    });
    return { ncs: ncs, ignoradas: ignoradas, cabecalho: achouCab };
  }
  function lerPlanilha(X, dados, tipo) {
    var wb = X.read(dados, { type: tipo, raw: true });
    return lerAbas(wb.SheetNames.map(function (n) {
      return X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
    }));
  }

  // ---------- Km ao longo do traçado do HTML ----------
  /**
   * traçados: [{name, coords:[[lat,lon],...]}]; ncs: [{chave, m, lat, lon}] com km conhecido.
   * Com duas ou mais NCs afastadas, elas definem o sentido do km; com uma só (ou nenhuma, em
   * acesso SPA), vale a ordem do traçado, que no KMZ oficial é a de km crescente.
   */
  function montarRodovias(tracados, ncs) {
    var saida = [];
    tracados.forEach(function (t) {
      var chave = chaveRod(t.name), pts = [], s = 0;
      (t.coords || []).forEach(function (c) {
        var la = +c[0], lo = +c[1];
        if (!isFinite(la) || !isFinite(lo)) return;
        var u = pts[pts.length - 1];
        if (u) { var d = dist(u.la, u.lo, la, lo); if (d < 0.5) return; s += d; }
        pts.push({ la: la, lo: lo, s: s });
      });
      if (chave && pts.length > 1) saida.push({ chave: chave, nome: t.name, pts: pts, comp: s, anc: [] });
    });
    ncs.forEach(function (n) {
      var melhor = null;
      saida.forEach(function (t) {
        if (t.chave !== n.chave) return;
        var p = projetar(t, n.lat, n.lon);
        if (p.d < 150 && (!melhor || p.d < melhor.p.d)) melhor = { t: t, p: p };
      });
      if (melhor) melhor.t.anc.push({ s: melhor.p.s, m: n.m });
    });
    saida.forEach(function (t) {
      var a = t.anc.sort(function (x, y) { return x.s - y.s; });
      if (!a.length) {
        if (/^SPA/.test(t.chave)) a.push({ s: 0, m: 0 }); else return;
      }
      var p = a[0], u = a[a.length - 1];
      t.sinal = u.s - p.s > 300 ? (u.m >= p.m ? 1 : -1) : 1;
      t.anc = a.filter(function (x, i) { // descarta âncora incoerente com a anterior
        if (!i) return true;
        var ds = x.s - p.s, dm = (x.m - p.m) * t.sinal;
        if (ds < 300 || dm / ds < 0.85 || dm / ds > 1.15) return false;
        p = x; return true;
      });
      t.temKm = true;
    });
    // Outros pedaços da mesma rodovia que encostam em um já calculado herdam o km dele.
    var mudou = true;
    while (mudou) {
      mudou = false;
      saida.forEach(function (t) {
        if (t.temKm) return;
        saida.forEach(function (o) {
          if (t.temKm || !o.temKm || o.chave !== t.chave) return;
          var A = t.pts[0], B = t.pts[t.pts.length - 1], C = o.pts[0], D = o.pts[o.pts.length - 1];
          var lig = [[B, C, 0], [A, D, o.comp]].filter(function (x) { return dist(x[0].la, x[0].lo, x[1].la, x[1].lo) < 60; })[0];
          if (!lig) return;
          t.anc = [{ s: lig[0].s, m: kmEm(o, lig[2]) }]; t.sinal = o.sinal; t.temKm = mudou = true;
        });
      });
    }
    return saida.filter(function (t) { return t.temKm; });
  }
  function projetar(t, la, lo) {
    var kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110540, m = { d: Infinity, s: 0 };
    for (var i = 0; i < t.pts.length - 1; i++) {
      var a = t.pts[i], b = t.pts[i + 1];
      var ax = (a.lo - lo) * kx, ay = (a.la - la) * ky, dx = (b.lo - a.lo) * kx, dy = (b.la - a.la) * ky;
      var q = dx * dx + dy * dy, u = q ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0;
      var d = Math.hypot(ax + u * dx, ay + u * dy);
      if (d < m.d) m = { d: d, s: a.s + (b.s - a.s) * u };
    }
    return m;
  }
  function kmEm(t, s) {
    var a = t.anc;
    for (var i = 0; i < a.length - 1; i++)
      if (s >= a[i].s && s <= a[i + 1].s) return a[i].m + (a[i + 1].m - a[i].m) * (s - a[i].s) / (a[i + 1].s - a[i].s);
    var e = s < a[0].s ? a[0] : a[a.length - 1];
    return e.m + (s - e.s) * t.sinal;
  }
  function localizar(rods, la, lo, precisao, anterior) {
    var lim = 60 + Math.min(precisao || 0, 60), m = null;
    rods.forEach(function (t) {
      var p = projetar(t, la, lo);
      if (p.d > lim) return;
      var nota = p.d - (anterior && anterior.chave === t.chave ? 40 : 0);
      if (!m || nota < m.nota) m = { nota: nota, chave: t.chave, nome: t.nome, m: Math.max(0, kmEm(t, p.s)) };
    });
    return m;
  }
  function distKm(nc, m) { return m < nc.ini ? nc.ini - m : m > nc.fim ? m - nc.fim : 0; }

  // ---------- Avisos ----------
  var RAIO_ABERTA = 500, REARMA = 2000;
  /** Decide o que falar nesta leitura do GPS. `memo` guarda o que já foi avisado. */
  function avisos(retorno, abertas, pos, local, memo) {
    var falas = [];
    retorno.forEach(function (n) {
      var id = "r" + n.id, d = dist(pos.la, pos.lo, n.lat, n.lon);
      if (d > REARMA) delete memo[id];
      if (n.feita && n.feita()) return;
      var nivel = d <= 200 ? 2 : d <= 1000 ? 1 : 0;
      if (nivel <= (memo[id] || 0)) return;
      memo[id] = nivel;
      falas.push(nivel === 2
        ? "Você chegou na NC de retorno. " + falaRod(n.rodovia) + ", " + falaKm(n.m) + ", sentido " + n.sentido + ". " + n.atividade + "."
        : "NC de retorno a " + falaDist(d) + ". " + falaRod(n.rodovia) + ", " + falaKm(n.m) + ", sentido " + n.sentido + ". " + n.atividade + ".");
    });
    if (local) {
      var novas = [];
      abertas.forEach(function (n) {
        var id = "a" + n.id;
        var d = n.chave === local.chave ? distKm(n, local.m) : Infinity;
        if (d > REARMA) { delete memo[id]; return; }
        if (d <= RAIO_ABERTA && !memo[id]) { memo[id] = 1; novas.push(n); }
      });
      if (novas.length) {
        novas.sort(function (a, b) { return distKm(a, local.m) - distKm(b, local.m); });
        falas.push((novas.length === 1 ? "Uma NC em aberto" : novas.length + " NCs em aberto") + " neste trecho da " + falaRod(novas[0].rodovia) + ". " +
          novas.slice(0, 3).map(function (n) {
            return falaKm(n.ini) + ", " + n.sentido + ", " + n.atividade;
          }).join(". ") + (novas.length > 3 ? ". E mais " + (novas.length - 3) + " na tela" : "") + ".");
      }
    }
    return falas;
  }

  var nucleo = { chaveRod: chaveRod, kmMetros: kmMetros, fmtKm: fmtKm, lerAbas: lerAbas, lerPlanilha: lerPlanilha,
    montarRodovias: montarRodovias, localizar: localizar, distKm: distKm, avisos: avisos };
  if (typeof module !== "undefined" && module.exports) { module.exports = nucleo; return; }

  // ---------- Parte de tela (WebView) ----------
  var app = raiz.AndroidApp;
  var abertas = [], retorno = [], rods = [], memo = {}, pos = null, local = null, vozLigada = true, ultimoAviso = 0, el = {};
  try { vozLigada = localStorage.getItem("trecheiro_voz") !== "0"; } catch (e) {}

  // O WebView do Android não tem speechSynthesis; o HTML do Gemini depende dele para falar.
  if (app && !("speechSynthesis" in raiz)) {
    raiz.SpeechSynthesisUtterance = function (t) { this.text = t; };
    raiz.speechSynthesis = {
      speaking: false, pending: false, paused: false,
      cancel: function () {}, pause: function () {}, resume: function () {}, getVoices: function () { return []; },
      addEventListener: function () {}, removeEventListener: function () {},
      speak: function (u) {
        var t = String((u && u.text) || "");
        // O aviso de proximidade do HTML sairia repetido com o do Trecheiro.
        if (vozLigada && retorno.length && /^aten[cç][aã]o:?\s*NC\b/i.test(t)) return;
        if (Date.now() - ultimoAviso < 12000) app.falar(t); else app.speak(t);
      }
    };
  }

  function falar(t) { if (vozLigada && app) { ultimoAviso = Date.now(); app.falar(t); } }

  /** Lê NCs e traçados das variáveis do HTML, qualquer que seja o nome delas. */
  function lerHtml() {
    var ncs = [], tr = [];
    [].forEach.call(document.scripts, function (sc) {
      var re = /(?:^|[;\n])\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\[/g, m, src = sc.textContent;
      while ((m = re.exec(src))) {
        var arr; try { arr = (0, eval)(m[1]); } catch (e) { continue; }
        if (!Array.isArray(arr) || !arr[0] || typeof arr[0] !== "object") continue;
        if (Array.isArray(arr[0].coords)) tr = tr.concat(arr);
        else if (arr[0].rodovia && arr[0].km != null) ncs = ncs.concat(arr);
      }
    });
    retorno = ncs.map(function (n, i) {
      return { id: n.codigo || i, codigo: texto(n.codigo), rodovia: n.rodovia, chave: chaveRod(n.rodovia), m: kmMetros(n.km),
        sentido: n.sentido || "", atividade: n.atividade || "", lat: parseFloat(n.lat), lon: parseFloat(n.lon),
        feita: function () { try { return !!(0, eval)("getSt")(i).status; } catch (e) { return false; } } };
    }).filter(function (n) { return n.m != null && isFinite(n.lat) && isFinite(n.lon); });
    rods = montarRodovias(tr, retorno);
  }

  function carregarAbertas() {
    var l = [];
    try { l = JSON.parse(app.lerAbertas() || "[]"); } catch (e) {}
    var ret = {};
    retorno.forEach(function (n) { if (n.codigo) ret[n.codigo] = 1; });
    abertas = l.filter(function (n) { return !ret[n.codigo]; });
    abertas.forEach(function (n, i) { n.id = n.codigo || i; });
    return l.length;
  }

  function cobertura() {
    var c = {}; rods.forEach(function (t) { c[t.chave] = 1; });
    return abertas.filter(function (n) { return c[n.chave]; }).length;
  }

  function comXlsx(ok, erro) {
    if (raiz.XLSX && raiz.XLSX.read) return ok(raiz.XLSX);
    var s = document.createElement("script");
    s.src = "file:///android_asset/xlsx.full.min.js";
    s.onload = function () { ok(raiz.XLSX); };
    s.onerror = function () { erro(new Error("leitor de planilhas não carregou")); };
    document.head.appendChild(s);
  }

  /** Chamado pelo Android depois que o usuário escolhe o arquivo. */
  function importar() {
    var falhou = function (e) { alert("Não consegui ler a planilha: " + ((e && e.message) || e)); };
    comXlsx(function (X) {
      try {
        var r = lerPlanilha(X, app.lerPlanilha(), "base64");
        if (!r.cabecalho) throw new Error("não achei as colunas Rodovia e Km Inicial.");
        if (!r.ncs.length) throw new Error("as colunas foram achadas, mas nenhuma linha tem rodovia e km.");
        if (!app.salvarAbertas(JSON.stringify(r.ncs))) throw new Error("falha ao salvar no celular.");
        memo = {}; carregarAbertas(); atualizar();
        alert(r.ncs.length + " NCs em aberto carregadas." +
          (r.ignoradas ? "\n" + r.ignoradas + " linhas sem rodovia ou km foram puladas." : "") +
          (rods.length ? "\n" + cobertura() + " ficam nas rodovias desta vistoria." : "\nAgora abra o HTML da vistoria."));
      } catch (e) { falhou(e); }
    }, falhou);
  }

  function atualizar() {
    if (!el.barra) return;
    var perto = local ? abertas.filter(function (n) { return n.chave === local.chave && distKm(n, local.m) <= RAIO_ABERTA; })
      .sort(function (a, b) { return distKm(a, local.m) - distKm(b, local.m); }) : [];
    el.info.textContent = !abertas.length ? "Sem planilha de NCs em aberto"
      : local ? local.nome + " km " + fmtKm(local.m) + " • " + perto.length + " em aberto aqui"
      : pos ? "Fora das rodovias do HTML" : "Aguardando GPS • " + abertas.length + " em aberto";
    el.voz.textContent = vozLigada ? "🔊" : "🔇";
    el.lista.textContent = "";
    perto.forEach(function (n) {
      var d = document.createElement("div");
      d.style.cssText = "padding:7px 0;border-top:1px solid #20355a";
      d.textContent = "km " + fmtKm(n.ini) + (n.fim > n.ini ? " ao " + fmtKm(n.fim) : "") + " " + n.sentido + " • " + n.atividade +
        (n.grupo && n.grupo !== n.atividade ? " (" + n.grupo + ")" : "") + " • Cód " + n.codigo + (n.prazo ? " • prazo " + n.prazo : "");
      el.lista.appendChild(d);
    });
    if (!perto.length) el.lista.textContent = abertas.length
      ? "Nenhuma NC em aberto a menos de 500 m. " + cobertura() + " de " + abertas.length + " ficam nas rodovias desta vistoria."
      : "Toque em Planilha para carregar o Excel.";
  }

  function montarBarra() {
    var b = document.createElement("div"), topo = document.querySelector("header.top-header, header");
    b.id = "trecheiroBarra";
    b.style.cssText = "background:#111827;color:#fff;font:13px sans-serif;border-top:2px solid #f59e0b;" +
      (topo ? "position:relative;" : "position:fixed;left:0;right:0;bottom:0;z-index:50;");
    var btn = "border:1px solid #40577f;background:#172744;color:#fff;border-radius:8px;padding:8px 10px;font:700 13px sans-serif;flex-shrink:0";
    b.innerHTML = '<div style="display:flex;align-items:center;gap:6px;padding:6px 10px">' +
      '<div data-t="info" style="flex:1;min-width:0;font-weight:700"></div>' +
      '<button data-t="voz" aria-label="Ligar ou desligar avisos por voz" style="' + btn + '"></button>' +
      '<button data-t="plan" style="' + btn + '">Planilha</button></div>' +
      '<div data-t="lista" style="display:none;padding:0 10px 8px;max-height:38vh;overflow:auto"></div>';
    b.querySelectorAll("[data-t]").forEach(function (x) { el[x.dataset.t] = x; });
    el.barra = b;
    el.info.onclick = function () { el.lista.style.display = el.lista.style.display === "none" ? "block" : "none"; };
    el.plan.onclick = function () { app.openExcelPicker(); };
    el.voz.onclick = function () {
      vozLigada = !vozLigada;
      try { localStorage.setItem("trecheiro_voz", vozLigada ? "1" : "0"); } catch (e) {}
      if (vozLigada) {
        var p = app.problemaVoz(); if (p) alert(p);
        falar("Avisos por voz ligados.");
      } else app.calar();
      atualizar();
    };
    (topo || document.body).appendChild(b);
  }

  function aoLocalizar(p) {
    var c = p.coords;
    if (c.accuracy > 200) return;
    pos = { la: c.latitude, lo: c.longitude };
    local = localizar(rods, pos.la, pos.lo, c.accuracy, local);
    avisos(retorno, abertas, pos, local, memo).forEach(falar);
    atualizar();
  }

  raiz.Trecheiro = { importar: importar };
  function iniciar() {
    if (!app || document.documentElement.hasAttribute("data-trecheiro-inicio")) return;
    lerHtml(); carregarAbertas(); montarBarra(); atualizar();
    if (navigator.geolocation) navigator.geolocation.watchPosition(aoLocalizar, function () {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  if (document.readyState === "complete") iniciar(); else raiz.addEventListener("load", iniciar);
})(typeof window !== "undefined" ? window : globalThis);
