/*
  Sistema de Pareceres - Educação Infantil
  © 2026 GustavoHBL. Todos os direitos reservados.
  Desenvolvido por GustavoHBL - https://github.com/GustavoHBL/sistema-pareceres
  Uso, cópia, modificação ou distribuição somente com autorização do autor (veja LICENSE.txt).
*/
// Geração do arquivo Word (.docx) a partir do modelo, sem bibliotecas externas.
(function (global) {
  // ---------- ZIP (sem compressão) ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(files) {
    // files: [{name, data: Uint8Array}]
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const size = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true); // UTF-8
      h.setUint16(8, 0, true); // store
      h.setUint16(10, 0, true);
      h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, size, true);
      h.setUint32(22, size, true);
      h.setUint16(26, name.length, true);
      h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, 0, true);
      c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, size, true);
      c.setUint32(24, size, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + size;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, files.length, true);
    e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true);
    e.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }
  function b64(s) {
    const bin = atob(s);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  // ---------- preenchimento ----------
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
  }
  function fill(xml, vals) {
    return xml.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (m, k) => (k in vals ? vals[k] : m));
  }

  /**
   * geral: {escola, cidade, sistema, periodo, turma, data, profs:[..], coord, coord_port, orient, orient_port, sec, sec_port, dir, dir_port}
   * alunos: [{nome, observacao, campos:[{nome, texto}]}]
   */
  function gerarDocx(geral, alunos) {
    const M = global.MODELO_PARECER;
    const base = {};
    for (const k of ["escola", "cidade", "sistema", "periodo", "turma", "data", "coord", "coord_port", "orient", "orient_port", "sec", "sec_port", "dir", "dir_port"])
      base[k] = esc(geral[k]);
    // professores: cada um com espaço para assinar, linha, cargo e nome (espaçamento igual)
    const pp = (t) => fill(M.prof_par, { t });
    const profs = (geral.profs || []).filter(Boolean).slice(0, 3);
    base.PROFS = profs.length
      ? profs.map((p) => pp("") + pp("__________________________") + pp("Professor") + pp(esc(p))).join("") + pp("")
      : pp("");
    // configuração de página da seção (cópia da do modelo), com início em página ímpar
    const secao = ((M.tail.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/) || [""])[0])
      .replace(/(<w:sectPr\b[^>]*>(?:<w:headerReference[^>]*\/>|<w:footerReference[^>]*\/>)*)/, '$1<w:type w:val="oddPage"/>');
    let corpo = "";
    alunos.forEach((a, i) => {
      const campos = (a.campos || [])
        .map((c) => fill(M.campo_titulo, { campo_nome: esc(c.nome) }) + fill(M.campo_lista, { campo_texto: esc(c.texto) }))
        .join(fill(M.campo_lista, { campo_texto: "" })); // linha em branco entre os campos
      const vals = Object.assign({}, base, {
        aluno: esc(a.nome),
        observacao: esc(a.observacao),
        QUEBRA: "",
        DOCPR: String(1000 + i),
      });
      let bloco = fill(M.corpo, vals).replace("{{CAMPOS}}", campos);
      // Entre um aluno e outro: quebra de seção "página ímpar". Assim cada aluno começa
      // sempre na frente de uma folha; se o anterior tiver 1 ou 3 páginas, o Word deixa
      // uma página em branco sozinho (impressão frente e verso).
      if (i < alunos.length - 1) {
        const fimVazio = /<w:p [^>]*\/>$/;
        const quebra = "<w:p><w:pPr>" + secao + "</w:pPr></w:p>";
        bloco = fimVazio.test(bloco) ? bloco.replace(fimVazio, quebra) : bloco + quebra;
      }
      corpo += bloco;
    });
    const docXml = M.head + corpo + M.tail.replace(/(<w:sectPr\b[^>]*>(?:<w:headerReference[^>]*\/>|<w:footerReference[^>]*\/>)*)/, '$1<w:type w:val="oddPage"/>');
    const enc = new TextEncoder();
    const files = [{ name: "[Content_Types].xml", data: b64(M.arquivos["[Content_Types].xml"]) }];
    for (const n in M.arquivos) if (n !== "[Content_Types].xml") files.push({ name: n, data: b64(M.arquivos[n]) });
    files.push({ name: "word/document.xml", data: enc.encode(docXml) });
    // propriedades do arquivo (Arquivo > Informações / Propriedades > Detalhes)
    const agora = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>Parecer Descritivo</dc:title><dc:creator>Sistema de Pareceres - GustavoHBL</dc:creator><cp:lastModifiedBy>Sistema de Pareceres - GustavoHBL</cp:lastModifiedBy>' +
      '<dc:description>Gerado pelo Sistema de Pareceres, desenvolvido por GustavoHBL.</dc:description><cp:revision>1</cp:revision>' +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${agora}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${agora}</dcterms:modified></cp:coreProperties>`;
    const iCore = files.findIndex((f) => f.name === "docProps/core.xml");
    if (iCore >= 0) files[iCore] = { name: "docProps/core.xml", data: enc.encode(core) };
    return zip(files);
  }

  global.gerarDocx = gerarDocx;

  // ---------- ficha do pré-conselho (Word, A4 deitada) ----------
  /**
   * d: {periodo, profs:"", turma, turno, desenvolvimento, local, diretora, coord, orient, nProfs,
   *     areas:[{nome, desc}], linhas:[{n, nome, faltas, notas:[..], situacao}],
   *     imgs:[{bytes:Uint8Array, w, h}, {bytes, w, h}]}  (brasão do Paraná e de Paiçandu)
   */
  function gerarConselhoDocx(d) {
    const x = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    // texto: run com tamanho (meio-pontos) e negrito
    const run = (t, o = {}) => {
      const pr = (o.b ? "<w:b/><w:bCs/>" : "") + (o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : "") + (o.sp ? `<w:spacing w:val="${o.sp}"/>` : "");
      return String(t).split("\n").map((linha, i) => (i ? "<w:r><w:br/></w:r>" : "") + `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${x(linha)}</w:t></w:r>`).join("");
    };
    const par = (runs, o = {}) => `<w:p><w:pPr>${o.keep ? "<w:keepNext/>" : ""}${o.borda ? '<w:pBdr><w:top w:val="single" w:sz="4" w:space="1" w:color="555555"/></w:pBdr>' : ""}<w:spacing w:before="${o.antes || 0}" w:after="${o.depois || 0}"/>${o.ind ? `<w:ind w:left="${o.ind}" w:right="${o.ind}"/>` : ""}<w:jc w:val="${o.jc || "left"}"/></w:pPr>${runs}</w:p>`;
    const bordas = (v) => `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="${v}" w:sz="4" w:space="0" w:color="000000"/>`).join("")}</w:tblBorders>`;
    const tabela = (larguras, linhas, o = {}) => `<w:tbl><w:tblPr><w:tblW w:w="${larguras.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${o.centro ? '<w:jc w:val="center"/>' : ""}${bordas(o.semBorda ? "nil" : "single")}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${larguras.map((l) => `<w:gridCol w:w="${l}"/>`).join("")}</w:tblGrid>${linhas}</w:tbl>`;
    const cel = (w, conteudo, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ""}<w:vAlign w:val="${o.v || "center"}"/></w:tcPr>${conteudo || "<w:p/>"}</w:tc>`;
    const lin = (cels, o = {}) => `<w:tr><w:trPr><w:cantSplit/>${o.cab ? "<w:tblHeader/>" : ""}${o.h ? `<w:trHeight w:val="${o.h}" w:hRule="atLeast"/>` : ""}</w:trPr>${cels}</w:tr>`;
    const img = (i, rid, alturaMm) => {
      const cy = Math.round(alturaMm * 36000), cx = Math.round(cy * i.w / i.h);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${rid.replace(/\D/g, "")}" name="Brasão ${rid}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${rid}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };

    // larguras (twips): A4 deitada 16838, margens de 10 mm -> 15704 úteis
    const UTIL = 15704;
    // ---- cabeçalho (repete em todas as páginas) ----
    const cabTexto = par(run("E S T A D O   D O   P A R A N Á", { b: true, sz: 22, sp: 20 }), { jc: "center", depois: 20 }) +
      par(run("SECRETARIA DE ESTADO DA EDUCAÇÃO", { sz: 16 }), { jc: "center" }) +
      par(run("PREFEITURA DO MUNICÍPIO DE PAIÇANDU", { sz: 14 }), { jc: "center" }) +
      par(run("FUNDAÇÃO DE EDUCAÇÃO DE PAIÇANDU", { sz: 14 }), { jc: "center" });
    const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>` +
      tabela([2600, 6200, 2600], lin(cel(2600, par(img(d.imgs[0], "rId1", 17), { jc: "center" })) + cel(6200, cabTexto) + cel(2600, par(img(d.imgs[1], "rId2", 17), { jc: "center" }))), { semBorda: true, centro: true }) +
      par("", {}) + "</w:hdr>";

    // ---- corpo ----
    let b = par(run(`EDUCAÇÃO INFANTIL | FICHA DO PRÉ CONSELHO: ${d.periodo}`, { b: true, sz: 22 }), { jc: "center", depois: 120 });
    b += tabela([7300, 4200, 4204],
      lin(cel(7300, par(run("PROFESSORES(AS): ", { b: true, sz: 15 }) + run(d.profs, { sz: 15 }))) +
          cel(4200, par(run("TURMA: ", { b: true, sz: 15 }) + run(d.turma, { sz: 15 }))) +
          cel(4204, par(run("PERÍODO: ", { b: true, sz: 15 }) + run(d.turno, { sz: 15 })))) +
      lin(cel(UTIL, par(run("DESENVOLVIMENTO GERAL DA TURMA: ", { b: true, sz: 15 }) + run(d.desenvolvimento, { sz: 15 })), { span: 3 })));
    b += par(run("Legenda: (O) Ótimo  (B) Bom  (ED) Em desenvolvimento  (CD) Com dificuldade", { b: true, sz: 16 }), { jc: "center", antes: 100, depois: 80 });
    const W = [510, 4195, 567];
    const wa = Math.floor((UTIL - 510 - 4195 - 567) / d.areas.length);
    d.areas.forEach(() => W.push(wa));
    let linhas = lin(
      cel(W[0], par(run("Nº", { b: true, sz: 14 }), { jc: "center" })) +
      cel(W[1], par(run("ESTUDANTE/ ALUNOS (AS)", { b: true, sz: 14 }), { jc: "center" })) +
      cel(W[2], par(run("Faltas", { b: true, sz: 14 }), { jc: "center" })) +
      d.areas.map((a, i) => cel(W[3 + i], par(run(a.nome, { b: true, sz: 14 }), { jc: "center" }) + par(run(a.desc, { sz: 13 }), { jc: "center" }))).join(""),
      { cab: true });
    d.linhas.forEach((l) => {
      const notas = l.situacao
        ? cel(W[3], par(run(l.situacao, { b: true, sz: 16 }), { jc: "center" })) + W.slice(4).map((w) => cel(w, "")).join("")
        : l.notas.map((v, i) => cel(W[3 + i], par(run(v, { b: true, sz: 16 }), { jc: "center" }))).join("");
      linhas += lin(cel(W[0], par(run(l.n, { sz: 14 }), { jc: "center" })) + cel(W[1], par(run(l.nome, { sz: 14 }))) +
        cel(W[2], par(run(l.faltas, { b: true, sz: 16 }), { jc: "center" })) + notas, { h: 306 });
    });
    b += tabela(W, linhas);
    b += par(run("* Assinatura legível", { b: true, sz: 12 }));
    b += par(run(d.local, { sz: 17 }), { jc: "right", antes: 200, depois: 560, keep: true });
    // assinaturas: Diretora, Coordenadora, Orientadora (com nome) e Professores (uma linha por professor)
    const ass = (cargo, nome) => par(run(cargo, { sz: 15 }), { jc: "center", borda: true, ind: 220 }) + par(run(nome, { sz: 15 }), { jc: "center" });
    // recuos diferentes em cada linha: o Word junta parágrafos seguidos com a mesma borda e só desenharia a primeira linha
    const profsAss = Array.from({ length: Math.max(1, d.nProfs) - 1 }, (_, i) => par("", { borda: true, ind: 240 + i * 10, depois: 420 })).join("") +
      par(run("Professores (as)", { sz: 15 }), { jc: "center", borda: true, ind: 220 }) + par("", {});
    const wq = Math.floor(UTIL / 4);
    b += tabela([wq, wq, wq, UTIL - 3 * wq], lin(
      cel(wq, ass("Diretora", d.diretora), { v: "bottom" }) + cel(wq, ass("Coordenadora Pedagógica", d.coord), { v: "bottom" }) +
      cel(wq, ass("Orientadora Educacional", d.orient), { v: "bottom" }) + cel(UTIL - 3 * wq, profsAss, { v: "bottom" })), { semBorda: true });
    const sect = '<w:sectPr><w:headerReference w:type="default" r:id="rIdCab"/><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1780" w:right="567" w:bottom="567" w:left="567" w:header="400" w:footer="300" w:gutter="0"/></w:sectPr>';
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${b}${sect}</w:body></w:document>`;

    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="16"/><w:szCs w:val="16"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
    const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="708"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
    const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
    const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
    const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdEst" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rIdCfg" Type="${R}/settings" Target="settings.xml"/><Relationship Id="rIdCab" Type="${R}/header" Target="header1.xml"/></Relationships>`;
    const hdrRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/image" Target="media/brasao1.png"/><Relationship Id="rId2" Type="${R}/image" Target="media/brasao2.png"/></Relationships>`;
    const agora = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Ficha do Pré-Conselho</dc:title><dc:creator>Sistema de Pareceres - GustavoHBL</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${agora}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${agora}</dcterms:modified></cp:coreProperties>`;
    const enc = new TextEncoder();
    const t = (name, str) => ({ name, data: enc.encode(str) });
    return zip([
      t("[Content_Types].xml", ct), t("_rels/.rels", rels), t("docProps/core.xml", core),
      t("word/document.xml", doc), t("word/styles.xml", styles), t("word/settings.xml", settings),
      t("word/header1.xml", header), t("word/_rels/document.xml.rels", docRels), t("word/_rels/header1.xml.rels", hdrRels),
      { name: "word/media/brasao1.png", data: d.imgs[0].bytes }, { name: "word/media/brasao2.png", data: d.imgs[1].bytes },
    ]);
  }
  global.gerarConselhoDocx = gerarConselhoDocx;
})(typeof window !== "undefined" ? window : globalThis);
