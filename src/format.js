/* Оформление импортируется отдельно от текста. Ни XML формы, ни её реквизиты,
 * ни имена файлов не сохраняются здесь. Изображение выбирает пользователь. */
(function () {
  'use strict';
  const BASE = { font: 'Times New Roman', size: 14, bold: false, italic: false, underline: false,
    align: 'justify', before: 0, after: 0, line: 360, lineRule: 'auto', firstLine: 709, left: 0, right: 0 };
  const PAGE = { w: 11906, h: 16838, top: 1134, right: 850, bottom: 1134, left: 1701 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const children = (n, name) => Array.from(n && n.childNodes || []).filter(x => x.nodeType === 1 && (!name || x.localName === name));
  const child = (n, name) => children(n, name)[0];
  const all = (n, name) => Array.from(n ? n.getElementsByTagNameNS('*', name) : []);
  const attr = (n, name) => {
    const a = Array.from(n && n.attributes || []).find(x => x.localName === name);
    return a ? a.value : null;
  };
  const xml = text => {
    const d = new DOMParser().parseFromString(text, 'application/xml');
    if (all(d, 'parsererror').length) throw new Error('не удалось прочитать оформление XML');
    return d;
  };
  const bounded = (v, fallback, min, max) => Number.isFinite(Number(v)) && v !== null && v !== ''
    ? Math.max(min, Math.min(max, Number(v))) : fallback;
  const bool = n => !!n && !['0', 'false', 'off'].includes(attr(n, 'val'));

  function cleanStyle(s) {
    s = s || {};
    const out = Object.assign({}, BASE);
    if (typeof s.font === 'string' && /^[\p{L}\p{N} ._+()-]{1,80}$/u.test(s.font)) out.font = s.font;
    out.size = bounded(s.size, BASE.size, 6, 72);
    for (const k of ['bold', 'italic', 'underline']) out[k] = s[k] === true;
    if (['left', 'right', 'center', 'justify'].includes(s.align)) out.align = s.align;
    for (const k of ['before', 'after', 'left', 'right']) out[k] = bounded(s[k], BASE[k], 0, 4000);
    out.firstLine = bounded(s.firstLine, BASE.firstLine, -2000, 4000);
    out.lineRule = ['auto', 'exact', 'atLeast'].includes(s.lineRule) ? s.lineRule : 'auto';
    out.line = bounded(s.line, BASE.line, 20, 4000);
    return out;
  }
  function normalize(f) {
    if (!f || f.version !== 1) return null;
    const page = {};
    for (const k of ['w', 'h']) page[k] = bounded(f.page && f.page[k], PAGE[k], 4000, 30000);
    for (const k of ['top', 'right', 'bottom', 'left']) page[k] = bounded(f.page && f.page[k], PAGE[k], 0, 5000);
    if (page.left + page.right > page.w - 2000 || page.top + page.bottom > page.h - 2000) Object.assign(page, PAGE);
    const roles = {};
    for (const k of ['body', 'header', 'title', 'signature']) roles[k] = cleanStyle(f.roles && f.roles[k]);
    return { version: 1, page, roles, pageNumbers: f.pageNumbers === true };
  }
  const ownerKey = s => String(s || '').toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  function cleanImage(s) {
    if (!s || typeof s.dataUrl !== 'string' || s.dataUrl.length > 400000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(s.dataUrl)) return null;
    return { dataUrl: s.dataUrl, width: bounded(s.width, 1440000, 10000, 5000000), height: bounded(s.height, 720000, 10000, 3000000) };
  }
  function presentation(kase, profile) {
    const f = normalize(kase && kase.presentation);
    if (!f) return null;
    const saved = kase.presentation;
    const owner = ownerKey(kase.managerName || (profile || {}).name);
    f.signature = owner && owner === ownerKey(saved.signatureOwner) ? cleanImage(saved.signature) : null;
    f.signatureOwner = f.signature ? saved.signatureOwner : '';
    return f;
  }
  // Вызывается при КАЖДОМ импорте, включая форму без подписи: старое факсимиле
  // нельзя оставлять прикреплённым к другому управляющему.
  function attach(kase, imported, index, manager) {
    const f = normalize(imported.format);
    if (!f) { kase.presentation = null; return; }
    const signature = Number.isInteger(index) && index >= 0 && manager ? cleanImage(imported.images[index]) : null;
    kase.presentation = Object.assign(f, { signature, signatureOwner: signature ? String(manager).trim() : '' });
  }

  function runProps(n, theme) {
    const out = {}, fonts = child(n, 'rFonts');
    const face = attr(fonts, 'ascii') || attr(fonts, 'hAnsi');
    if (face) out.font = face;
    else {
      const key = attr(fonts, 'asciiTheme') || attr(fonts, 'hAnsiTheme');
      if (key) out.font = theme[/^major/.test(key) ? 'major' : 'minor'] || BASE.font;
    }
    const sz = attr(child(n, 'sz'), 'val');
    if (sz != null) out.size = Number(sz) / 2;
    for (const [tag, key] of [['b','bold'], ['i','italic']]) if (child(n, tag)) out[key] = bool(child(n, tag));
    if (child(n, 'u')) out.underline = attr(child(n, 'u'), 'val') !== 'none';
    return out;
  }
  function paraProps(n) {
    const out = {}, spacing = child(n, 'spacing'), ind = child(n, 'ind');
    const jc = attr(child(n, 'jc'), 'val');
    if (jc) out.align = {both:'justify',distribute:'justify',start:'left',end:'right'}[jc] || jc;
    for (const k of ['before', 'after', 'line']) if (attr(spacing, k) != null) out[k] = Number(attr(spacing, k));
    if (attr(spacing, 'lineRule')) out.lineRule = attr(spacing, 'lineRule');
    for (const k of ['firstLine', 'left', 'right']) if (attr(ind, k) != null) out[k] = Number(attr(ind, k));
    if (attr(ind, 'hanging') != null) out.firstLine = -Number(attr(ind, 'hanging'));
    return out;
  }
  function dominant(values, fallback) {
    const counts = new Map();
    for (const [s, weight] of values) {
      const key = JSON.stringify(s);
      counts.set(key, (counts.get(key) || 0) + weight);
    }
    const winner = [...counts].sort((a,b) => b[1] - a[1])[0];
    return winner ? JSON.parse(winner[0]) : fallback;
  }
  async function read(bytes) {
    const I = globalThis.ZImport;
    const part = async name => {
      const e = I.findEntry(bytes, name);
      return e ? new TextDecoder().decode(await I.inflate(e)) : '';
    };
    const raw = await part('word/document.xml');
    if (!raw) throw new Error('в файле нет документа Word');
    const d = xml(raw), styles = xml(await part('word/styles.xml') || '<styles/>');
    const themeDoc = xml(await part('word/theme/theme1.xml') || '<theme/>');
    const theme = {};
    for (const key of ['major', 'minor']) theme[key] = attr(child(all(themeDoc, key + 'Font')[0], 'latin'), 'typeface');
    const defaults = all(styles, 'docDefaults')[0];
    // Word's absent paragraph properties mean zero spacing/indent, not our fallback design.
    const base = Object.assign({}, BASE, {size:11, firstLine:0, line:240},
      paraProps(child(child(defaults, 'pPrDefault'), 'pPr')), runProps(child(child(defaults, 'rPrDefault'), 'rPr'), theme));
    const styleMap = new Map(all(styles, 'style').map(s => [attr(s, 'styleId'), s]));
    const normal = all(styles, 'style').find(s => attr(s, 'type') === 'paragraph' && attr(s, 'default') === '1');
    function resolve(id, seen = new Set()) {
      if (!id || seen.has(id)) return {};
      seen.add(id);
      const s = styleMap.get(id);
      return Object.assign({}, resolve(attr(child(s, 'basedOn'), 'val'), seen), paraProps(child(s, 'pPr')), runProps(child(s, 'rPr'), theme));
    }
    const paragraphs = all(d, 'p').map(p => {
      const text = all(p, 't').map(t => t.textContent).join('');
      const pp = child(p, 'pPr');
      const style = Object.assign({}, base, resolve(attr(normal, 'styleId')), resolve(attr(child(pp, 'pStyle'), 'val')), paraProps(pp));
      const runs = all(p, 'r').map(r => {
        const rpr = child(r, 'rPr');
        return [Object.assign({}, style, resolve(attr(child(rpr, 'rStyle'), 'val')), runProps(rpr, theme)), Math.max(1, all(r, 't').map(t=>t.textContent).join('').length)];
      });
      return { node: p, text, style: cleanStyle(dominant(runs, style)) };
    });
    const titleAt = paragraphs.findIndex(p => /^(ЗАЯВЛЕНИЕ|ХОДАТАЙСТВО|ПРЕДЛОЖЕНИЕ)\s*$/i.test(p.text.trim()));
    const body = paragraphs.filter((p,i) => p.text.length > 100 && (titleAt < 0 || i > titleAt) && p.style.align !== 'right');
    const bodyStyle = dominant(body.map(p=>[p.style,p.text.length]), cleanStyle(base));
    const headerStyle = dominant(paragraphs.filter((p,i)=>p.text.trim() && titleAt > 0 && i < titleAt).map(p=>[p.style,p.text.length]), Object.assign({},bodyStyle,{align:'right',firstLine:0}));
    const titleStyle = titleAt >= 0 ? paragraphs[titleAt].style : Object.assign({},bodyStyle,{align:'center',firstLine:0,bold:true});
    const managerParas = paragraphs.filter((p,i)=>i > paragraphs.length/2 && /управляющ/i.test(p.text) && p.text.length < 140);
    const signatureStyle = managerParas.length ? managerParas[managerParas.length-1].style : Object.assign({},bodyStyle,{align:'left',firstLine:0});
    const section = all(d, 'sectPr').pop(), pg = child(section,'pgSz'), margins = child(section,'pgMar');
    const page = {};
    for (const k of ['w','h']) page[k] = Number(attr(pg,k)) || PAGE[k];
    for (const k of ['top','right','bottom','left']) page[k] = attr(margins,k) == null ? PAGE[k] : Number(attr(margins,k));
    const relDoc = xml(await part('word/_rels/document.xml.rels') || '<Relationships/>');
    const rels = new Map(all(relDoc, 'Relationship').map(r=>[attr(r,'Id'),r]));
    let pageNumbers = false;
    for (const r of rels.values()) if (/\/footer$/.test(attr(r,'Type') || '') && attr(r,'TargetMode') !== 'External') {
      const target = attr(r,'Target');
      if (/^[\w/-]+\.xml$/.test(target || '') && !target.includes('..')) pageNumbers = pageNumbers || /\bPAGE\b/.test(await part('word/' + target));
    }
    const images = [], warnings = [];
    const sources = [{doc:d,rels}];
    for (const r of rels.values()) {
      const target = attr(r,'Target') || '';
      if (!/\/(header|footer)$/.test(attr(r,'Type') || '') || attr(r,'TargetMode') === 'External' || !/^[\w-]+\.xml$/.test(target)) continue;
      const content = await part('word/' + target);
      if (!content) continue;
      const links = xml(await part('word/_rels/' + target + '.rels') || '<Relationships/>');
      sources.push({doc:xml(content),rels:new Map(all(links,'Relationship').map(x=>[attr(x,'Id'),x]))});
    }
    const refs = sources.flatMap(source=>all(source.doc,'blip').map(n=>({node:n,id:attr(n,'embed'),rels:source.rels})).concat(all(source.doc,'imagedata').map(n=>({node:n,id:attr(n,'id'),rels:source.rels}))));
    for (const {node,id,rels:imageRels} of refs) {
      const r = imageRels.get(id), target = attr(r,'Target') || '';
      if (!r || attr(r,'TargetMode') === 'External' || !/\/image$/.test(attr(r,'Type') || '')) continue;
      const path = target.startsWith('/word/') ? target.slice(1) : 'word/' + target.replace(/^\.\//,'');
      if (!/^word\/media\/[^/]+\.(png|jpe?g)$/i.test(path)) { warnings.push('Некоторые изображения не поддерживаются: нужны PNG или JPEG.'); continue; }
      const entry = I.findEntry(bytes,path); if (!entry) continue;
      const data = await I.inflate(entry);
      if (data.length > 280000) { warnings.push('Изображение больше 280 КБ: подпись не перенесена.'); continue; }
      const png = data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71;
      const jpg = data[0] === 255 && data[1] === 216;
      if (!png && !jpg) continue;
      let container = node;
      while (container.parentNode && !['inline','anchor','shape'].includes(container.localName)) container = container.parentNode;
      const extent = all(container,'extent')[0];
      let width = Number(attr(extent,'cx')), height = Number(attr(extent,'cy'));
      if (!width || !height) {
        const css = attr(container,'style') || '';
        const length = key => { const m = new RegExp(key + ':\\s*([\\d.]+)(pt|in|cm|mm)').exec(css); return m ? Number(m[1])*({pt:12700,in:914400,cm:360000,mm:36000}[m[2]]) : 0; };
        width = length('width'); height = length('height');
      }
      let binary = ''; for (let i=0;i<data.length;i+=8192) binary += String.fromCharCode(...data.subarray(i,i+8192));
      const image = cleanImage({dataUrl:'data:image/' + (png?'png':'jpeg') + ';base64,' + btoa(binary),width:width||1440000,height:height||720000});
      if (image && !images.some(x=>x.dataUrl===image.dataUrl)) images.push(image);
      if (images.length === 8) { warnings.push('Показаны первые восемь изображений формы.'); break; }
    }
    return { format: normalize({version:1,page,roles:{body:bodyStyle,header:headerStyle,title:titleStyle,signature:signatureStyle},pageNumbers}), images, warnings:[...new Set(warnings)] };
  }

  function role(p) {
    if (/header/.test(p.blockId || '')) return 'header';
    if (/title/.test(p.blockId || '')) return 'title';
    if (/^(sign|.*signature)$/.test(p.blockId || '')) return 'signature';
    return 'body';
  }
  function style(p, f) {
    if(p.signatureCell){const s=style({...p,signatureCell:false},f);return {...s,align:p.align||'left',firstLine:0,left:0,right:0};}
    const imported = normalize(f);
    if (!imported) return Object.assign({},BASE,{align:p.align||'justify',bold:!!p.bold,firstLine:['right','center'].includes(p.align)?0:BASE.firstLine});
    const r = role(p), s = Object.assign({},imported.roles[r]);
    // Explicit formatting in the editor still wins for free-form paragraphs.
    if (!p.blockId || p.freeStyle) { s.align = p.align || s.align; s.bold = !!p.bold; }
    else if (r === 'body' && p.align && p.align !== 'justify') { s.align=p.align; s.firstLine=0; }
    if (p.bold) s.bold = true;
    return s;
  }
  function css(p, f) {
    const s = style(p,f);
    return `font-family:'${s.font}';font-size:${s.size}pt;font-weight:${s.bold?700:400};font-style:${s.italic?'italic':'normal'};text-decoration:${s.underline?'underline':'none'};text-align:${s.align};line-height:${s.lineRule==='auto'?s.line/240:s.line/20+'pt'};margin:${s.before/20}pt ${s.right/20}pt ${s.after/20}pt ${s.left/20}pt;text-indent:${s.firstLine/20}pt;`;
  }
  function signatureParts(p){const parts=String(p.text||'').split('\t');return role(p)==='signature'&&parts.length===3&&/_{3,}/.test(parts[1])?parts:null;}
  function signatureFor(p, f) { return role(p)==='signature' && /_{3,}/.test(p.text || '') && f && f.signatureOwner && ownerKey(p.text).includes(ownerKey(f.signatureOwner)) ? cleanImage(f.signature) : null; }
  function fitSignature(image,maxWidth){const s=cleanImage(image);if(!s||s.width<=maxWidth)return s;return {...s,width:Math.floor(maxWidth),height:Math.round(s.height*maxWidth/s.width)};}
  function imageHtml(s) {
    s = cleanImage(s); if (!s) return '';
    return `<img alt="Факсимильная подпись" src="${s.dataUrl}" style="width:${s.width/12700}pt;height:${s.height/12700}pt;max-width:100%;object-fit:contain;vertical-align:middle" contenteditable="false">`;
  }
  function paragraphHtml(p,f,text) {
    const sig = signatureFor(p,f),parts=signatureParts(p);
    if(parts){const html=String(text).split('\t'),page=normalize(f)?.page||PAGE,fitted=fitSignature(sig,(page.w-page.left-page.right)*.2*635);return `<p class="signature-row left" style="${esc(css({...p,signatureCell:true,align:'left'},f))}display:grid;grid-template-columns:40% 20% 40%;align-items:center;break-inside:avoid"><span data-signature-part="role" style="text-align:left;overflow-wrap:anywhere;padding-right:6pt">${html[0]}</span><span data-signature-part="image" style="text-align:center">${fitted?imageHtml(fitted):html[1]}</span><span data-signature-part="name" style="text-align:right;overflow-wrap:anywhere;padding-left:6pt">${html[2]}</span></p>`;}
    const value = sig ? text.replace(/_{3,}/,imageHtml(sig)) : text;
    const effective = style(p, f);
    return `<p class="${effective.align}${effective.bold?' b':''}" style="${esc(css(p,f))}">${value||'&nbsp;'}</p>`;
  }
  function pageCss(f) {
    f=normalize(f); if(!f) return '';
    const p=f.page;
    return `box-sizing:border-box;width:${p.w/20}pt;max-width:100%;padding:${p.top/20}pt ${p.right/20}pt ${p.bottom/20}pt ${p.left/20}pt;`;
  }
  function importHtml(imported, manager) {
    const f = imported.format, images = imported.images;
    const selected = manager && images.length === 1 ? 0 : -1;
    return `<h4>Оформление документа</h4><p>${esc(f.roles.body.font)}, ${f.roles.body.size} пт; интервалы, отступы и поля — из формы.</p>
      <p>Выберите именно факсимиле управляющего. Логотипы и печати не следует использовать как подпись.</p>
      <label for="imp-signature">Подпись для этого дела${manager ? ' — ' + esc(manager) : ''}</label>
      <select id="imp-signature" ${manager ? '' : 'disabled'}>
        <option value="-1" ${selected === -1 ? 'selected' : ''}>Без факсимильной подписи</option>
        ${images.map((im,i)=>`<option value="${i}" ${i===selected?'selected':''}>Изображение ${i+1}</option>`).join('')}
      </select>
      ${images.map((im,i)=>`<div style="display:inline-block;margin:12px;padding:10px;background:white;color:black;border:1px solid #ccc"><p>Изображение ${i+1}</p>${imageHtml(im)}</div>`).join('')}
      ${!images.length ? '<p>Поддерживаемых изображений в форме не найдено. Прежняя подпись этого дела будет снята.</p>' : ''}
      ${!manager ? '<p>ФУ в форме не определён: факсимиле не будет добавлено.</p>' : ''}
      ${imported.warnings.map(w=>`<p>${esc(w)}</p>`).join('')}
      <p>Изображение сохраняется только в этом деле, в вашем браузере. При смене ФУ подпись отключается.</p>`;
  }
  globalThis.ZFormat = {importHtml,read,normalize,presentation,attach,style,css,role,signatureFor,signatureParts,fitSignature,imageHtml,paragraphHtml,pageCss,cleanImage,esc};
})();
