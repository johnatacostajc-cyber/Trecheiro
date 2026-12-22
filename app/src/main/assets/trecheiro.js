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

  // ---------- PDF "Relatório de Conservação de Rotina" ----------
  var ROTULOS = [
    ["codigo", /^C[oó]digo Fiscaliza[cç][aã]o\s*:/i], ["concessionaria", /^Concession[aá]ria\s*:/i], ["lote", /^Lote\s*:/i],
    ["rodovia", /^Rodovia \(SP\)\s*:/i], ["rodoviaNome", /^Rodovia\s*:/i], ["kmIni", /^Km\+m\s*-\s*Inicial\s*:/i],
    ["kmFim", /^Km\+m\s*-\s*Final\s*:/i], ["sentido", /^Sentido\s*:/i], ["atividade", /^Atividade\s*:/i],
    ["obs", /^Observa[cç][aã]o\s*:/i], ["constDate", /^Constata[cç][aã]o\s*-/i], ["limDate", /^Data Limite para Reparo\s*-/i]
  ];
  /**
   * Uma página: textos [{t,x,y}] e fotos [{id,x,y,h}] (y cresce para cima, como no PDF).
   * Cada valor é o texto à direita do rótulo, na mesma linha; cada foto pertence à NC em cuja faixa ela está.
   */
  function lerPagina(textos, fotos) {
    var its = textos.filter(function (i) { return i.t.trim(); }).map(function (i) {
      var o = { t: i.t.trim(), x: i.x, y: i.y };
      ROTULOS.some(function (r) { var m = o.t.match(r[1]); if (m) { o.rot = r[0]; o.resto = o.t.slice(m[0].length).trim(); } return m; });
      return o;
    });
    var topos = its.filter(function (i) { return i.rot === "codigo"; }).sort(function (a, b) { return b.y - a.y; });
    return topos.map(function (topo, n) {
      var cima = topo.y + 8, baixo = topos[n + 1] ? topos[n + 1].y + 8 : -Infinity, nc = {};
      var meus = its.filter(function (i) { return i.y <= cima && i.y > baixo; });
      var rots = meus.filter(function (i) { return i.rot; });
      rots.forEach(function (l) {
        var prox = Math.min.apply(null, rots.filter(function (o) { return o !== l && Math.abs(o.y - l.y) < 5 && o.x > l.x; }).map(function (o) { return o.x; }).concat(Infinity));
        // Observação e atividade longas podem quebrar em mais linhas: vão até o próximo rótulo abaixo.
        var fundo = l.y - 5;
        if (l.rot === "obs" || l.rot === "atividade") {
          var ab = rots.filter(function (o) { return o.y < l.y - 5; }).map(function (o) { return o.y; });
          if (ab.length) fundo = Math.max.apply(null, ab) + 5;
        }
        var v = meus.filter(function (i) { return !i.rot && i.x > l.x && i.x < prox && i.y < l.y + 5 && i.y > fundo; })
          .sort(function (a, b) { return Math.abs(b.y - a.y) > 4 ? b.y - a.y : a.x - b.x; }).map(function (i) { return i.t; });
        nc[l.rot] = [l.resto].concat(v).join(" ").replace(/\s+/g, " ").trim();
      });
      // A foto da constatação fica na metade esquerda (à direita vai a do reparo).
      var f = fotos.filter(function (i) { var c = i.y + i.h / 2; return c < cima && c > baixo && i.h > 40; })
        .sort(function (a, b) { return a.x - b.x; })[0];
      nc.foto = f && f.x < 300 ? f.id : null;
      return nc;
    });
  }
  /** Completa as NCs lidas: km, posição pela malha, lista do que faltou; e ordena por rodovia e km. */
  function completar(lidas, malha) {
    var ordem = {}, vistos = {};
    var ncs = lidas.filter(function (n) { var k = n.codigo || Math.random(); if (vistos[k]) return false; vistos[k] = 1; return true; }).map(function (n) {
      var a = kmMetros(n.kmIni), b = kmMetros(n.kmFim), ch = chaveRod(n.rodovia), p = a != null && ch ? coordenada(malha, ch, a) : null;
      if (ordem[ch] == null) ordem[ch] = Object.keys(ordem).length;
      var falta = [];
      if (!/^\d{4,}$/.test(n.codigo || "")) falta.push("código");
      if (!ch) falta.push("rodovia");
      if (a == null) falta.push("km");
      if (!n.sentido) falta.push("sentido");
      if (!n.atividade) falta.push("atividade");
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(n.limDate || "")) falta.push("data limite");
      if (!n.foto) falta.push("foto");
      if (!p) falta.push("posição no mapa");
      return { codigo: n.codigo || "", rodovia: n.rodovia || "Rodovia", rodoviaNome: n.rodoviaNome || "", chave: ch, m: a,
        km: a == null ? "—" : fmtKm(a), kmFim: b != null && b !== a ? fmtKm(b) : "", sentido: n.sentido || "", atividade: n.atividade || "",
        obs: n.obs || "", constDate: n.constDate || "", limDate: n.limDate || "", concessionaria: n.concessionaria || "", lote: n.lote || "",
        foto: n.foto, lat: p ? p.la : null, lon: p ? p.lo : null, falta: falta };
    });
    ncs.sort(function (x, y) { return ordem[x.chave] - ordem[y.chave] || (x.m || 0) - (y.m || 0); });
    ncs.forEach(function (n) {
      var g = ncs.filter(function (o) { return o.chave === n.chave && o.m != null; });
      n.segmento = n.rodovia + (g.length ? " (km " + g[0].km + (g.length > 1 ? " → " + g[g.length - 1].km : "") + ")" : "");
    });
    return ncs;
  }

  // ---------- Malha oficial (DER-SP com km ajustado pelos marcos da ARTESP) ----------
  function abrirMalha(j) {
    return j.trechos.map(function (t) {
      var f = t[1], a = 0, o = 0, m = 0, pts = [], c = [90, -90, 180, -180];
      for (var i = 0; i < f.length; i += 3) {
        a += f[i]; o += f[i + 1]; m += f[i + 2];
        var la = a / 1e5, lo = o / 1e5;
        pts.push({ la: la, lo: lo, m: m, s: 0 });
        c = [Math.min(c[0], la), Math.max(c[1], la), Math.min(c[2], lo), Math.max(c[3], lo)];
      }
      return { chave: t[0], nome: t[0].replace(/^([A-Z]+)(\d+)(?:\/(\d+))?$/, function (_, s, n, b) { return s + " " + n.padStart(3, "0") + (b ? "/" + b.padStart(3, "0") : ""); }), pts: pts, cx: c };
    });
  }
  function coordenada(rods, chave, m) {
    var perto = null;
    for (var k = 0; k < rods.length; k++) {
      var t = rods[k]; if (t.chave !== chave || t.pts[0].m == null) continue;
      for (var i = 0; i < t.pts.length; i++) {
        var a = t.pts[i], b = t.pts[i + 1], d = Math.abs(a.m - m);
        if (b && b.m !== a.m && (m - a.m) * (m - b.m) <= 0) {
          var u = (m - a.m) / (b.m - a.m);
          return { la: a.la + (b.la - a.la) * u, lo: a.lo + (b.lo - a.lo) * u };
        }
        if (!perto || d < perto.d) perto = { d: d, la: a.la, lo: a.lo };
      }
    }
    return perto && perto.d <= 300 ? perto : null;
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
    if (t.cx && (la < t.cx[0] - 0.003 || la > t.cx[1] + 0.003 || lo < t.cx[2] - 0.003 || lo > t.cx[3] + 0.003)) return m;
    for (var i = 0; i < t.pts.length - 1; i++) {
      var a = t.pts[i], b = t.pts[i + 1];
      var ax = (a.lo - lo) * kx, ay = (a.la - la) * ky, dx = (b.lo - a.lo) * kx, dy = (b.la - a.la) * ky;
      var q = dx * dx + dy * dy, u = q ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0;
      var d = Math.hypot(ax + u * dx, ay + u * dy);
      if (d < m.d) m = { d: d, s: a.s + (b.s - a.s) * u, m: a.m == null ? null : a.m + (b.m - a.m) * u };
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
      if (!m || nota < m.nota) m = { nota: nota, chave: t.chave, nome: t.nome, m: Math.max(0, p.m == null ? kmEm(t, p.s) : p.m) };
    });
    return m;
  }
  function distKm(nc, m) { return m < nc.ini ? nc.ini - m : m > nc.fim ? m - nc.fim : 0; }

  // ---------- Avisos ----------
  var RAIO_ABERTA = 500, REARMA = 2000;
  /** Decide o que falar nesta leitura do GPS. `memo` guarda o que já foi avisado. */
  function avisos(retorno, abertas, pos, local, memo) {
    var falas = [], quais = [[], [], []];
    retorno.forEach(function (n) {
      var id = "r" + n.id, d = dist(pos.la, pos.lo, n.lat, n.lon);
      n.d = d;
      if (d > REARMA) delete memo[id];
      if (n.feita && n.feita()) return;
      var nivel = d <= 200 ? 2 : d <= 1000 ? 1 : 0;
      if (nivel > (memo[id] || 0)) quais[nivel].push(n);
    });
    [[2, 60], [1, 500]].forEach(function (cfg) {
      var nivel = cfg[0];
      quais[nivel].sort(function (a, b) { return a.d - b.d; }).forEach(function (n) {
        if ((memo["r" + n.id] || 0) >= nivel) return;
        // Junta as vizinhas, para não falar uma por uma em NCs coladas.
        var g = retorno.filter(function (o) {
          return o === n || (o.chave === n.chave && Math.abs(o.m - n.m) <= cfg[1] && (memo["r" + o.id] || 0) < nivel && !(o.feita && o.feita()));
        }).sort(function (a, b) { return a.d - b.d; });
        g.forEach(function (o) { memo["r" + o.id] = nivel; });
        var ativ = g.every(function (o) { return o.atividade === n.atividade; });
        var itens = g.slice(0, 4).map(function (o, i) {
          return (i ? falaKm(o.m).replace("quilômetro ", "") : falaKm(o.m)) + (ativ ? "" : ", " + o.atividade);
        }).join("; ") + (g.length > 4 ? "; e mais " + (g.length - 4) : "");
        var fim = ", sentido " + n.sentido + ". " + (ativ ? n.atividade + "." : "");
        if (nivel === 2) falas.push("Chegando " + (g.length > 1 ? "em " + g.length + " NCs" : "na NC") + " de retorno. " + falaRod(n.rodovia) + ", " + itens + fim);
        else falas.push((g.length > 1 ? g.length + " NCs" : "NC") + " de retorno a " + falaDist(n.d) + ". " + falaRod(n.rodovia) + ", " + itens + fim);
      });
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
    montarRodovias: montarRodovias, lerPagina: lerPagina, completar: completar, abrirMalha: abrirMalha, coordenada: coordenada, localizar: localizar, distKm: distKm, avisos: avisos };
  if (typeof module !== "undefined" && module.exports) { module.exports = nucleo; return; }

  // ---------- Parte de tela (WebView) ----------
  var app = raiz.AndroidApp;
  var abertas = [], retorno = [], rods = [], memo = {}, pos = null, local = null, vigia = null, vozLigada = true, ultimoAviso = 0, el = {};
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
    // A malha oficial cobre todo o estado; o traçado do HTML entra só para rodovia que ela não tem.
    var tem = {}; rods.forEach(function (t) { tem[t.chave] = 1; });
    rods = rods.concat(montarRodovias(tr, retorno).filter(function (t) { return !tem[t.chave]; }));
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

  function carregarScript(nome) {
    return new Promise(function (ok, erro) {
      var s = document.createElement("script");
      s.src = "file:///android_asset/" + nome;
      s.onload = ok;
      s.onerror = function () { erro(new Error("o leitor (" + nome + ") não carregou")); };
      document.head.appendChild(s);
    });
  }
  function comXlsx(ok, erro) {
    if (raiz.XLSX && raiz.XLSX.read) return ok(raiz.XLSX);
    carregarScript("xlsx.full.min.js").then(function () { ok(raiz.XLSX); }).catch(erro);
  }

  // ---------- Importação do PDF ----------
  function mult(a, b) {
    return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  }
  function fotosDaPagina(OPS, ops) {
    var m = [1, 0, 0, 1, 0, 0], pilha = [], out = [];
    ops.fnArray.forEach(function (f, i) {
      var a = ops.argsArray[i];
      if (f === OPS.save) pilha.push(m);
      else if (f === OPS.restore) m = pilha.pop() || m;
      else if (f === OPS.transform) m = mult(m, a);
      else if (f === OPS.paintFormXObjectBegin) { pilha.push(m); if (a && a[0]) m = mult(m, a[0]); }
      else if (f === OPS.paintFormXObjectEnd) m = pilha.pop() || m;
      else if (f === OPS.paintImageXObject) out.push({ id: a[0], x: Math.min(m[4], m[4] + m[0]), y: Math.min(m[5], m[5] + m[3]), h: Math.abs(m[3]) });
    });
    return out;
  }
  function fotoJpeg(pag, id) {
    return new Promise(function (ok) {
      (/^g_/.test(id) ? pag.commonObjs : pag.objs).get(id, function (img) {
        try {
          var c = document.createElement("canvas"), w = img.width, h = img.height, x;
          c.width = w; c.height = h; x = c.getContext("2d");
          if (img.bitmap) x.drawImage(img.bitmap, 0, 0);
          else {
            var d = x.createImageData(w, h), src = img.data, n = src.length / (w * h);
            for (var i = 0, j = 0; i < w * h; i++, j += n) {
              d.data[i * 4] = src[j]; d.data[i * 4 + 1] = src[j + (n > 1 ? 1 : 0)]; d.data[i * 4 + 2] = src[j + (n > 1 ? 2 : 0)]; d.data[i * 4 + 3] = 255;
            }
            x.putImageData(d, 0, 0);
          }
          if (w > 1280) {
            var r = document.createElement("canvas"); r.width = 1280; r.height = Math.round(h * 1280 / w);
            r.getContext("2d").drawImage(c, 0, 0, r.width, r.height); c = r;
          }
          ok(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
        } catch (e) { ok(null); }
      });
    });
  }
  /** Lê o PDF inteiro. aoAndar(feitas, total). Devolve {ncs, fotos:{codigo: base64}}. */
  async function lerPdf(b64, aoAndar) {
    if (!raiz.pdfjsLib) { await carregarScript("pdf.min.js"); await carregarScript("pdf.worker.min.js"); }
    var bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    var doc = await raiz.pdfjsLib.getDocument({ data: u8, isEvalSupported: false }).promise, lidas = [], fotos = {}, letras = 0;
    for (var p = 1; p <= doc.numPages; p++) {
      aoAndar(p, doc.numPages);
      var pag = await doc.getPage(p), tx = await pag.getTextContent(), ops = await pag.getOperatorList();
      var its = tx.items.map(function (t) { letras += t.str.trim().length; return { t: t.str, x: t.transform[4], y: t.transform[5] }; });
      var ncs = lerPagina(its, fotosDaPagina(raiz.pdfjsLib.OPS, ops));
      for (var k = 0; k < ncs.length; k++) {
        if (ncs[k].foto) {
          var j = await fotoJpeg(pag, ncs[k].foto);
          ncs[k].foto = j ? "nc_" + (ncs[k].codigo || p + "_" + k) + ".jpg" : null;
          if (j) fotos[ncs[k].foto] = j;
        }
      }
      lidas = lidas.concat(ncs);
      pag.cleanup();
    }
    await doc.destroy();
    if (!lidas.length) throw new Error(letras < 50 ? "este PDF é só imagem (escaneado), não tem texto para ler."
      : "este PDF não está no formato do Relatório de Conservação de Rotina.");
    return { ncs: completar(lidas, rods), fotos: fotos };
  }
  async function importarPdf(nome) {
    var r = await lerPdf(app.lerPdf(), raiz.onPdfProgress), n1 = r.ncs[0];
    var tit = [n1.concessionaria, n1.lote && "Lote " + n1.lote].filter(Boolean).join(" • ") || "Vistoria";
    r.ncs.forEach(function (n) { n.photoFile = n.foto || ""; delete n.foto; });
    var meta = { title: tit, fileName: nome, total: r.ncs.length, ncs: r.ncs };
    app.novaVistoria();
    Object.keys(r.fotos).forEach(function (k) { app.salvarFoto(k, r.fotos[k]); });
    app.salvarMeta(JSON.stringify(meta));
    return meta;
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
          "\nO app consegue avisar em " + cobertura() + " de " + abertas.length + (retorno.length ? " (as outras já são retorno de hoje)." : "."));
        ligarGps();
      } catch (e) { falhou(e); }
    }, falhou);
  }

  function atualizar() {
    if (!el.barra) return;
    var perto = local ? abertas.filter(function (n) { return n.chave === local.chave && distKm(n, local.m) <= RAIO_ABERTA; })
      .sort(function (a, b) { return distKm(a, local.m) - distKm(b, local.m); }) : [];
    el.info.textContent = !abertas.length ? "Sem planilha de NCs em aberto"
      : local ? local.nome + " km " + fmtKm(local.m) + " • " + perto.length + " em aberto aqui"
      : pos ? "Fora de rodovia" : "Aguardando GPS • " + abertas.length + " em aberto";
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
      ? "Nenhuma NC em aberto a menos de 500 m."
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
    if (raiz.aoGps) raiz.aoGps(p);
    avisos(retorno, abertas, pos, local, memo).forEach(falar);
    atualizar();
  }

  function ligarGps() {
    if (vigia != null || !navigator.geolocation) return;
    vigia = navigator.geolocation.watchPosition(aoLocalizar, function (e) { if (raiz.aoGps) raiz.aoGps(null, e); },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  /** Página própria do app: recebe as NCs lidas do PDF. */
  function definirRetorno(ncs) {
    memo = {};
    retorno = ncs.map(function (n, i) {
      return { id: n.codigo || i, codigo: n.codigo, rodovia: n.rodovia, chave: n.chave || chaveRod(n.rodovia), m: n.m != null ? n.m : kmMetros(n.km),
        sentido: n.sentido, atividade: n.atividade, lat: n.lat, lon: n.lon, feita: function () { return !!raiz.getSt(i).status; } };
    }).filter(function (n) { return n.m != null && n.lat != null; });
    carregarAbertas(); atualizar();
    if (retorno.length || abertas.length) ligarGps();
  }

  raiz.Trecheiro = { importar: importar, importarPdf: importarPdf, definirRetorno: definirRetorno, dist: dist,
    trechos: function () { return rods; }, falar: function (t) { if (vozLigada && app) app.speak(t); } };
  function iniciar() {
    if (!app) return;
    try { rods = abrirMalha(JSON.parse(app.lerMalha())); } catch (e) { rods = []; }
    montarBarra();
    if (raiz.paginaTrecheiro) return raiz.paginaTrecheiro();
    lerHtml(); carregarAbertas(); atualizar(); ligarGps();
  }
  if (document.readyState === "complete") iniciar(); else raiz.addEventListener("load", iniciar);
})(typeof window !== "undefined" ? window : globalThis);
