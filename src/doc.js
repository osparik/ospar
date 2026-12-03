/*
 * Выгрузка готового заявления: DOCX и раскладка листов A4 для печати в PDF.
 *
 * DOCX собирается вручную, без библиотек. Формат .docx — это ZIP из
 * нескольких XML-файлов, и написать их оказывается дешевле, чем тащить
 * в офлайновую страницу мегабайт стороннего кода. Сжатие не используется:
 * заявление весит десятки килобайт, а «сохранение без сжатия» — легальный
 * режим ZIP, который Word открывает наравне с обычным.
 *
 * PDF получается печатью: листы раскладываются здесь по фактическим высотам
 * абзацев, поэтому в файле не появляется ни срезанного текста, ни пустот,
 * а нумерация страниц совпадает с тем, что видно в предпросмотре.
 */
(function () {
  'use strict';

  const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
  const NS_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

  const enc = new TextEncoder();
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ================= ZIP ================= */

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /** Дата и время в формате MS-DOS — два 16-битных поля заголовка ZIP. */
  function dosStamp(d) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
  }

  /**
   * Собирает ZIP из [{name, data}] без сжатия (метод 0).
   * Имена частей .docx — только ASCII, поэтому флаг UTF-8 роли не играет,
   * но выставлен: так архив корректен и для внешних инструментов.
   */
  function zip(files) {
    const stamp = dosStamp(new Date());
    const parts = [];
    const central = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034B50, true);
      lv.setUint16(4, 20, true);          // версия для распаковки
      lv.setUint16(6, 0x0800, true);      // имена в UTF-8
      lv.setUint16(8, 0, true);           // метод: без сжатия
      lv.setUint16(10, stamp.time, true);
      lv.setUint16(12, stamp.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      parts.push(local, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, stamp.time, true);
      cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + data.length;
    }

    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    const all = parts.concat(central, [end]);
    const total = all.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of all) { out.set(p, at); at += p.length; }
    return out;
  }

  /* ================= DOCX ================= */

  // Размеры в твипах (1/20 пункта). Поля — по ГОСТ Р 7.0.97 для документов,
  // подаваемых в суд: слева 30 мм под подшивку, справа 15, сверху и снизу 20.
  const PAGE = { w: 11906, h: 16838, top: 1134, right: 850, bottom: 1134, left: 1701 };
  const INDENT = 709;          // абзацный отступ 1,25 см
  const LINE = 360;            // полуторный интервал

  const ALIGN = { justify: 'both', center: 'center', right: 'right', left: 'left' };

  function signatureParts(p){const parts=String(p.text||'').split('\t');return /^(sign|.*signature)$/.test(p.blockId||'')&&parts.length===3&&/_{3,}/.test(parts[1])?parts:null;}
  function signatureXml(p,format){
    const parts=signatureParts(p),page=format?format.page:PAGE,width=page.w-page.left-page.right,side=Math.floor(width*.4),widths=[side,width-2*side,side];
    const F=globalThis.ZFormat,image=F?.fitSignature(F.signatureFor(p,format),widths[1]*635);
    const cells=parts.map((text,i)=>{const cell={...p,text,align:['left','center','right'][i],signatureCell:true};
      const paragraph=globalThis.ZFormat?formattedParagraph(cell,format,i===1?image:null):paragraphXml(cell,null);
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${paragraph}</w:tc>`;}).join('');
    const borders=['top','left','bottom','right','insideH','insideV'].map(k=>`<w:${k} w:val="nil"/>`).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr></w:tbl>`;
  }
  function paragraphXml(p, format) {
    if(signatureParts(p))return signatureXml(p,format);
    if (format) return formattedParagraph(p, format);
    const jc = ALIGN[p.align] || 'both';
    // Красная строка нужна только в связном тексте: в шапке, заголовке
    // и подписи она разъезжается.
    const indent = !p.signatureCell && (jc === 'both' || jc === 'left') ? `<w:ind w:firstLine="${INDENT}"/>` : '';
    const pPr = `<w:pPr><w:spacing w:after="0" w:line="${LINE}" w:lineRule="auto"/>` +
      `<w:jc w:val="${jc}"/>${indent}</w:pPr>`;

    if (!p.text.trim()) return `<w:p>${pPr}</w:p>`;

    const rPr = p.bold ? '<w:rPr><w:b/></w:rPr>' : '';
    const runs = String(p.text).split('\t')
      .map((chunk, i) => (i ? '<w:r><w:tab/></w:r>' : '') +
        `<w:r>${rPr}<w:t xml:space="preserve">${esc(chunk)}</w:t></w:r>`)
      .join('');
    return `<w:p>${pPr}${runs}</w:p>`;
  }

  function signatureRun(image, id) {
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
      `<wp:extent cx="${image.width}" cy="${image.height}"/><wp:docPr id="${id}" name="Signature"/>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Signature"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="rIdSignature"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${image.width}" cy="${image.height}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }
  function formattedParagraph(p, format, signatureImage) {
    const F = globalThis.ZFormat, s = F.style(p, format);
    const indent = s.firstLine < 0 ? `w:hanging="${-s.firstLine}"` : `w:firstLine="${s.firstLine}"`;
    const pPr = `<w:pPr><w:spacing w:before="${s.before}" w:after="${s.after}" w:line="${s.line}" w:lineRule="${s.lineRule}"/>` +
      `<w:jc w:val="${ALIGN[s.align] || 'both'}"/><w:ind w:left="${s.left}" w:right="${s.right}" ${indent}/></w:pPr>`;
    const rPr = `<w:rPr><w:rFonts w:ascii="${esc(s.font)}" w:hAnsi="${esc(s.font)}" w:cs="${esc(s.font)}"/>` +
      `<w:sz w:val="${Math.round(s.size*2)}"/><w:szCs w:val="${Math.round(s.size*2)}"/>` +
      (s.bold ? '<w:b/>' : '') + (s.italic ? '<w:i/>' : '') + (s.underline ? '<w:u w:val="single"/>' : '') + '</w:rPr>';
    const run = text => String(text).split('\t').map((t,i)=>(i?'<w:r><w:tab/></w:r>':'') + `<w:r>${rPr}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`).join('');
    const image = signatureImage===undefined?F.signatureFor(p, format):signatureImage;
    let runs = run(p.text);
    if (image) {
      const match = /_{3,}/.exec(p.text);
      runs = run(p.text.slice(0,match.index)) + signatureRun(image, p.pictureId || 1) + run(p.text.slice(match.index+match[0].length));
    }
    return `<w:p>${pPr}${runs}</w:p>`;
  }

  const CELL_ALIGN = { left: 'left', right: 'right', center: 'center' };

  /**
   * Таблица DOCX. Ширины колонок заданы долями полосы набора: Word умеет
   * авторазметку, но тогда узкая графа «Дней» растягивается на треть листа.
   * Шапка помечена tblHeader — при переносе на следующий лист она повторится.
   */
  function tableWidths(t, width) {
    const weights = t.head.map((_, i) => Number(t.widths?.[i]) > 0 ? Number(t.widths[i]) : 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let used = 0;
    return weights.map((weight, i) => {
      const next = i === weights.length - 1 ? width : Math.round(width * weights.slice(0, i + 1).reduce((a,b)=>a+b,0) / total);
      const value = next - used; used = next; return value;
    });
  }

  function tableXml(t, format) {
    const page = format ? format.page : PAGE;
    const width = page.w - page.left - page.right;
    const widths = tableWidths(t, width);

    const cell = (text, i, opts) => {
      const jc = CELL_ALIGN[(t.align || [])[i]] || 'left';
      const rPr = opts && opts.bold ? '<w:rPr><w:b/></w:rPr>' : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>` +
        `<w:p><w:pPr><w:spacing w:after="0" w:line="${format ? format.roles.body.line : 240}" w:lineRule="${format ? format.roles.body.lineRule : 'auto'}"/>` +
        `<w:jc w:val="${jc}"/><w:wordWrap w:val="1"/></w:pPr>` +
        `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p></w:tc>`;
    };

    const row = (cells, opts) =>
      '<w:tr>' + (opts && opts.header ? '<w:trPr><w:tblHeader/></w:trPr>' : '') +
      cells.map((c, i) => cell(c, i, opts)).join('') + '</w:tr>';

    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');

    return '<w:tbl>' +
      `<w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${borders}</w:tblBorders>` +
      '<w:tblCellMar><w:left w:w="57" w:type="dxa"/><w:right w:w="57" w:type="dxa"/></w:tblCellMar>' +
      '</w:tblPr>' +
      '<w:tblGrid>' + widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('') + '</w:tblGrid>' +
      row(t.head, { header: true, bold: true }) +
      t.rows.map((r) => row(r)).join('') +
      (t.total ? row(t.total, { bold: true }) : '') +
      '</w:tbl>' +
      // После таблицы Word требует абзац, иначе следующая таблица слипается
      // с предыдущей в одну.
      '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>';
  }

  function documentXml(paras, format) {
    const page = format ? format.page : PAGE;
    const body = paras.map((p,i) => (p.kind === 'table' ? tableXml(p, format) : paragraphXml(Object.assign({},p,{pictureId:i+1}), format))).join('');
    const sect = '<w:sectPr>' +
      ((!format || format.pageNumbers) ? '<w:footerReference w:type="default" r:id="rId2"/>' : '') +
      `<w:pgSz w:w="${page.w}" w:h="${page.h}"/>` +
      `<w:pgMar w:top="${page.top}" w:right="${page.right}" w:bottom="${page.bottom}" ` +
      `w:left="${page.left}" w:header="708" w:footer="708" w:gutter="0"/>` +
      '</w:sectPr>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${sect}</w:body></w:document>`;
  }

  const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:styles xmlns:w="${NS_W}">` +
    '<w:docDefaults><w:rPrDefault><w:rPr>' +
    '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>' +
    '<w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="ru-RU"/>' +
    '</w:rPr></w:rPrDefault>' +
    `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="${LINE}" w:lineRule="auto"/></w:pPr></w:pPrDefault>` +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '</w:styles>';

  // Номер страницы в колонтитуле — поле PAGE: Word пересчитывает его сам,
  // и нумерация остаётся верной после любой правки текста.
  const FOOTER_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:ftr xmlns:w="${NS_W}" xmlns:r="${NS_R}">` +
    '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    '<w:r><w:t>1</w:t></w:r>' +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
    '</w:p></w:ftr>';

  const CONTENT_TYPES =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<Types xmlns="${NS_CT}">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>';

  const ROOT_RELS =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<Relationships xmlns="${NS_REL}">` +
    `<Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="word/document.xml"/>` +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    `<Relationship Id="rId3" Type="${NS_R}/extended-properties" Target="docProps/app.xml"/>` +
    '</Relationships>';

  const DOC_RELS =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<Relationships xmlns="${NS_REL}">` +
    `<Relationship Id="rId1" Type="${NS_R}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId2" Type="${NS_R}/footer" Target="footer1.xml"/>` +
    '</Relationships>';

  function coreXml(title) {
    const iso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${esc(title)}</dc:title>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
      `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
      '</cp:coreProperties>';
  }

  const APP_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
    '<Application>Конструктор заявлений</Application></Properties>';

  /** Готовый .docx как Uint8Array. */
  function docxBytes(paras, title, presentation) {
    const F = globalThis.ZFormat;
    const normalized = F && F.normalize(presentation);
    const format = normalized && Object.assign(normalized, {signature:F.cleanImage(presentation.signature),signatureOwner:presentation.signatureOwner});
    const image = format && paras.some(p=>F.signatureFor(p,format)) ? format.signature : null;
    const ext = image && image.dataUrl.startsWith('data:image/png;') ? 'png' : 'jpeg';
    const types = image ? CONTENT_TYPES.replace('</Types>', `<Default Extension="${ext}" ContentType="image/${ext}"/></Types>`) : CONTENT_TYPES;
    const rels = image ? DOC_RELS.replace('</Relationships>', `<Relationship Id="rIdSignature" Type="${NS_R}/image" Target="media/signature.${ext}"/></Relationships>`) : DOC_RELS;
    const style = format ? format.roles.body : null;
    const styles = style ? STYLES_XML.replace(/Times New Roman/g, esc(style.font)).replace(/w:val="28"/g, `w:val="${Math.round(style.size*2)}"`) : STYLES_XML;
    const files = [
      { name: '[Content_Types].xml', data: types },
      { name: '_rels/.rels', data: ROOT_RELS },
      { name: 'docProps/core.xml', data: coreXml(title || 'Заявление') },
      { name: 'docProps/app.xml', data: APP_XML },
      { name: 'word/_rels/document.xml.rels', data: rels },
      { name: 'word/document.xml', data: documentXml(paras, format) },
      { name: 'word/styles.xml', data: styles },
      { name: 'word/footer1.xml', data: FOOTER_XML }
    ];
    if (image) files.push({name:`word/media/signature.${ext}`,data:Uint8Array.from(atob(image.dataUrl.split(',')[1]), c=>c.charCodeAt(0))});
    return zip(files);
  }

  /* ================= листы A4 для печати ================= */

  const MM = 3.7795275591;                     // px в мм при 96 dpi
  const SHEET = { w: 210, h: 297, top: 20, right: 15, bottom: 20, left: 30 };
  const CONTENT_H = SHEET.h - SHEET.top - SHEET.bottom;

  const paraHtml = (p, i) =>
    `<p class="dp ${p.align}${p.bold ? ' b' : ''}" data-i="${i}">${esc(p.text) || '&nbsp;'}</p>`;

  const cellsHtml = (cells, align, tag) => cells
    .map((c, i) => `<${tag} class="${(align || [])[i] || 'left'}">${esc(c)}</${tag}>`).join('');

  /** Таблица целиком — для предпросмотра, где резать по страницам не нужно. */
  const tableStyle = f => f ? ` style="font-family:'${esc(f.roles.body.font)}';font-size:${f.roles.body.size}pt;line-height:${f.roles.body.lineRule==='auto'?f.roles.body.line/240:f.roles.body.line/20+'pt'}"` : '';
  const tableStart = (t, format) => '<table class="dt"' + tableStyle(format) + '><colgroup>' +
    tableWidths(t, 10000).map(width => `<col style="width:${width/100}%">`).join('') + '</colgroup>';
  const tableHtml = (t, format) =>
    tableStart(t, format) + '<thead><tr>' + cellsHtml(t.head, t.align, 'th') + '</tr></thead><tbody>' +
    t.rows.map((r) => '<tr>' + cellsHtml(r, t.align, 'td') + '</tr>').join('') +
    (t.total ? '<tr class="tot">' + cellsHtml(t.total, t.align, 'td') + '</tr>' : '') +
    '</tbody></table>' + (t.note ? `<p class="dnote">${esc(t.note)}</p>` : '');

  /**
   * Материал документа, разложенный на неделимые куски: абзац или одна
   * строка таблицы. Строка — минимальная единица переноса, поэтому длинная
   * таблица разрывается между листами, а не вылезает за обрез целиком.
   */
  function flow(paras) {
    const items = [];
    paras.forEach((p, i) => {
      if (p.kind !== 'table') { items.push({ type: 'p', p: p, i: i }); return; }
      const rows = p.rows.concat(p.total ? [p.total] : []);
      rows.forEach((r, n) => items.push({
        type: 'row', table: p, cells: r, first: n === 0,
        total: !!p.total && n === rows.length - 1
      }));
      if (p.note) items.push({ type: 'p', p: { text: p.note, align: 'left', bold: false, note: true }, i: i });
    });
    return items;
  }

  /** Один кусок в разметку. Строка таблицы меряется вместе с шапкой. */
  function itemHtml(item, withHead, format) {
    if (item.type === 'p') {
      return item.p.note
        ? `<p class="dnote">${esc(item.p.text)}</p>`
        : globalThis.ZFormat ? globalThis.ZFormat.paragraphHtml(item.p, format, esc(item.p.text)) : paraHtml(item.p, item.i);
    }
    const t = item.table;
    return tableStart(t, format) + '<thead><tr>' +
      cellsHtml(t.head, t.align, 'th') + '</tr></thead><tbody><tr' +
      (item.total ? ' class="tot"' : '') + '>' + cellsHtml(item.cells, t.align, 'td') +
      '</tr></tbody></table>';
  }

  /**
   * Раскладка по листам. Высоты не прикидываются, а измеряются: абзацы
   * рендерятся в скрытом контейнере той же ширины, и только потом
   * распределяются по страницам. Иначе на длинных заявлениях накапливается
   * ошибка и последняя строка листа уезжает под обрез.
   */
  function buildSheets(paras, opts) {
    const doc = (opts && opts.document) || globalThis.document;
    const items = flow(paras);
    const F = globalThis.ZFormat, format = opts && opts.format;
    const page = format ? format.page : PAGE;
    const sheet = format ? {w:page.w/20*25.4/72,h:page.h/20*25.4/72,top:page.top/20*25.4/72,right:page.right/20*25.4/72,bottom:page.bottom/20*25.4/72,left:page.left/20*25.4/72} : SHEET;

    const box = doc.createElement('div');
    box.className = 'docmeasure';
    box.style.width = (sheet.w - sheet.left - sheet.right) + 'mm';
    // Каждый кусок меряется отдельной обёрткой: у строки таблицы своя высота,
    // а шапка добавляется к первой строке на листе, и её высоту надо знать.
    box.innerHTML = items.map((it) => '<div class="mi">' + itemHtml(it, false, format) + '</div>').join('');
    doc.body.appendChild(box);

    const heights = [...box.children].map((n) => n.getBoundingClientRect().height);
    // Высота одной только шапки таблицы — цена переноса на новый лист.
    const headBox = doc.createElement('div');
    headBox.className = 'docmeasure';
    headBox.style.width = (sheet.w - sheet.left - sheet.right) + 'mm';
    headBox.innerHTML = items.map((it) => '<div class="mi">' +
      (it.type === 'row' ? tableStart(it.table, format) + '<thead><tr>' +
        cellsHtml(it.table.head, it.table.align, 'th') + '</tr></thead></table>' : '') + '</div>').join('');
    doc.body.appendChild(headBox);
    const headHeights = [...headBox.children].map((n) => n.getBoundingClientRect().height);

    box.remove();
    headBox.remove();

    const limit = (sheet.h - sheet.top - sheet.bottom) * MM;
    const pages = [[]];
    let used = 0;

    for (let i = 0; i < items.length; i++) {
      const isFirstOnPage = pages[pages.length - 1].length === 0;
      // Строке таблицы, открывающей лист, нужна ещё и шапка.
      const extra = items[i].type === 'row' && isFirstOnPage ? headHeights[i] : 0;
      const h = heights[i] + (items[i].type === 'row' && !items[i].first ? -headHeights[i] : 0);
      if (used > 0 && used + h + extra > limit) { pages.push([]); used = extra; }
      pages[pages.length - 1].push(i);
      used += h + (pages[pages.length - 1].length === 1 ? extra : 0);
    }

    const total = pages.length;
    const sheetStyle = format ? F.pageCss(format) + `max-width:none;min-height:${sheet.h}mm;` : '';
    return (format ? `<style>@media print{@page{size:${sheet.w}mm ${sheet.h}mm;margin:0}}</style>` : '') + pages.map((idx, n) =>
      `<section class="sheet" style="${esc(sheetStyle)}"><div class="sheetbody">` + renderPage(items, idx, format) + '</div>' +
      ((!format || format.pageNumbers) ? `<div class="sheetnum">${n + 1} из ${total}</div>` : '') + '</section>').join('');
  }

  /** Соседние строки одной таблицы собираются обратно в одну таблицу с шапкой. */
  function renderPage(items, idx, format) {
    const out = [];
    let open = null;
    const close = () => {
      if (!open) return;
      out.push(tableStart(open.t, format) + '<thead><tr>' + cellsHtml(open.t.head, open.t.align, 'th') +
        '</tr></thead><tbody>' + open.rows.join('') + '</tbody></table>');
      open = null;
    };

    for (const i of idx) {
      const item = items[i];
      if (item.type === 'row') {
        if (!open || open.t !== item.table) { close(); open = { t: item.table, rows: [] }; }
        open.rows.push('<tr' + (item.total ? ' class="tot"' : '') + '>' +
          cellsHtml(item.cells, item.table.align, 'td') + '</tr>');
      } else {
        close();
        out.push(itemHtml(item, false, format));
      }
    }
    close();
    return out.join('');
  }

  /* ================= сохранение файла ================= */

  function download(bytes, filename, mime) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /** Имя файла без символов, запрещённых в Windows. */
  const safeName = (s) => String(s || 'Заявление').replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 90) || 'Заявление';

  globalThis.ZDoc = {
    zip, crc32, docxBytes, documentXml, tableXml, buildSheets, tableHtml, flow, download, safeName,
    SHEET, CONTENT_H, MM,
    DOCX_MIME: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  };
})();
