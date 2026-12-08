/*
 * Интерфейс конструктора.
 *
 * Устройство: данные вводятся один раз в карточке дела и карточке сделки,
 * дальше человек только отвечает на вопросы и отмечает блоки, а текст
 * собирается сам. Поэтому основной экран — не редактор, а анкета: формы
 * и переключатели слева, готовый документ справа.
 *
 * Разметка перерисовывается целиком на смену экрана и на смену ответа,
 * влияющего на состав полей. Набор текста перерисовку не вызывает — иначе
 * каретка прыгала бы на каждой букве.
 */
(function () {
  'use strict';

  const D = globalThis.ZData;
  const S = globalThis.ZStore;
  const X = globalThis.ZDoc;
  const IMP = globalThis.ZImport;
  const F = globalThis.ZFormat;
  const formatOf = c => F.presentation(c, db.profile);
  const G = globalThis.ZGuide;
  const GU = globalThis.ZGuideUI;
  const OKB = globalThis.ZOkb;
  const P = globalThis.OKBParser;

  let db = S.load();

  /* ================= служебное ================= */

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const esc = (s) => String(s == null ? '' : s)
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const attr = (s) => esc(s).replace(/'/g, '&#39;');

  let saveTimer=null,editingAllowed=false,releaseEditor=null;
  function storageNotice(reason){
    editingAllowed=false;clearTimeout(saveTimer);
    document.querySelector('.app-shell').inert=true;
    const modal=document.querySelector('.modal');if(modal)modal.inert=true;
    let notice=document.getElementById('storage-notice');
    if(!notice){notice=document.createElement('div');notice.id='storage-notice';notice.className='storage-notice';notice.setAttribute('role','alert');document.body.append(notice);}
    notice.innerHTML=`<div><h2>Редактирование приостановлено</h2><p>${esc(reason)}</p><button class="btn pri" id="storage-retry">Открыть актуальные данные</button></div>`;
    notice.querySelector('button').focus();
    notice.querySelector('button').onclick=()=>{
      if(S.changed(db)&&!window.confirm('В этой вкладке остались несохранённые изменения. При загрузке актуальных данных они будут заменены. Продолжить?'))return;
      if(releaseEditor){releaseEditor();releaseEditor=null;}location.reload();
    };
  }
  function saveNow(){
    clearTimeout(saveTimer);if(!editingAllowed)return false;
    touch();const saved=S.save(db);
    if(!saved){if(S.saveError()==='conflict')storageNotice('Данные изменены в другой вкладке. Эта вкладка не перезаписала их. Несохранённые изменения остаются здесь до перезагрузки.');else note('Не удалось сохранить изменения в браузере. Скачайте готовые документы перед закрытием страницы.');}
    return saved;
  }
  function save(){clearTimeout(saveTimer);if(editingAllowed)saveTimer=setTimeout(saveNow,200);}
  function startEditor(){
    if(!navigator.locks?.request){editingAllowed=true;openRoute();return;}
    storageNotice('Проверяем, не открыт ли редактор в другой вкладке.');
    navigator.locks.request(S.KEY+'-editor',{ifAvailable:true},lock=>{
      if(!lock){storageNotice('Сайт уже открыт для редактирования в другой вкладке. Закройте её, затем откройте актуальные данные здесь.');return;}
      closeModal();db=S.load();editingAllowed=true;document.getElementById('storage-notice')?.remove();document.querySelector('.app-shell').inert=false;openRoute();
      return new Promise(resolve=>{releaseEditor=resolve;});
    }).catch(()=>storageNotice('Не удалось получить доступ к редактированию. Откройте сайт заново.'));
  }

  /**
   * Отметка «когда дело трогали в последний раз». Ставится только при работе
   * внутри дела: на списке дел ничего не меняется, и переставлять там даты
   * от одного захода на экран значило бы врать в столбце «изменено».
   */
  function touch() {
    if (route.name === 'cases') return;
    const c = currentCase();
    if (c) c.updatedAt = new Date().toISOString();
  }

  /* ================= маршрут ================= */

  let route = { name: 'cases' };
  let tabs = { case: 'req', deal: 'main' };
  let selectedCaseId = '';
  let homeTab = 'documents';
  let find = '';                              // строка поиска в реестре дел
  let openBlocks = new Set();
  let builderTab = 'sections';

  function parseHash() {
    const raw = String(location.hash || '').replace(/^#\/?/, '');
    const p = raw.split('/').filter(Boolean).map(decodeURIComponent);
    if (!p.length) return { name: 'cases' };
    if (p[0] === 'case' && p[1]) return { name: 'case', caseId: p[1] };
    if (p[0] === 'guide' && p[2]) return {name:'guide',caseId:p[1],dealId:p[2]};
    if (p[0] === 'deal' && p[2]) return { name: 'deal', caseId: p[1], dealId: p[2] };
    if (p[0] === 'builder' && p[2]) return { name: 'builder', caseId: p[1], dealId: p[2], docId: p[3] || '' };
    if (p[0] === 'blocks') return { name: 'blocks' };
    return { name: 'cases' };
  }

  const go = (hash) => { location.hash = hash; };

  const currentCase = () => db.cases.find((c) => c.id === route.caseId) || null;
  const currentDeal = () => {
    const c = currentCase();
    return c ? (route.dealId === 'case-documents' ? S.caseDocumentContext(c) : (c.deals.find((d) => d.id === route.dealId) || null)) : null;
  };

  /** Без идентификатора открывается актуальное заявление по сделке. */
  const currentDoc = () => {
    const d = currentDeal();
    if (!d) return null;
    return (route.docId && S.findStatement(d, route.docId)) || S.mainStatement(d);
  };

  /* ================= привязка полей ================= */

  let editParty = null, editDoc = null, editBlock = null;

  function roots() {
    return {
      db: db, profile: db.profile,
      case: currentCase(), deal: currentDeal(),
      statement: currentDoc(), spouse: currentCase() && currentDeal() ? S.transactionPartyOf(currentCase(), currentDeal()) : null,
      party: editParty, doc: editDoc, block: editBlock
    };
  }

  function resolve(path) {
    const seg = String(path).split('.');
    let o = roots()[seg[0]];
    for (let i = 1; i < seg.length - 1 && o; i++) o = o[seg[i]];
    return o ? { obj: o, key: seg[seg.length - 1] } : null;
  }

  const getPath = (path) => {
    const r = resolve(path);
    return r ? r.obj[r.key] : '';
  };

  function setPath(path, value) {
    const r = resolve(path);
    if (r && path==='deal.guide.answers.relation' && r.obj[r.key]!==value && currentDeal()) {
      const w=G.ensure(currentDeal()),old=r.obj[r.key];
      w.relationDrafts=w.relationDrafts||{};
      if(old)w.relationDrafts[old]={facts:w.answers.relationFacts||'',proof:w.proofs.relationFacts||'',interested:w.answers.interested||'',confirmed:!!w.confirmed.relationFacts};
      const saved=w.relationDrafts[value]||{};w.answers.relationFacts=saved.facts||'';w.proofs.relationFacts=saved.proof||'';w.answers.interested=saved.interested||'';w.confirmed.relationFacts=!!saved.confirmed;
    }
    if (r) r.obj[r.key] = value;
    if (path === 'deal.actor' && value === 'spouse' && currentCase() && currentDeal()) S.ensureSpouse(currentCase(), currentDeal());
    const match = /^deal\.guide\.(?:answers|proofs)\.([^.]+)$/.exec(path);
    if (match && currentDeal()) {
      const w = G.ensure(currentDeal());
      w.confirmed[match[1]] = !!String(w.proofs[match[1]] || '').trim();
    }
    if (route.name === 'guide' && path === 'deal.valuation.contractPrice' && currentDeal()) currentDeal().amount = value;
    if (path === 'deal.valuation.decision' && currentDeal()) {
      const w = G.ensure(currentDeal());
      w.proofs.valuation = value;
      w.confirmed.valuation = !!String(value || '').trim();
    }
  }

  /** «8 400 000,55» и «8400000.55» — одно и то же число. */
  const normMoney = (s) => String(s).replace(/\s|\u00A0/g, '').replace(',', '.');

  // Крупные суммы на плитках печатаются без копеек: две лишние цифры в кегле
  // 56 px забирают половину строки и ничего не добавляют.
  const nfInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const money0 = (v) => (v === '' || v == null || !isFinite(v)) ? '—' : nfInt.format(Math.round(Number(v)));

  /* ================= элементы формы ================= */

  function field(o) {
    const type = o.type || 'text';
    const val = o.value != null ? o.value : getPath(o.bind);
    if (o.readonly) {
      return `<div class="f${o.wide ? ' wide' : ''}"><label class="lb">${esc(o.label)}</label>` +
        `<input type="text" value="${attr(val)}" readonly tabindex="-1" ` +
        `style="background:var(--surface-2);color:var(--ink-2)"></div>`;
    }
    const req = o.required ? ' <span class="req">*</span>' : '';
    const cls = 'f' + (o.wide ? ' wide' : '');
    const bad = o.bad ? ' bad' : '';
    let control;

    if (type === 'select') {
      control = `<select data-bind="${attr(o.bind)}" class="${bad}">` +
        o.options.map((op) => `<option value="${attr(op.id)}"${String(op.id) === String(val) ? ' selected' : ''}>` +
          esc(op.name) + '</option>').join('') + '</select>';
    } else if (type === 'textarea') {
      control = `<textarea data-bind="${attr(o.bind)}" rows="${o.rows || 3}" ` +
        `placeholder="${attr(o.placeholder || '')}"${o.grow ? ' data-grow="1"' : ''}>${esc(val)}</textarea>`;
    } else {
      const kind = o.money ? ' data-kind="money"' : '';
      const list = o.list ? ` list="${attr(o.list)}"` : '';
      control = `<input type="${type}" data-bind="${attr(o.bind)}" value="${attr(val)}" ` +
        `placeholder="${attr(o.placeholder || '')}" class="${bad}"${kind}${list}>`;
    }

    return `<div class="${cls}"><label class="lb">${esc(o.label)}${req}</label>${control}` +
      (o.hint ? `<p class="hint">${esc(o.hint)}</p>` : '') + '</div>';
  }

  /** Переключатель «или — или» таблетками: и на телефоне попадаешь пальцем. */
  function radios(bind, options, value) {
    return '<div class="radios">' + options.map((op) =>
      `<label class="radio${String(op.id) === String(value) ? ' on' : ''}">` +
      `<input type="radio" data-bind="${attr(bind)}" value="${attr(op.id)}"` +
      (String(op.id) === String(value) ? ' checked' : '') + `>${esc(op.name)}</label>`).join('') + '</div>';
  }

  const yesNo = (bind, value) => radios(bind, [{ id: 'yes', name: 'Да' }, { id: 'no', name: 'Нет' }], value ? 'yes' : 'no');

  function checkList(bind, options, selected) {
    const set = new Set(selected || []);
    return options.map((op) =>
      `<label class="chk"><input type="checkbox" data-arr="${attr(bind)}" value="${attr(op.id)}"` +
      (set.has(op.id) ? ' checked' : '') + `><span>${esc(op.name)}</span></label>`).join('');
  }

  const dataList = (id, items) =>
    `<datalist id="${id}">` + items.map((s) => `<option value="${attr(s)}">`).join('') + '</datalist>';

  /* ================= экран «Мои дела» ================= */

  /** Сводка по делу: на неё опираются и карточка, и плитки. */
  function caseStats(c) {
    const ready = c.deals.filter((d) => S.mainStatement(d).status === 'ready').length;
    return { deals: c.deals.length, ready: ready, draft: c.deals.length - ready, parties: c.parties.length };
  }

  // Главная: продолжение работы и сделки внутри карточек должников.
  const guideCtx = () => ({db,c:currentCase(),d:currentDeal(),S,D,G,field,esc,attr,go,saveNow,render,note,openModal,closeModal,confirmBox,pickFile,pdfPages,IMP,dealMainTab,dealPartiesTab,dealObjectTab,dealGroundTab,caseReqTab,partyModal,importOkb});

  const hasDocument = st => !!(st.blocks?.length || st.free || st.guide || st.lastOpenedAt);
  const dealLabel = d => d.title || [S.dealTypeName(d), d.date && 'от ' + D.dateShort(d.date)].filter(Boolean).join(' ');
  const builderLink = (c, d, st) => '#/builder/' + c.id + '/' + d.id + '/' + st.id;
  const guideLink = (c, d) => '#/guide/' + c.id + '/' + d.id;

  function workForDeal(c, d) {
    const guide = d.guide || {};
    const guideStatement = d.statements.find(st => st.id === guide.statementId) || d.statements.find(st => st.guide);
    const entries = d.statements.filter(hasDocument).map(st => {
      const opened = st.lastOpenedAt || st.guide?.updatedAt || st.versions?.at(-1)?.createdAt || d.updatedAt || d.createdAt;
      const viaGuide = st.id === guideStatement?.id && guide.lastOpenedAt > opened;
      return {c, d, st, at: viaGuide ? guide.lastOpenedAt : opened,
        href: viaGuide ? guideLink(c, d) : builderLink(c, d, st), name: st.name || S.kindOf(st).name};
    });
    if (guide.lastOpenedAt && !guideStatement) {
      entries.push({c, d, at: guide.lastOpenedAt, href: guideLink(c, d), name: 'Подготовка заявления'});
    }
    return entries.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  }

  function icon(name) {
    const paths = {
      folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
      document: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
      search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'
    };
    return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || paths.document}</svg>`;
  }

  function casesFiltered() {
    const q = find.trim().toLowerCase();
    return db.cases.filter(c => !q || [c.number, S.partyName(S.debtorOf(c)), c.court,
      ...c.deals.map(dealLabel), ...(c.documents || []).map(st => st.name || S.kindOf(st).name)].some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  }
  const homeCase = () => casesFiltered().find(c => c.id === selectedCaseId) || casesFiltered()[0] || null;

  function recentWork() {
    const recent = db.cases.flatMap(c => c.deals.flatMap(d => workForDeal(c, d)))
      .sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 3);
    if (!recent.length) return '';
    return `<section class="recent-work" aria-labelledby="recent-title"><h2 id="recent-title">Недавно открыто</h2>
      ${recent.map(({c, d, href}) => `<a class="recent-item" href="${attr(href)}">${icon('document')}
        <span><strong>${esc(dealLabel(d))}</strong><small>${esc(S.partyName(S.debtorOf(c)) || c.number || 'Должник не указан')}</small></span></a>`).join('')}</section>`;
  }

  function screenCases() {
    return `<section class="workspace" aria-label="Рабочее пространство">
      <div class="workspace-toolbar">
        <label class="workspace-search">${icon('search')}<input id="find" type="search" value="${attr(find)}"
          placeholder="Найти дело или заявление" aria-label="Поиск дел и заявлений" autocomplete="off"></label>
        <button class="btn pri create-statement" data-act="start-statement">${icon('plus')}Создать документ</button>
      </div>
      <div id="reg-body">${casesTable()}</div>
    </section>`;
  }

  function casesTable() {
    const rows = casesFiltered(), c = homeCase();
    return `<div class="workspace-body">
      <aside class="case-browser" aria-label="Выбор должника">
        <h1>Мои дела</h1>
        <div class="case-list">${rows.map(item => `<button class="case-choice${c?.id === item.id ? ' selected' : ''}"
          data-act="select-case" data-id="${attr(item.id)}" aria-pressed="${c?.id === item.id}">
          ${icon('folder')}<span><strong>${esc(S.partyName(S.debtorOf(item)) || 'Новый должник')}</strong>
          <small>${esc(item.number || 'Номер не указан')}</small></span></button>`).join('') ||
          `<p class="sidebar-empty">${db.cases.length ? 'Дела не найдены' : 'Здесь появятся ваши дела'}</p>`}</div>
        ${recentWork()}
      </aside>
      <section class="case-detail" id="case-detail" aria-label="Выбранное дело">${c ? homeCasePanel(c) : casesEmpty()}</section>
    </div>`;
  }

  function homeCasePanel(c) {
    const shortGrounds = {unequal:'п. 1 ст. 61.2 · Неравноценность',harm:'п. 2 ст. 61.2 · Причинение вреда',preference:'ст. 61.3 · Предпочтение',sham:'ст. 170 ГК РФ · Мнимая или притворная сделка'};
    return `<header class="case-detail-heading"><div><h2>${esc(S.partyName(S.debtorOf(c)) || 'Новый должник')}</h2>
      <p>${esc(c.number || 'Номер дела не указан')}</p></div>
      <button class="btn danger" data-act="del-case" data-id="${attr(c.id)}">Удалить дело</button></header>
      <div class="workspace-tabs" role="tablist" aria-label="Сведения о деле">
        <button id="home-documents" role="tab" aria-controls="home-panel" aria-selected="${homeTab === 'documents'}" data-act="home-tab" data-id="documents">Заявления</button>
        <button id="home-data" role="tab" aria-controls="home-panel" aria-selected="${homeTab === 'data'}" data-act="home-tab" data-id="data">Данные дела</button>
      </div>
      <div id="home-panel" role="tabpanel" aria-labelledby="home-${homeTab}">
      ${homeTab === 'documents' ? `<div class="home-document-create"><button class="btn pri" data-act="create-document" data-id="${attr(c.id)}">${icon('plus')}Создать документ</button></div>` : ''}
      ${homeTab === 'data' ? `<dl class="case-data">
        ${[['Должник', S.partyName(S.debtorOf(c))], ['Номер дела',c.number], ['Суд',c.court], ['Финансовый управляющий',c.managerName]].map(([label,value]) => `<div><dt>${label}</dt><dd>${esc(value || 'Не заполнено')}</dd></div>`).join('')}
        </dl><a class="btn" href="#/case/${attr(c.id)}">Редактировать реквизиты</a>` :
      `<div class="document-list">${(c.documents || []).map(st => `<article class="case-document" data-document-id="${attr(st.id)}"><span class="document-icon">${icon('document')}</span><div class="document-info"><h3>${esc(st.name || S.kindOf(st).name)}</h3><p>Без привязки к сделке</p></div><div class="document-actions"><a class="btn" href="${attr(builderLink(c, S.caseDocumentContext(c), st))}">Открыть</a><button class="linkbtn" data-act="del-case-document" data-case="${attr(c.id)}" data-id="${attr(st.id)}">Удалить</button></div></article>`).join('')}${c.deals.map(d => {
        const st = S.mainStatement(d);
        const work = workForDeal(c, d).find(entry => entry.st?.id === st.id || !entry.st);
        const ground = (d.grounds || []).map(g => shortGrounds[g] || D.nameOf(D.GROUNDS, g)).filter(Boolean).join('; ');
        const others = d.statements.filter(x => x.id !== st.id && hasDocument(x));
        return `<article class="case-document" data-deal-id="${attr(d.id)}">
          <span class="document-icon">${icon('document')}</span>
          <div class="document-info"><h3><a href="#/deal/${attr(c.id)}/${attr(d.id)}">${esc(dealLabel(d))}</a></h3>
            <p>${esc(ground || 'Выберите основание оспаривания')}</p>
            ${others.length ? `<details class="other-documents"><summary>Другие документы по сделке</summary>${others.map(x => `<a href="${attr(builderLink(c,d,x))}">${esc(x.name || S.kindOf(x).name)}</a>`).join('')}</details>` : ''}</div>
          <div class="document-actions"><a class="btn pri" href="${attr(work?.href || guideLink(c,d))}">Открыть</a>
            <a class="constructor-link" href="${attr(builderLink(c,d,st))}">Конструктор</a></div>
        </article>`;
      }).join('') || (!(c.documents || []).length ? '<div class="documents-empty"><h3>Подготовьте первый документ</h3><p>Нажмите «Создать документ» и выберите его вид.</p></div>' : '')}</div>`}
      </div>
      <div class="print-form-row"><span>${icon('document')}Печатная форма</span>
        <button class="linkbtn" data-act="card-import" data-id="${attr(c.id)}">${icon('upload')}Загрузить</button></div>`;
  }

  function casesEmpty() {
    if (db.cases.length) return `<div class="documents-empty search-empty">${icon('search')}<h2>Ничего не найдено</h2><p>Попробуйте другую фамилию, номер дела или название сделки.</p></div>`;
    return `<div class="workspace-empty"><span class="empty-document">${icon('document')}</span>
      <h2>Первое заявление — начнём?</h2><p>Нажмите «Создать заявление». Реквизиты можно заполнить вручную или загрузить из печатной формы.</p>
      <span class="local-caption">Дела сохраняются в этом браузере</span></div>`;
  }

  /* ================= экран дела ================= */

  const tab = (screen, id, name, count) =>
    `<button class="tab${tabs[screen] === id ? ' on' : ''}" data-tab="${screen}:${id}">${name}` +
    (count == null ? '' : `<span class="n">${count}</span>`) + '</button>';

  function screenCase() {
    const c = currentCase();
    if (!c) return notFound();
    const debtor = S.debtorOf(c);
    const s = caseStats(c);
    const pct = s.deals ? Math.round(s.ready / s.deals * 100) : 0;

    const head = `<div class="scr"><div class="hero">
        <div class="scr-top">
          <div>
            <h1>${esc(S.partyName(debtor) || 'Должник не указан')}</h1>
            <p class="m">${esc(c.number || 'номер дела не указан')} · ${esc(D.nameOf(D.PROCEDURES, c.procedure))}${c.court ? ' · ' + esc(c.court) : ''}</p>
          </div>
          <div class="scr-act">
            <button class="btn pri" data-act="new-deal">Добавить сделку</button>
            <button class="btn" data-act="import-form">Обновить из печатной формы</button>
            <button class="btn danger" data-act="del-case">Удалить дело</button>
          </div>
        </div>

        <dl class="facts">
          <div><dt>Сделок</dt><dd>${s.deals || '—'}</dd></div>
          <div><dt>Заявлений готово</dt><dd>${s.ready || '—'}</dd></div>
          <div><dt>Черновиков</dt><dd>${s.draft || '—'}</dd></div>
          <div><dt>Сторон</dt><dd>${s.parties}</dd></div>
          <div><dt>Готовность</dt><dd>${s.deals ? pct + ' %' : '—'}</dd></div>
          <div class="wide"><dt>Кредитный отчёт ОКБ</dt><dd>${c.okb
            ? esc((c.okb.contracts || []).length + ' ' + D.plural((c.okb.contracts || []).length, 'обязательство', 'обязательства', 'обязательств')) +
              (c.okb.reportDate ? ' · от ' + esc(D.dateShort(c.okb.reportDate)) : '') +
              ' <button class="linkbtn" data-act="import-okb">заменить</button>' +
              ' <button class="linkbtn" data-act="drop-okb">убрать</button>'
            : 'не загружен <button class="linkbtn" data-act="import-okb">загрузить</button>'}</dd></div>
        </dl>
      </div></div>

      <div class="tabs">
        ${tab('case', 'req', 'Дело')}
        ${tab('case', 'deals', 'Сделки', c.deals.length)}
      </div>`;

    // Стороны и счета были отдельными вкладками. Ни то, ни другое не экран:
    // это два раздела реквизитов, и счета вдобавок нужны одному документу
    // из трёх. Убраны в свёрнутые разделы — открываются, когда нужны.
    const body = tabs.case === 'deals' ? caseDealsTab(c) : caseReqTab(c, debtor);

    return head + body;
  }

  function formatPanel(c) {
    const f = formatOf(c);
    if (!f) return '';
    const hasOldSignature = !!(c.presentation && c.presentation.signature);
    return `<div class="card"><h3>Оформление печатной формы</h3>
      <p>${esc(f.roles.body.font)}, ${f.roles.body.size} пт. Поля и параметры абзацев перенесены из загруженного DOCX.</p>
      ${f.signature ? `<p>Факсимиле ФУ этого дела:</p><div class="facsimile-preview">
        <div class="facsimile-paper">${F.imageHtml(f.signature)}</div>
        <button class="btn btn-sm" data-act="remove-facsimile">Не использовать подпись</button></div>` :
        `<p class="hint">${hasOldSignature ? 'ФУ изменился — прежняя подпись отключена. Загрузите форму текущего ФУ.' : 'Факсимильная подпись не выбрана.'}</p>`}
      <p class="hint">Для смены оформления или подписи загрузите новую печатную форму. Данные остаются в этом браузере.</p></div>`;
  }

  function caseReqTab(c, debtor) {
    return `${formatPanel(c)}<div class="card">
        <h3>Суд и дело</h3>
        <div class="form">
          ${field({ label: 'Арбитражный суд', bind: 'case.court', required: true, placeholder: 'Арбитражный суд города Москвы' })}
          ${field({ label: 'Номер дела', bind: 'case.number', required: true, placeholder: 'А40-000000/2025' })}
          ${field({ label: 'Адрес суда', bind: 'case.courtAddress', wide: true })}
          ${field({ label: 'Процедура', bind: 'case.procedure', type: 'select', options: D.PROCEDURES })}
          ${field({ label: 'Дата введения процедуры', bind: 'case.procedureDate', type: 'date' })}
          ${field({ label: 'Дата возбуждения дела', bind: 'case.caseStartDate', type: 'date', hint: 'От неё считаются периоды подозрительности' })}
          ${field({ label: 'Реквизиты судебного акта', bind: 'case.judicialAct', wide: true, placeholder: 'Решением Арбитражного суда города Москвы от 12.03.2025 по делу № А40-000000/2025' })}
          ${field({ label: 'Должник в родительном падеже', bind: 'case.debtorNameGen', wide: true,
            placeholder: D.genitiveFio(S.partyName(S.debtorOf(c))) || 'Ивановой Марии Петровны',
            hint: 'Для строки «управляющий имуществом должника …». Пусто — просклоняем сами' })}
          ${field({ label: 'Размер требований кредиторов, ₽', bind: 'case.creditorsSum', money: true })}
        </div>
      </div>

      <div class="card">
        <h3>Должник</h3>
        ${partyForm(debtor, 'case.', debtorIndex(c), true)}
      </div>

      <details class="fold"${(c.parties.length > 1) ? ' open' : ''}>
        <summary>Стороны дела<span>${c.parties.length}</span></summary>
        ${casePartiesTab(c)}
      </details>

      <details class="fold"${(c.accounts || []).length ? ' open' : ''}>
        <summary>Счета должника<span>для ходатайства об отсрочке</span></summary>
        ${caseAccountsTab(c)}
      </details>

      <details class="fold">
        <summary>Финансовый управляющий<span>из профиля</span></summary>
        <div class="card">
        <p class="m">Пустые поля берутся из профиля — заполнять по каждому делу не нужно.</p>
        <div class="form">
          ${field({ label: 'ФИО', bind: 'case.managerName', placeholder: db.profile.name || 'Иванов Иван Иванович' })}
          ${field({ label: 'СРО', bind: 'case.managerSro', wide: true, placeholder: db.profile.sro || '' })}
          ${field({ label: 'ИНН', bind: 'case.managerInn', placeholder: db.profile.inn || '' })}
          ${field({ label: 'СНИЛС', bind: 'case.managerSnils', placeholder: db.profile.snils || '' })}
          ${field({ label: 'Регистрационный номер', bind: 'case.managerRegNumber', placeholder: db.profile.regNumber || '' })}
          ${field({ label: 'Адрес для корреспонденции', bind: 'case.managerAddress', wide: true, placeholder: db.profile.address || '' })}
          ${field({ label: 'Контакты', bind: 'case.managerContacts', wide: true, placeholder: db.profile.contacts || 'тел. +7 000 000-00-00, e-mail: ...' })}
          ${field({ label: 'Срок ответа на предложение о возврате, дней', bind: 'case.offerDays', placeholder: '10' })}
        </div>
        </div>
      </details>`;
  }

  const debtorIndex = (c) => c.parties.findIndex((p) => p.id === c.debtorId);

  /**
   * Форма стороны: набор полей зависит от того, кто это — организация, ИП
   * или гражданин. У должника выбора нет: приложение работает только по
   * банкротству физических лиц, и переключатель там был бы вопросом,
   * на который всегда один ответ.
   */
  function partyForm(p, prefix, index, fixedKind) {
    if (!p) return '<p class="hint">Сторона не выбрана.</p>';
    const b = prefix === 'case.' ? `case.parties.${index}.` : 'party.';
    const head = fixedKind ? '' : `<div class="f wide"><label class="lb">Тип стороны</label>
      ${radios(b + 'kind', D.PARTY_KINDS, p.kind)}</div>`;

    let body;
    if (p.kind === 'org') {
      body = field({ label: 'Полное наименование', bind: b + 'nameFull', wide: true, required: true, placeholder: 'Общество с ограниченной ответственностью «Ромашка»' }) +
        field({ label: 'Сокращённое наименование', bind: b + 'nameShort', placeholder: 'ООО «Ромашка»' }) +
        field({ label: 'ИНН', bind: b + 'inn' }) +
        field({ label: 'ОГРН', bind: b + 'ogrn' }) +
        field({ label: 'Юридический адрес', bind: b + 'addressLegal', wide: true }) +
        field({ label: 'Почтовый адрес', bind: b + 'addressPostal', wide: true }) +
        field({ label: 'Руководитель', bind: b + 'director' }) +
        field({ label: 'Представитель', bind: b + 'representative' }) +
        field({ label: 'Основание полномочий', bind: b + 'powerBasis', placeholder: 'Устав, доверенность от ...' });
    } else if (p.kind === 'ip') {
      body = field({ label: 'ФИО', bind: b + 'fio', wide: true, required: true }) +
        field({ label: 'ИНН', bind: b + 'inn' }) +
        field({ label: 'ОГРНИП', bind: b + 'ogrnip' }) +
        field({ label: 'Адрес', bind: b + 'address', wide: true });
    } else {
      body = field({ label: 'ФИО', bind: b + 'fio', wide: true, required: true }) +
        field({ label: 'Дата рождения', bind: b + 'birthDate', type: 'date' }) +
        field({ label: 'Место рождения', bind: b + 'birthPlace' }) +
        field({ label: 'ИНН', bind: b + 'inn' }) +
        field({ label: 'СНИЛС', bind: b + 'snils' }) +
        field({ label: 'Адрес регистрации', bind: b + 'address', wide: true });
    }
    return `<div class="form">${head}${body}</div>`;
  }

  function casePartiesTab(c) {
    const rows = c.parties.map((p) => {
      const isDebtor = p.id === c.debtorId;
      const used = c.deals.filter((d) => d.counterpartyId === p.id).length;
      return `<div class="party">
        <div style="min-width:0">
          <div class="nm">${esc(S.partyName(p) || 'Без наименования')}</div>
          <div class="rq">${esc(D.nameOf(D.PARTY_KINDS, p.kind))}${S.partyRequisites(p) ? ' · ' + esc(S.partyRequisites(p)) : ''}${used ? ' · в сделках: ' + used : ''}</div>
        </div>
        ${isDebtor ? '<span class="tag">Должник</span>' : ''}
        <div class="sp">
          <button class="btn btn-sm" data-act="edit-party" data-id="${p.id}">Изменить</button>
          ${isDebtor ? '' : `<button class="btn btn-sm danger" data-act="del-party" data-id="${p.id}">Удалить</button>`}
        </div>
      </div>`;
    }).join('');

    return `<div class="card">
      ${rows || '<p class="hint">Кроме должника сторон пока нет.</p>'}
      <div style="margin-top:12px"><button class="btn" data-act="new-party">Добавить сторону</button></div>
    </div>`;
  }

  /**
   * Счета должника: сведения ФНС → банки → справки об остатках.
   *
   * Порядок шагов задан самим документом. Сперва видно, где у должника
   * открыты счета, потом по каждому банку подтягивается остаток, и только
   * отмеченные банки попадают в ходатайство и в его приложения.
   */
  function caseAccountsTab(c) {
    const banks = c.accounts || [];
    const meta = c.accountsMeta;
    const total = S.accountsTotal(c);
    const on = S.included(c);

    const step1 = `<div class="card">
      <h3>Шаг 1. Сведения ФНС об открытых счетах</h3>
      ${meta ? `<p class="m">${esc(meta.file || 'файл загружен')} · страниц ${meta.pages} ·
          открытых счетов ${meta.open}${meta.closed ? ', закрытых ' + meta.closed : ''}.</p>
        ${(meta.unreadable || []).length ? `<p class="hint" style="color:var(--acc)">
          Не прочитаны страницы ${meta.unreadable.join(', ')}: скан этих страниц перевёрнут,
          и цифры на нём распознались неверно. Банки с этих страниц придётся добавить
          вручную — или они появятся сами, когда вы загрузите их справки об остатках.</p>` : ''}`
      : `<p class="m">Загрузите PDF «Сведения об открытых и закрытых счетах». Приложение
          возьмёт из него банки, в которых у должника есть <b>открытые</b> счета.
          Пара «БИК — номер счёта» принимается только если сходится ключ проверки,
          поэтому в список не попадёт банк, прочитанный неверно.</p>`}
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn ${meta ? '' : 'pri'}" data-act="import-fns">${meta ? 'Загрузить заново' : 'Загрузить сведения ФНС'}</button>
        ${meta ? '<button class="btn btn-sm danger" data-act="drop-fns">Убрать</button>' : ''}
      </div>
    </div>`;

    if (!banks.length) {
      return step1 + `<div class="empty"><b>Банков пока нет</b>
        Загрузите сведения ФНС или добавьте банк вручную.
        <div style="margin-top:16px"><button class="btn" data-act="add-bank">Добавить банк</button></div></div>`;
    }

    const rows = banks.map((b, i) => {
      return `<div class="party" style="align-items:flex-start;flex-wrap:wrap">
        <label class="chk" style="margin:6px 10px 0 0"><input type="checkbox"
          data-bind="case.accounts.${i}.include"${b.include !== false ? ' checked' : ''}><span></span></label>
        <div style="min-width:220px;flex:1">
          ${field({ bind: `case.accounts.${i}.name`, label: 'Банк', value: b.name,
            placeholder: b.bik ? 'банк с БИК ' + b.bik : 'наименование банка' })}
          <div class="rq">${b.bik ? 'БИК ' + esc(b.bik) : 'БИК не указан'}${b.inn ? ' · ИНН ' + esc(b.inn) : ''}
            ${b.open.length ? ' · открытых счетов: ' + b.open.length : ''}${b.closed.length ? ', закрытых: ' + b.closed.length : ''}
            ${b.statement ? ' · справка: ' + esc(b.statement) : ''}</div>
        </div>
        <div style="min-width:170px">
          ${field({ bind: `case.accounts.${i}.balance`, label: 'Остаток, ₽', money: true, value: b.balance,
            placeholder: '0,00', hint: b.balanceNote ? 'из справки: ' + b.balanceNote : 'из справки или вручную' })}
        </div>
        <div class="sp" style="padding-top:22px">
          <button class="btn btn-sm" data-act="import-balance" data-id="${b.id}">Справка об остатке</button>
          <button class="btn btn-sm danger" data-act="del-bank" data-id="${b.id}">Удалить</button>
        </div>
      </div>`;
    }).join('');

    const step2 = `<div class="card">
      <h3>Шаг 2. Справки банков об остатках</h3>
      <p class="m">Снятая галочка убирает банк из ходатайства и из его приложений.
        Остаток берётся из справки, если её удалось прочитать; со скана — вписывается вручную.</p>
      ${rows}
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn" data-act="add-bank">Добавить банк</button>
        <span class="m" style="margin-left:auto">В ходатайство войдёт ${on.length} ${D.plural(on.length, 'банк', 'банка', 'банков')},
          остаток ${total == null ? 'не определён' : esc(D.money(total)) + ' ₽'}.</span>
      </div>
    </div>`;

    return step1 + step2;
  }

  function caseDealsTab(c) {
    if (!c.deals.length) {
      return `<div class="empty"><b>Сделок пока нет</b>
        Добавьте сделку — приложение спросит только то, что нужно для заявления.
        <div style="margin-top:16px"><button class="btn pri" data-act="new-deal">Добавить сделку</button></div></div>`;
    }
    const rows = c.deals.map((d) => {
      const ready = S.mainStatement(d).status === 'ready';
      return `<tr class="click" data-go="#/deal/${c.id}/${d.id}">
        <td data-l="Контрагент"><b>${esc(S.partyShort(S.counterpartyOf(c, d)) || '— не выбран —')}</b></td>
        <td data-l="Тип">${esc(S.dealTypeName(d))}</td>
        <td data-l="Дата">${esc(D.dateShort(d.date) || '—')}</td>
        <td class="r" data-l="Сумма">${esc(money0(d.amount))}</td>
        <td class="sub" data-l="Документов">${(d.documents || []).length}</td>
        <td data-l="Статус"><span class="pill ${ready ? 'ready' : 'draft'}">${ready ? 'Готово' : 'Черновик'}</span></td>
      </tr>`;
    }).join('');

    return `<div class="card">
      <table><thead><tr><th>Контрагент</th><th>Тип</th><th>Дата</th><th class="r">Сумма, ₽</th>
        <th>Документов</th><th>Статус</th></tr></thead><tbody>${rows}</tbody></table>
      <div style="margin-top:14px"><button class="btn" data-act="new-deal">Добавить сделку</button></div>
    </div>`;
  }

  /* ================= экран сделки ================= */

  function screenDeal() {
    const c = currentCase(), d = currentDeal();
    if (!c || !d) return notFound();
    const cp = S.counterpartyOf(c, d);
    const debtor = S.debtorOf(c);
    const v = S.validate(db, c, d);
    const ready = S.mainStatement(d).status === 'ready';
    const docs = (d.documents || []).length;

    // Пока сделка пустая, большая плитка с прочерком вместо суммы и кнопкой
    // «Открыть конструктор» только мешает: показываем, что делать дальше.
    const started = (d.grounds || []).length > 0;
    const grounds = S.groundNames(d);

    const head = started
      ? `<div class="scr"><div class="hero">
        <div class="scr-top">
          <div>
            <h1>${esc(S.dealTypeName(d))}</h1>
            <p class="m">${esc(S.partyShort(debtor) || 'должник')} → ${esc(S.partyShort(cp) || 'контрагент не выбран')}${d.date ? ' · ' + esc(D.dateShort(d.date)) : ''}</p>
          </div>
          <div class="scr-act">
            <button class="btn pri" data-go="#/builder/${c.id}/${d.id}">Открыть конструктор</button>
            <button class="btn" data-act="clone-deal">Создать на основе этой</button>
            <button class="btn danger" data-act="del-deal">Удалить сделку</button>
          </div>
        </div>

        <dl class="facts">
          <div><dt>Сумма сделки</dt><dd>${d.amount !== '' && d.amount != null ? esc(money0(d.amount)) + ' ₽' : '—'}</dd></div>
          <div><dt>Дата</dt><dd>${esc(D.dateShort(d.date) || '—')}</dd></div>
          <div><dt>Объект</dt><dd>${esc(D.nameOf(D.OBJECT_TYPES, d.object.kind))}</dd></div>
          <div><dt>Документов</dt><dd>${docs || '—'}</dd></div>
          <div><dt>Заявление</dt><dd>${ready ? 'готово' : 'черновик'}${v.errors.length
            ? ', <span class="bad">не заполнено ' + v.errors.length + '</span>' : ''}</dd></div>
          <div class="wide"><dt>Основание оспаривания</dt>
            <dd>${esc(grounds.map((g) => g.name).join('; ')) || '<span class="bad">не выбрано</span>'}</dd></div>
        </dl>
      </div></div>`
      : `<div class="scr"><div class="hero">
        <div class="scr-top">
          <div>
            <h1>Новая сделка</h1>
            <p class="m">Выберите ниже, по какому пункту оспариваете сделку. От этого зависят
              и разделы заявления, и то, какие вопросы приложение задаст дальше.</p>
          </div>
          <div class="scr-act">
            <button class="btn danger" data-act="del-deal">Удалить сделку</button>
          </div>
        </div>
      </div></div>`;

    const tail = `
      <div class="tabs">
        ${tab('deal', 'main', 'Сделка')}
        ${tab('deal', 'docs', 'Документы', docs)}
      </div>`;

    /*
     * Шесть вкладок стали двумя. Основание, объект, обстоятельства и стороны
     * были не экранами, а разделами одной анкеты, которую и заполняют сверху
     * вниз за один заход; пошлина считается по документу, поэтому стоит там,
     * где документы. Прыгать между шестью вкладками, чтобы описать одну
     * сделку, — это и есть «слишком много шагов».
     */
    const body = tabs.deal === 'docs'
      ? dealFeeTab(d) + dealDocsTab(d) + dealPapers(c, d)
      : dealGroundTab(d) + (started
        ? dealMainTab(d) + dealPartiesTab(c, d) + dealObjectTab(d) + dealCircTab(d)
        : '');

    return head + `<div class="mode-bar"><button class="btn pri" data-go="#/guide/${c.id}/${d.id}">Помощник создания заявления</button><button class="btn" data-go="#/builder/${c.id}/${d.id}">Конструктор</button></div>` + tail + body;
  }

  /**
   * Документы сделки: заявление, ходатайство об отсрочке пошлины, предложение
   * о возврате. Каждый собирается своими блоками, но данные берёт из той же
   * сделки — вводить их повторно не нужно.
   */
  function dealPapers(c, d) {
    const rows = d.statements.map((st) => {
      const kind = S.kindOf(st);
      const check = S.validate(db, c, d, st);
      const on = st.blocks.filter((b) => b.enabled).length;
      return `<div class="party">
        <div style="min-width:0">
          <div class="nm">${esc(st.name || kind.name)}</div>
          <div class="rq">${on ? on + ' ' + D.plural(on, 'блок', 'блока', 'блоков') + ' включено' : 'ещё не собран'}${st.versions.length ? ' · версий: ' + st.versions.length : ''}${check.errors.length ? ' · не заполнено: ' + check.errors.length : ''}</div>
        </div>
        <span class="pill ${st.status === 'ready' ? 'ready' : 'draft'}">${st.status === 'ready' ? 'Готово' : 'Черновик'}</span>
        <div class="sp">
          <button class="btn btn-sm pri" data-go="#/builder/${c.id}/${d.id}/${st.id}">Открыть</button>
          ${st.kind === 'statement' ? '' : `<button class="btn btn-sm danger" data-act="del-doc-kind" data-id="${st.id}">Убрать</button>`}
        </div>
      </div>`;
    }).join('');

    return `<div class="card">
      <h3>Документы по сделке</h3>
      <p class="m">Реквизиты дела, сделки и расчёт пошлины у всех документов общие —
        вводятся один раз.</p>
      ${rows}
      <div style="margin-top:12px"><button class="btn" data-act="create-document" data-id="${attr(c.id)}" data-deal="${attr(d.id)}">Создать документ по сделке</button></div>
    </div>`;
  }

  /**
   * Шаг первый: по какому пункту оспариваем. От ответа зависит и состав
   * заявления, и то, какие вопросы вообще будут заданы дальше, — поэтому
   * выбор стоит здесь, а не прячется за пятью вопросами «да / нет».
   */
  function dealGroundTab(d) {
    const chosen = new Set(d.grounds || []);
    const cards = D.GROUNDS.map((g) => `<label class="ground${chosen.has(g.id) ? ' on' : ''}">
      <input type="checkbox" data-act="toggle-ground" data-id="${g.id}"${chosen.has(g.id) ? ' checked' : ''}>
      <span class="gb">
        <b>${esc(g.name)}</b>
        <span class="law">${esc(g.law)}</span>
        <span class="m">${esc(g.hint)}</span>
      </span>
    </label>`).join('');

    return `<div class="card">
      <h3>По какому основанию оспариваем сделку?</h3>
      <p class="m">Можно выбрать несколько. Выбранные основания включат нужные разделы
        заявления и оставят в анкете только те вопросы, которые к ним относятся.</p>
      <div class="grounds">${cards}</div>
      ${chosen.size ? ''
        : '<div class="note calm" style="margin:16px 0 0">Пока основание не выбрано, ' +
          'ниже нечего спрашивать: набор вопросов зависит от него.</div>'}
    </div>`;
  }

  function dealMainTab(d, options = {}) {
    return `<div class="card">
      <h3>Основные сведения</h3>
      <p class="m">Тип сделки определяет формулировки в заявлении. Остальные поля появятся по ходу.</p>
      <div class="form">
        ${field({ label: 'Тип сделки', bind: 'deal.type', type: 'select', options: D.DEAL_TYPES, required: true })}
        ${d.type === 'other' ? field({ label: 'Наименование сделки', bind: 'deal.typeOther', placeholder: 'соглашение о ...' }) : ''}
        ${field({ label: 'Дата сделки', bind: 'deal.date', type: 'date', required: true })}
        ${options.priceInValuation ? '' : field({ label: 'Сумма сделки', bind: 'deal.amount', money: true, required: true })}
        ${field({ label: 'Валюта', bind: 'deal.currency', type: 'select', options: D.CURRENCIES })}
      </div>
    </div>`;
  }

  function dealPartiesTab(c, d) {
    const options = [{ id: '', name: '— выберите сторону —' }]
      .concat(c.parties.filter((p) => p.id !== c.debtorId && p.id !== S.transactionPartyOf(c,d)?.id)
        .map((p) => ({ id: p.id, name: S.partyName(p) || 'без наименования' })));
    const cp = S.counterpartyOf(c, d);
    const debtor = S.debtorOf(c);

    return `<div class="card">
      <h3>Стороны сделки</h3>
      <p class="m">Укажите, кто совершил сделку. Данные должника в деле останутся прежними.</p>
      <div class="form">${field({ label: 'Кто совершил сделку?', bind: 'deal.actor', type: 'select', options: [{id:'debtor',name:'Должник'},{id:'spouse',name:'Супруг / супруга должника'}] })}</div>
      ${d.actor === 'spouse' ? `<div class="form" style="margin-top:14px">
        ${field({label:'ФИО супруга / супруги',bind:'spouse.fio',required:true,wide:true})}
        ${field({label:'ИНН',bind:'spouse.inn'})}${field({label:'СНИЛС',bind:'spouse.snils'})}
        ${field({label:'Адрес',bind:'spouse.address',wide:true})}
      </div>` : `
      <div class="party">
        <div style="min-width:0">
          <div class="nm">${esc(S.partyName(debtor) || 'Должник не заполнен')}</div>
          <div class="rq">${esc(S.partyRequisites(debtor))}</div>
        </div>
        <span class="tag">Должник</span>
        <div class="sp"><button class="btn btn-sm" data-act="edit-party" data-id="${debtor ? debtor.id : ''}">Изменить</button></div>
      </div>`}
      <div class="form" style="margin-top:14px">
        ${field({ label: 'Контрагент (ответчик)', bind: 'deal.counterpartyId', type: 'select', options: options, required: true, wide: true })}
      </div>
      ${cp ? `<div class="party" style="margin-top:10px">
          <div style="min-width:0">
            <div class="nm">${esc(S.partyName(cp))}</div>
            <div class="rq">${esc(D.nameOf(D.PARTY_KINDS, cp.kind))}${S.partyRequisites(cp) ? ' · ' + esc(S.partyRequisites(cp)) : ''}${S.partyAddress(cp) ? ' · ' + esc(S.partyAddress(cp)) : ''}</div>
          </div>
          <div class="sp"><button class="btn btn-sm" data-act="edit-party" data-id="${cp.id}">Изменить</button></div>
        </div>` : ''}
      <div style="margin-top:12px"><button class="btn" data-act="new-party">Новая сторона</button></div>
    </div>`;
  }

  /** Динамическая форма объекта (§3): показываем только то, что относится к выбранному типу. */
  function dealObjectTab(d) {
    const o = d.object;
    let body;
    if (o.kind === 'realty') {
      body = field({ label: 'Вид объекта', bind: 'deal.object.realtyKind', list: 'realty-kinds', placeholder: 'Квартира' }) +
        field({ label: 'Кадастровый номер', bind: 'deal.object.cadastral' }) +
        field({ label: 'Адрес', bind: 'deal.object.address', wide: true }) +
        field({ label: 'Площадь, кв. м', bind: 'deal.object.area' }) +
        field({ label: 'Назначение', bind: 'deal.object.purpose' }) +
        field({ label: 'Иные характеристики', bind: 'deal.object.features', type: 'textarea', wide: true, rows: 2 });
    } else if (o.kind === 'vehicle') {
      body = field({ label: 'Марка', bind: 'deal.object.brand' }) +
        field({ label: 'Модель', bind: 'deal.object.model' }) +
        field({ label: 'VIN', bind: 'deal.object.vin' }) +
        field({ label: 'Государственный номер', bind: 'deal.object.plate' }) +
        field({ label: 'Год выпуска', bind: 'deal.object.year' });
    } else if (o.kind === 'money') {
      body = field({ label: 'Сумма платежа, ₽', bind: 'deal.object.sum', money: true }) +
        field({ label: 'Дата платежа', bind: 'deal.object.payDate', type: 'date' }) +
        field({ label: 'Номер платёжного поручения', bind: 'deal.object.orderNumber' }) +
        field({ label: 'Счёт отправителя', bind: 'deal.object.accountFrom' }) +
        field({ label: 'Счёт получателя', bind: 'deal.object.accountTo' }) +
        field({ label: 'Назначение платежа', bind: 'deal.object.purposeText', type: 'textarea', wide: true, rows: 2 });
    } else {
      body = field({ label: 'Описание объекта', bind: 'deal.object.description', type: 'textarea', wide: true, rows: 4 });
    }

    return `<div class="card">
      <h3>Объект сделки</h3>
      <p class="m">Что именно выбыло из имущества должника.</p>
      <div class="form"><div class="f wide"><label class="lb">Тип объекта</label>
        ${radios('deal.object.kind', D.OBJECT_TYPES, o.kind)}</div></div>
      <div class="form step" style="margin-top:14px">
        ${body}
        ${field({ label: 'Стоимость объекта, ₽', bind: 'deal.object.value', money: true, hint: 'Если не указана — берётся сумма сделки' })}
      </div>
      <details style="margin-top:14px"${d.additionalObjects ? ' open' : ''}><summary>Ещё объекты в этой сделке</summary>
        ${field({label:'Описание остальных объектов',bind:'deal.additionalObjects',type:'textarea',wide:true,rows:3,hint:'Например, земельный участок вместе с гаражом. Укажите адреса, кадастровые номера и другие реквизиты.'})}</details>
      ${dataList('realty-kinds', D.REALTY_KINDS)}
      <div class="note calm" style="margin:14px 0 0">Так объект попадёт в заявление:
        <b>${esc(S.objectDescription(d) || '— пока пусто —')}</b></div>
    </div>`;
  }

  /**
   * Итог сравнения цены и оценки. Считается на месте: эти цифры уйдут
   * в заявление, и увидеть их человек должен здесь, а не в готовом документе.
   */
  function valuationVerdict(d) {
    const gap = S.valueGap(d);
    if (!gap || gap.price == null) {
      return '<div class="note calm" style="margin:14px 0 0">Внесите рыночную стоимость из решения ' +
        'об оценке — на ней держится всё оспаривание по пункту 1 статьи 61.2.</div>';
    }
    if ((d.valuation || {}).gratuitous) {
      return `<div class="note good" style="margin:14px 0 0">Встречного предоставления нет.
        В конкурсную массу заявляется <b>${esc(D.money(gap.market))} ₽</b> —
        рыночная стоимость переданного имущества.</div>`;
    }
    if (gap.gap > 0) {
      return `<div class="note good" style="margin:14px 0 0">Рыночная стоимость выше цены договора
        ${gap.ratio ? 'в <b>' + esc(S.ratioText(gap.ratio)) + '</b> раза, ' : ''}разница —
        <b>${esc(D.money(gap.gap))} ₽</b>. Цена иска — ${esc(D.money(gap.market))} ₽.</div>`;
    }
    return `<div class="note" style="margin:14px 0 0">Рыночная стоимость не превышает цену
      договора: неравноценность из этих цифр не следует.</div>`;
  }

  /**
   * Обстоятельства: исполнение сделки и уточнения по выбранным основаниям.
   * Вопросов, не относящихся к выбранным пунктам, здесь нет — их незачем
   * задавать.
   */
  function dealCircTab(d) {
    const has = (id) => (d.grounds || []).includes(id);
    const sections = [];

    if (has('unequal')) {
      const v = d.valuation;
      const gap = S.valueGap(d);
      // Итог считается на месте: эти цифры уйдут в заявление, и увидеть их
      // человек должен здесь, а не в готовом документе.
      sections.push(`<div class="card">
        <h3>Неравноценность</h3>
        <p class="m">Пункт 1 статьи 61.2 Закона о банкротстве. Сравниваются цена по договору
          и рыночная стоимость по решению об оценке.</p>
        <div class="form"><div class="f wide"><label class="lb">Как передано имущество</label>
          ${radios('deal.valuation.gratuitous', [
        { id: 'false', name: 'За плату по договору' },
        { id: 'true', name: 'Безвозмездно' }], String(!!v.gratuitous))}</div></div>
        <div class="form step" style="margin-top:14px">
          ${v.gratuitous ? '' : field({ label: 'Цена по договору, ₽', bind: 'deal.valuation.contractPrice',
          money: true, placeholder: D.money(d.amount) || '0,00', hint: 'Пусто — берётся сумма сделки' })}
          ${field({ label: 'Рыночная стоимость по решению об оценке, ₽', bind: 'deal.valuation.marketValue', money: true })}
          ${field({ label: 'Реквизиты решения об оценке', bind: 'deal.valuation.decision', wide: true,
          placeholder: 'от 01.06.2025 № 3' })}
          ${field({ label: 'Пояснения', bind: 'deal.valuation.note', type: 'textarea', wide: true, rows: 2 })}
        </div>
        <div id="valuation-verdict">${valuationVerdict(d)}</div>
      </div>`);
    }
    if (has('harm')) {
      sections.push(`<div class="card">
        <h3>Вред кредиторам</h3>
        <p class="m">Пункт 2 статьи 61.2 Закона о банкротстве.</p>
        <div class="form">${field({ label: 'В чём выразился вред', bind: 'deal.harmNote', type: 'textarea', wide: true, rows: 3, placeholder: 'Имущество выбыло безвозмездно, требования кредиторов остались непогашенными…' })}</div>
      </div>`);
    }
    if (has('sham')) {
      sections.push(`<div class="card">
        <h3>Мнимость</h3>
        <p class="m">Статья 170 Гражданского кодекса.</p>
        <div class="form">${field({ label: 'В чём выразилась мнимость', bind: 'deal.shamNote', type: 'textarea', wide: true, rows: 3, placeholder: 'Имущество осталось во владении должника, страхование оформлено позже даты договора…' })}</div>
      </div>`);
    }
    if (has('affiliation')) {
      sections.push(`<div class="card">
        <h3>Заинтересованность</h3>
        <p class="m">Статья 19 Закона о банкротстве.</p>
        ${checkList('deal.affiliationGrounds', D.AFFILIATION_GROUNDS, d.affiliationGrounds)}
        <div class="form" style="margin-top:10px">${field({ label: 'Пояснения', bind: 'deal.affiliationNote', type: 'textarea', wide: true, rows: 2 })}</div>
      </div>`);
    }
    if (has('preference')) {
      sections.push(`<div class="card">
        <h3>Предпочтение</h3>
        <p class="m">Статья 61.3 Закона о банкротстве.</p>
        ${checkList('deal.preferenceGrounds', D.PREFERENCE_GROUNDS, d.preferenceGrounds)}
        <div class="form" style="margin-top:10px">${field({ label: 'Пояснения', bind: 'deal.preferenceNote', type: 'textarea', wide: true, rows: 2 })}</div>
      </div>`);
    }
    if (has('awareness')) {
      sections.push(`<div class="card">
        <h3>Осведомлённость контрагента</h3>
        <p class="m">Пункт 2 статьи 61.2, статья 61.3.</p>
        <div class="form">${field({ label: 'Чем подтверждается', bind: 'deal.awarenessNote', type: 'textarea', wide: true, rows: 3 })}</div>
      </div>`);
    }

    return `<div class="card">
      <h3>Исполнение сделки</h3>
      <p class="m">Передано ли имущество фактически и когда.</p>
      <div class="form"><div class="f wide"><label class="lb">Сделка исполнена</label>
        ${radios('deal.performance.state', D.PERFORMANCE, d.performance.state)}</div></div>
      <div class="form" style="margin-top:12px">
        ${field({ label: 'Дата исполнения', bind: 'deal.performance.date', type: 'date' })}
        ${field({ label: 'Способ исполнения', bind: 'deal.performance.method', placeholder: 'передача по акту, перечисление на счёт' })}
      </div>
    </div>

    ${sections.join('')}

    <div class="card">
      <h3>Дополнительные обстоятельства</h3>
      <p class="m">Свободный текст — войдёт в раздел «Обстоятельства заключения сделки».</p>
      <div class="form">${field({ label: '', bind: 'deal.circumstances', type: 'textarea', wide: true, rows: 4 })}</div>
    </div>
    ${sections.length ? '' : ''}`;
  }

  /** Расчёт пошлины показывается по шагам: сумму под заявлением подписывает человек. */
  /** Таблица расчёта — обновляется по мере ввода, а не после перехода. */
  function feeTable(d) {
    const calc = S.feeCalc(d);
    const rows = calc.steps.map((s) => `<tr><td>${esc(s.text)}</td>
      <td class="r">${esc(D.money(s.sum))}</td></tr>`).join('');
    return `<table><tbody>${rows}
        <tr class="tot"><td><b>Итого к уплате</b></td>
          <td class="r"><b>${esc(D.money(calc.total))} ₽</b></td></tr>
      </tbody></table>
      ${calc.manual ? '<div class="note calm" style="margin-top:12px">Сумма задана вручную — расчёт выше показан для сверки.</div>' : ''}
      <p class="hint">Прописью: ${esc(D.moneyWords(calc.total))}.</p>`;
  }

  function dealFeeTab(d) {
    const f = d.fee;

    return `<div class="card">
      <h3>Государственная пошлина</h3>
      <p class="m">Считается по статье 333.21 НК РФ в редакции с 09.09.2024.</p>
      <div class="form">
        ${field({ label: 'Цена иска, ₽', bind: 'deal.fee.claim', money: true,
          placeholder: D.money(S.objectValue(d)) || '0,00',
          hint: 'Пусто — берётся стоимость объекта, иначе сумма сделки' })}
        ${field({ label: 'Шкала по цене иска', bind: 'deal.fee.scale', type: 'select', options: [
          { id: 'org', name: 'как для организации' }, { id: 'person', name: 'как для физического лица' }] })}
        ${field({ label: 'Ставка за признание сделки недействительной', bind: 'deal.fee.fixedPayer', type: 'select', options: [
          { id: 'person', name: 'физическое лицо — 15 000 ₽' }, { id: 'org', name: 'организация — 50 000 ₽' }] })}
        ${field({ label: 'Своя сумма, ₽', bind: 'deal.fee.manual', money: true, hint: 'Если суд считает иначе' })}
        <div class="f wide">
          <label class="chk"><input type="checkbox" data-bind="deal.fee.withFixed"${f.withFixed ? ' checked' : ''}>
            <span>Добавлять требование о признании сделки недействительной (пп. 2 п. 1 ст. 333.21 НК РФ)</span></label>
          <label class="chk"><input type="checkbox" data-bind="deal.fee.halved"${f.halved ? ' checked' : ''}>
            <span>Обособленный спор в деле о банкротстве — 50 % (пп. 9 п. 1 ст. 333.21 НК РФ)</span></label>
        </div>
      </div>
    </div>

    <div class="card">
      <h3>Расчёт</h3>
      <div id="fee-calc">${feeTable(d)}</div>
    </div>

    <div class="note calm">Формула сверена по четырём заявлениям из вашего архива: при цене иска
      205 000, 415 150 и 933 114 руб. расчёт совпадает до копейки. В четвёртом (1 418 640 руб.)
      в шаблоне указано 33 779,50 руб. — это только имущественная часть, без 7 500 руб.
      за требование о признании сделки недействительной. Если так и задумано, снимите галочку выше.</div>`;
  }

  function dealDocsTab(d) {
    const docs = d.documents || [];
    const rows = docs.map((doc) => `<tr>
      <td data-l="№">${doc.attach !== false ? attachNo(d, doc) : '—'}</td>
      <td data-l="Документ"><b>${esc(doc.name || D.nameOf(D.DOC_TYPES, doc.type))}</b>
        ${doc.description ? `<div class="sub">${esc(doc.description)}</div>` : ''}</td>
      <td data-l="Тип">${esc(D.nameOf(D.DOC_TYPES, doc.type))}</td>
      <td data-l="Номер">${esc(doc.number || '—')}</td>
      <td data-l="Дата">${esc(D.dateShort(doc.date) || '—')}</td>
      <td data-l="В приложения"><label class="chk" style="padding:0"><input type="checkbox" data-act="toggle-attach"
        data-id="${doc.id}" ${doc.attach !== false ? 'checked' : ''}><span>включён</span></label></td>
      <td><div class="rowact">
        <button class="btn btn-sm" data-act="edit-doc" data-id="${doc.id}">Изменить</button>
        <button class="btn btn-sm danger" data-act="del-doc" data-id="${doc.id}">Удалить</button>
      </div></td>
    </tr>`).join('');

    const list = S.attachments(d);
    return `<div class="card">
      <h3>Документы по сделке</h3>
      <p class="m">Отмеченные документы попадают в раздел «Приложения». Нумерация пересчитывается
        автоматически при любом изменении списка.</p>
      ${docs.length ? `<table><thead><tr><th>№</th><th>Документ</th><th>Тип</th><th>Номер</th><th>Дата</th>
        <th>В приложения</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="hint">Документов пока нет.</p>'}
      <div style="margin-top:14px"><button class="btn" data-act="new-doc">Добавить документ</button></div>
    </div>
    ${list.length ? `<div class="card"><h3>Приложения к заявлению</h3>
      <ol style="margin:10px 0 0;padding-left:22px;font-size:13.5px;color:var(--ink-2);line-height:1.7">
      ${list.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` : ''}
    <div class="note calm">Файлы не загружаются в браузер: приложение хранит только реквизиты документа.
      Так персональные данные не оседают в хранилище, а список приложений всё равно собирается сам.</div>`;
  }

  /** Номер документа в списке приложений — считается по тем, что отмечены. */
  function attachNo(deal, doc) {
    return (deal.documents || []).filter((x) => x.attach !== false).indexOf(doc) + 1;
  }

  /* ================= конструктор ================= */

  function screenBuilder() {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!c || !d || !st) return notFound();

    const kind = S.kindOf(st);
    const blocks = S.statementBlocks(db, c, d, st);
    const on = blocks.filter((b) => b.enabled).length;
    const versions = st.versions.length;
    const others = d.statements.filter((x) => x.id !== st.id);
    const free = S.isFree(st);
    const claims = st.kind === 'statement' ? blocks.find(b => b.id === 'claims') : null;
    const claimsOpen = !!claims && builderTab === 'claims';

    return `<div class="docbar">
        <span class="which">${others.map((x) => `<button class="tab" data-go="#/builder/${c.id}/${d.id}/${x.id}">${esc(S.kindOf(x).short)}</button>`).join('')}
          <button class="tab on">${esc(kind.short)}</button></span>
        <span class="scr-act">
          <button class="btn${free ? ' on' : ''}" data-act="toggle-free">${free ? 'Выйти из свободной правки' : 'Свободное редактирование'}</button>
          <button class="btn" data-act="versions">Версии${versions ? ' · ' + versions : ''}</button>
          <button class="btn" data-act="preview-sheets">Листы и печать</button>
          <button class="btn pri" data-act="export-docx">Скачать DOCX</button>
        </span>
      </div>

      ${st.kind === 'efrsb_filing' ? `<div class="card">${free ? '' : `<div class="form">${field({label:'Дата подачи заявления в суд',bind:'statement.filingDate',type:'date',required:true})}</div>`}<p class="hint">Текст для переноса в ЕФРСБ. Публикация на ЕФРСБ выполняется отдельно.</p><button class="btn" data-act="copy-efrsb">Копировать текст сообщения</button></div>` : ''}
      <div class="builder">
        <div class="bcol-form">
          ${free ? freeRail(st) : `
          ${claims ? `<div class="tabs builder-tabs" aria-label="Настройки заявления">
            <button class="tab${claimsOpen ? '' : ' on'}" data-act="builder-tab" data-id="sections" aria-pressed="${!claimsOpen}">Разделы</button>
            <button class="tab${claimsOpen ? ' on' : ''}" data-act="builder-tab" data-id="claims" aria-pressed="${claimsOpen}">Требования</button>
          </div>` : ''}
          ${claimsOpen ? claimsEditor(claims) : `
          <div class="blocks">
            <div class="bh"><h3>Разделы</h3>
              <p class="m">включено ${on} из ${blocks.length}</p></div>
            ${blocks.filter((b) => !offBasis(b)).map(blockRow).join('')}
            ${(() => {
    // Разделы, не относящиеся к выбранным основаниям, раньше стояли в общем
    // списке, каждый со своей пометкой. Шесть серых строк с одинаковой
    // надписью — ровно тот мусор, который мешает найти нужное.
    const rest = blocks.filter(offBasis);
    return rest.length ? `<details class="more"><summary>Ещё ${rest.length} ${D.plural(rest.length, 'раздел', 'раздела', 'разделов')} не по вашему основанию</summary>
              ${rest.map(blockRow).join('')}</details>` : '';
  })()}
          </div>
          <div class="railacts">
            <button class="linkbtn" data-act="reset-blocks">Собрать заново по основаниям</button>
            <button class="linkbtn" data-go="#/blocks">Библиотека блоков</button>
          </div>`}`}
        </div>

        <div class="bcol-paper">
          <div class="preview">
            <div class="ph"><h3>${esc(kind.name)}</h3>
              <span class="m">${free ? 'свободная правка' : esc(c.number || 'дело') + ' · ' + esc(S.partyShort(S.debtorOf(c)) || 'должник')}</span></div>
            ${free ? freeBar() : ''}
            <div class="paper${free ? ' edit' : ''}" id="paper" style="${attr(F.pageCss(formatOf(c)))}"${free ? ' contenteditable="true" spellcheck="true"' : ''}>${previewHtml(c, d, st)}</div>
          </div>
          <div class="check" id="check">${checkPanel(c, d, st)}</div>
        </div>
      </div>`;
  }

  function claimsEditor(block) {
    const parsed = S.splitClaims(block.template);
    const items = block.ref.claimItems || parsed.items;
    if (!items) return `<div class="card"><h3>Требования</h3>
      <p class="hint">В этом заявлении требования записаны сплошным текстом. Здесь можно изменить его целиком.</p>
      <label class="lb" for="claims-text">Просительная часть</label>
      <textarea id="claims-text" data-blocktext="claims" rows="14">${esc(block.template)}</textarea>
      <button class="btn btn-sm" data-act="insert-var" data-id="claims">Вставить переменную</button></div>`;
    return `<div class="card claims-editor"><h3>Требования</h3>
      <p class="hint">Правки сохраняются в этом заявлении. Нумерация обновляется автоматически.</p>
      ${!block.enabled ? '<label class="chk"><input type="checkbox" data-act="toggle-block" data-id="claims"><span>Включить требования в заявление</span></label>' : ''}
      ${items.map((text, i) => `<div class="claim-item">
        <div class="claim-heading"><label class="lb" for="claim-${i}">Требование ${i + 1}</label>
          <button class="linkbtn" data-act="claim-remove" data-id="${i}" aria-label="Удалить требование ${i + 1}">Удалить</button></div>
        <textarea id="claim-${i}" data-claim-index="${i}" rows="6">${esc(text)}</textarea>
        <button class="linkbtn" data-act="claim-var" data-id="${i}">Вставить переменную</button>
      </div>`).join('')}
      ${items.length ? '' : '<p class="note warn">Добавьте хотя бы одно требование.</p>'}
      <button class="btn" data-act="claim-add">Добавить требование</button>
    </div>`;
  }

  function editClaims(change) {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!st || S.isFree(st)) return;
    const block = S.statementBlocks(db, c, d, st).find(b => b.id === 'claims');
    if (!block) return;
    const items = [...(block.ref.claimItems || S.splitClaims(block.template).items || [])];
    change(items);
    block.ref.claimItems = items;
    block.ref.enabled = true;
    st.status = 'draft';
    save(); refreshBuilder();
  }

  /** Раздел не относится к выбранным основаниям и выключен. */
  const offBasis = (b) => !!b.condition && !b.available && !b.enabled;

  function blockRow(b) {
    const open = openBlocks.has(b.id);
    // Пометка осталась одна: текст правился руками. О том, что раздел не по
    // основанию, говорит сама свёртка, в которой он лежит.
    const flags = b.overridden ? '<span class="flag edit">изменён</span>' : '';

    return `<div class="blk${b.enabled ? '' : ' off'}" data-block="${b.id}" draggable="${open ? 'false' : 'true'}">
      <div class="row">
        <span class="grip" title="Перетащите, чтобы изменить порядок">⠿</span>
        <input type="checkbox" data-act="toggle-block" data-id="${b.id}"${b.enabled ? ' checked' : ''}>
        <span class="nm" data-act="open-block" data-id="${b.id}">
          <b>${esc(b.name)}</b><span>${esc(b.description)}</span></span>
        ${flags}
      </div>
      ${open ? `<div class="body">
        <label class="lb">Текст блока</label>
        <textarea data-blocktext="${b.id}" rows="9">${esc(b.template)}</textarea>
        <div class="tools">
          <button class="btn btn-sm" data-act="insert-var" data-id="${b.id}">Вставить переменную</button>
          ${b.overridden ? `<button class="btn btn-sm" data-act="reset-block" data-id="${b.id}">Вернуть текст из библиотеки</button>` : ''}
          <span class="m">Правка действует только в этом заявлении.</span>
        </div>
      </div>` : ''}
    </div>`;
  }

  /** Предпросмотр: незаполненные переменные подсвечены — сразу видно, чего не хватает. */
  function previewHtml(c, d, st) {
    if (S.isFree(st)) return freeHtml(st);
    const paras = S.buildDocument(db, c, d, { mark: true, statement: st });
    if (!paras.length) return '<p class="left" style="color:#8A867F">Не включён ни один блок.</p>';
    return paras.map((p) => {
      if (p.kind === 'table') return X.tableHtml(p, formatOf(c));
      const text = esc(p.text)
        .split(S.MISS_A).join('<span class="miss">')
        .split(S.MISS_B).join('</span>');
      return F.paragraphHtml(p, formatOf(c), text);
    }).join('');
  }

  /* ================= свободное редактирование ================= */

  /*
   * Лист становится contenteditable, и текст правится прямо в нём: Enter
   * делит абзац, Backspace в начале — склеивает, выделение можно выровнять
   * или сделать полужирным. Таблицы по кредитному отчёту правке не поддаются
   * (их строит отчёт, а не человек) и вынуты из-под редактирования целиком:
   * удалить их можно, переписать — нет.
   *
   * Модель абзаца в приложении одна на всю программу: текст, выравнивание,
   * полужирность целой строки. Инлайновой полужирности нет ни в DOCX-писателе,
   * ни в раскладке листов, поэтому нет и здесь — иначе правка молча пропадала
   * бы при выгрузке.
   */
  let freeTables = new Map();

  function freeHtml(st) {
    freeTables = new Map();
    const items = st.free.items;
    if (!items.length) return '<p class="left"><br></p>';
    return items.map((p, i) => {
      if (p.kind === 'table') {
        const tid = 't' + i;
        freeTables.set(tid, p);
        return `<div class="dtwrap" data-tid="${tid}" contenteditable="false">${X.tableHtml(p, formatOf(currentCase()))}</div>`;
      }
      return F.paragraphHtml(p, formatOf(currentCase()), esc(p.text) || '<br>').replace('<p ', `<p data-block-id="${attr(p.blockId || '')}" `);
    }).join('');
  }

  /** Лист → модель. Читается ровно то, что видно, без разбора вложенной вёрстки. */
  function freeRead(root) {
    const out = [];
    for (const el of [...root.children]) {
      const tid = el.dataset && el.dataset.tid;
      if (tid) { const t = freeTables.get(tid); if (t) out.push(t); continue; }
      const cls = el.className || '';
      const copy = el.cloneNode(true);
      for (const img of copy.querySelectorAll('img')) img.replaceWith(document.createTextNode('_________________'));
      for (const br of copy.querySelectorAll('br')) br.replaceWith(document.createTextNode('\n'));
      const align = ['center', 'right', 'left'].find((a) => cls.split(/\s+/).includes(a)) || '';
      out.push({
        kind: 'p',
        text: (copy.classList.contains('signature-row')?[...copy.querySelectorAll('[data-signature-part]')].map(part=>part.textContent).join('\t'):(copy.textContent||'')).replace(/\u00A0/g, ' ').replace(/\n+$/, ''),
        align: align,
        bold: cls.split(/\s+/).includes('b'),
        blockId: el.dataset.blockId || undefined,
        freeStyle: true
      });
    }
    return out.length ? out : [S.newPara()];
  }

  /** Абзацы, которых касается выделение. */
  function freeSelected(root) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return [];
    const range = sel.getRangeAt(0);
    return [...root.children].filter((el) => !(el.dataset && el.dataset.tid) &&
      range.intersectsNode(el));
  }

  function freeApply(what, value) {
    const root = $('#paper');
    const st = currentDoc();
    if (!root || !st || !S.isFree(st)) return;
    const picked = freeSelected(root);
    if (!picked.length) return;

    if (what === 'align') {
      for (const el of picked) {
        el.classList.remove('center', 'right', 'left');
        el.classList.remove('justify');
        if (value) el.classList.add(value);
        el.style.textAlign = value || 'justify';
        el.style.textIndent = ['right','center'].includes(value) ? '0' : '';
      }
    } else {
      // Полужирность — свойство всего абзаца, а не выделенных слов.
      const on = !picked.every((el) => el.classList.contains('b'));
      for (const el of picked) { el.classList.toggle('b', on); el.style.fontWeight = on ? '700' : '400'; }
    }
    st.free.items = freeRead(root);
    save();
    refreshFreeBar();
  }

  /** Кнопки панели подсвечиваются по абзацу, в котором стоит каретка. */
  function refreshFreeBar() {
    const bar = $('#freebar'), root = $('#paper');
    if (!bar || !root) return;
    const picked = freeSelected(root);
    const has = (c) => picked.length > 0 && picked.every((el) => el.classList.contains(c));
    const plain = picked.length > 0 && picked.every((el) =>
      !el.classList.contains('center') && !el.classList.contains('right') && !el.classList.contains('left'));
    for (const b of $$('[data-free]', bar)) {
      const v = b.dataset.free;
      const on = v === 'bold' ? has('b') : v === '' ? plain : has(v);
      b.classList.toggle('on', on);
    }
  }

  /** Левая колонка в свободном режиме: блоков больше нет, есть объяснение. */
  function freeRail(st) {
    const items = st.free.items;
    const words = items.filter((i) => i.kind === 'p')
      .reduce((n, i) => n + (String(i.text).match(/\S+/g) || []).length, 0);
    return `<div class="blocks">
        <div class="bh"><h3>Свободная правка</h3>
          <p class="m">${items.filter((i) => i.kind === 'p').length} ${D.plural(items.filter((i) => i.kind === 'p').length, 'абзац', 'абзаца', 'абзацев')}, ${words} ${D.plural(words, 'слово', 'слова', 'слов')}</p></div>
      </div>
      <div class="note calm" style="margin:0">Текст заморожен ${esc(D.dateShort((st.free.at || '').slice(0, 10)))} и правится руками.
        Разделы и данные дела его больше не меняют: поправите суд или сумму — в этом документе
        останется старое значение.</div>
      <div class="railacts">
        <button class="linkbtn" data-act="free-reassemble">Пересобрать из разделов заново</button>
        <button class="linkbtn" data-act="toggle-free">Вернуться к разделам</button>
      </div>`;
  }

  function freeBar() {
    const b = (v, name, title) =>
      `<button class="fb" data-free="${v}" title="${attr(title)}">${name}</button>`;
    return `<div class="freebar" id="freebar">
      <span class="lbl">Абзац</span>
      ${b('', 'По ширине', 'Выключка по формату — как в основном тексте заявления')}
      ${b('center', 'По центру', 'Заголовки и «ПРОШУ»')}
      ${b('right', 'Справа', 'Шапка документа')}
      ${b('bold', 'Полужирный', 'Полужирным становится весь абзац: в DOCX и на листах другого нет')}
      <span class="m">Enter делит абзац, Backspace в начале — склеивает</span>
    </div>`;
  }

  function checkPanel(c, d, st) {
    const v = S.validate(db, c, d, st);
    let html = '';
    if (v.errors.length) {
      html += '<div class="note warn"><h4>Нельзя сформировать документ</h4><ul>' +
        v.errors.map((e) => `<li>Не заполнено: ${esc(e.field)}</li>`).join('') + '</ul></div>';
    }
    if (v.warnings.length) {
      html += '<div class="note calm"><h4>Проверьте</h4><ul>' +
        v.warnings.map((w) => `<li>${esc(w)}</li>`).join('') + '</ul></div>';
    }
    if (v.missingVars.length) {
      html += '<div class="note calm"><h4>Переменные без значения</h4><ul><li>' +
        v.missingVars.map((n) => esc(D.VAR_INDEX.has(n) ? D.VAR_INDEX.get(n).label : n)).join(', ') +
        '</li></ul></div>';
    }
    if (!html) html = '<div class="note good"><b>Всё заполнено</b> — документ можно выгружать.</div>';
    return html;
  }

  /**
   * На экране сделки перерисовка по каждой букве недопустима — уедет каретка.
   * Но вычисляемые места обновлять надо, иначе человек вводит стоимость,
   * а итог под полем остаётся старым.
   */
  function refreshDeal() {
    const d = currentDeal();
    if (!d) return;
    const verdict = $('#valuation-verdict');
    if (verdict) verdict.innerHTML = valuationVerdict(d);
    const fee = $('#fee-calc');
    if (fee) fee.innerHTML = feeTable(d);
  }

  /** Перерисовка одного реестра: строка поиска при этом не теряет фокус. */
  function refreshRegistry() {
    const body = $('#reg-body');
    if (body) {
      const list = $('.case-list',body), position = [list?.scrollLeft || 0, list?.scrollTop || 0];
      body.innerHTML = casesTable();
      const next = $('.case-list',body);
      if (next) { next.scrollLeft=position[0];next.scrollTop=position[1]; }
    }
  }

  function refreshBuilder() {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!c || !d || !st) return;
    const paper = $('#paper');
    // В свободном режиме лист не пересобирается: там текст, набранный руками,
    // и перерисовка стёрла бы его вместе с кареткой.
    if (paper && !S.isFree(st)) paper.innerHTML = previewHtml(c, d, st);
    const check = $('#check');
    if (check) check.innerHTML = checkPanel(c, d, st);
  }

  /* ================= библиотека блоков ================= */

  function screenBlocks() {
    const lib = S.library(db);
    const own = lib.filter((b) => b.custom).length;
    const rows = lib.map((b) => `<div class="party">
      <div style="min-width:0">
        <div class="nm">${esc(b.name)}</div>
        <div class="rq">${esc(b.group || '')}${b.condition ? ' · условие: ' + esc(b.condition) : ''}${b.edited ? ' · изменён' : ''}${b.custom ? ' · свой блок' : ''}</div>
      </div>
      <div class="sp">
        <button class="btn btn-sm" data-act="edit-lib" data-id="${b.id}">Изменить</button>
        ${b.custom ? `<button class="btn btn-sm danger" data-act="del-lib" data-id="${b.id}">Удалить</button>`
        : (b.edited ? `<button class="btn btn-sm" data-act="reset-lib" data-id="${b.id}">Вернуть исходный</button>` : '')}
      </div>
    </div>`).join('');

    return `<div class="scr"><div class="hero">
        <div class="scr-top">
          <div>
            <h1>Библиотека блоков</h1>
            <p class="m">${lib.length} ${D.plural(lib.length, 'блок', 'блока', 'блоков')}, из них своих ${own}.
              Тексты хранятся отдельно от программы: чтобы поменять формулировку, править код не нужно.</p>
          </div>
          <div class="scr-act"><button class="btn pri" data-act="new-lib">Новый блок</button></div>
        </div>
      </div></div>
      <div class="card">
        <p class="m">Изменения применяются ко всем новым заявлениям. Уже собранные заявления,
          в которых текст блока правился вручную, остаются как есть.</p>
        ${rows}
      </div>`;
  }

  /* ================= модальные окна ================= */

  let closeModal = () => { };

  function openModal(html, onMount) {
    const previousFocus = document.activeElement;
    closeModal();
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal"><div class="box" role="dialog" aria-modal="true" tabindex="-1">${html}</div></div>`;
    const overlay = $('.modal', root), box = $('.box',root), heading = $('h3',box);
    if (heading) { heading.id = 'dialog-title';box.setAttribute('aria-labelledby',heading.id); }
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    function close() {
      root.innerHTML = '';closeModal = () => {};document.removeEventListener('keydown',onKey);
      if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
    }
    function onKey(e) {
      if(!editingAllowed)return;
      if (e.key === 'Escape') {e.preventDefault();close();return;}
      if (e.key !== 'Tab') return;
      const items = $$('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]',box)
        .filter(el => !el.closest('[hidden]') && el.type !== 'hidden');
      if (!items.length) {e.preventDefault();box.focus();return;}
      const first=items[0],last=items.at(-1);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) {e.preventDefault();last.focus();}
      else if (!e.shiftKey && document.activeElement === last) {e.preventDefault();first.focus();}
    }
    document.addEventListener('keydown', onKey);
    closeModal = close;
    if (onMount) onMount(root, close);
    if (box.isConnected) ($$('input,select,textarea,button',box).find(el => !el.closest('[hidden]') && el.type !== 'hidden') || box).focus();
    return close;
  }

  const note = (text) => openModal(`<h3>Сообщение</h3><p class="lead">${esc(text)}</p>
    <div class="foot"><button class="btn pri" data-act="modal-close">Понятно</button></div>`);

  function confirmBox(text, onYes, options = {}) {
    openModal(`<h3>Подтвердите</h3><p class="lead">${esc(text)}</p>
      <div class="foot"><button class="btn" data-act="modal-close">Отмена</button>
      <button class="btn ${options.danger ? 'danger' : 'pri'}" id="confirm-yes">${esc(options.label || 'Да')}</button></div>`, (root, close) => {
      $('#confirm-yes', root).addEventListener('click', () => { close(); onYes(); });
    });
  }

  function partyModal(party, onDone, fixedKind) {
    editParty = party;
    openModal(`<h3>${fixedKind ? 'Должник' : 'Сторона сделки'}</h3>
      <p class="lead">Реквизиты вводятся один раз и подставляются во все заявления по делу.</p>
      <div id="party-body">${partyForm(party, '', 0, fixedKind)}</div>
      <div class="foot"><button class="btn" data-act="modal-close">Отмена</button>
        <button class="btn pri" id="party-save">Сохранить</button></div>`, (root, close) => {
      // Тип стороны меняет набор полей — перерисовываем только тело окна.
      root.addEventListener('change', (e) => {
        const el = e.target.closest('[data-bind="party.kind"]');
        if (!el) return;
        editParty.kind = el.value;
        $('#party-body', root).innerHTML = partyForm(editParty, '', 0, fixedKind);
      });
      $('#party-save', root).addEventListener('click', () => {
        close();
        editParty = null;
        onDone();
      });
    });
  }

  function docModal(doc, onDone) {
    editDoc = doc;
    openModal(`<h3>Документ</h3>
      <p class="lead">Попадёт в список приложений с автоматическим номером.</p>
      <div class="form">
        ${field({ label: 'Тип', bind: 'doc.type', type: 'select', options: D.DOC_TYPES })}
        ${field({ label: 'Наименование', bind: 'doc.name', placeholder: 'Договор купли-продажи' })}
        ${field({ label: 'Номер', bind: 'doc.number' })}
        ${field({ label: 'Дата', bind: 'doc.date', type: 'date' })}
        ${field({ label: 'Имя файла', bind: 'doc.file', placeholder: 'dogovor-15.pdf', hint: 'Только для вашей ориентировки — файл не загружается' })}
        ${field({ label: 'Примечание', bind: 'doc.description', type: 'textarea', wide: true, rows: 2 })}
      </div>
      <div class="foot"><button class="btn" data-act="modal-close">Отмена</button>
        <button class="btn pri" id="doc-save">Сохранить</button></div>`, (root, close) => {
      $('#doc-save', root).addEventListener('click', () => { close(); editDoc = null; onDone(); });
    });
  }

  function profileModal() {
    openModal(`<h3>Профиль</h3>
      <p class="lead">Подставляется в дела, где поля управляющего оставлены пустыми.</p>
      <div class="form">
        ${field({ label: 'ФИО финансового управляющего', bind: 'profile.name', wide: true })}
        ${field({ label: 'СРО', bind: 'profile.sro', wide: true })}
        ${field({ label: 'ИНН', bind: 'profile.inn' })}
        ${field({ label: 'СНИЛС', bind: 'profile.snils' })}
        ${field({ label: 'Регистрационный номер', bind: 'profile.regNumber' })}
        ${field({ label: 'Адрес для корреспонденции', bind: 'profile.address', wide: true })}
        ${field({ label: 'Контакты', bind: 'profile.contacts', wide: true })}
      </div>
      <div class="foot"><button class="btn pri" data-act="modal-close">Готово</button></div>`);
  }

  /** Пикер переменных (§24): вставляет {{ИМЯ}} в позицию каретки. */
  function varsModal(textarea) {
    openModal('<h3>Вставить переменную</h3><p class="lead">Значение подставится при сборке документа.</p>' +
      '<div class="vars">' + D.VARS.map((g) => `<div><h4>${esc(g.group)}</h4>` +
        g.items.map((it) => `<button data-var="${attr(it.name)}">${esc(it.label)}<code>{{${esc(it.name)}}}</code></button>`).join('') +
        '</div>').join('') + '</div>' +
      '<div class="foot"><button class="btn" data-act="modal-close">Закрыть</button></div>',
      (root, close) => {
        root.addEventListener('click', (e) => {
          const b = e.target.closest('[data-var]');
          if (!b) return;
          const token = '{{' + b.dataset.var + '}}';
          const at = textarea.selectionStart == null ? textarea.value.length : textarea.selectionStart;
          const end = textarea.selectionEnd == null ? at : textarea.selectionEnd;
          textarea.value = textarea.value.slice(0, at) + token + textarea.value.slice(end);
          textarea.selectionStart = textarea.selectionEnd = at + token.length;
          close();
          textarea.focus();
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });
      });
  }

  function sheetsModal(st) {
    const c = currentCase(), d = currentDeal();
    if (!c || !d || !st) return;
    const paras = S.buildDocument(db, c, d, { mark: false, statement: st });
    if (!paras.length) return note('Не включён ни один блок — печатать нечего.');

    openModal(`<h3>Листы: ${esc(S.kindOf(st).name.toLowerCase())}</h3>
      <p class="lead">Так документ ляжет на бумагу и в PDF. Печать → «Сохранить как PDF».</p>
      <div class="sheets" id="sheets">${X.buildSheets(paras, {format:formatOf(c)})}</div>
      <div class="foot">
        <span class="left m" id="sheet-count"></span>
        <button class="btn" data-act="modal-close">Закрыть</button>
        <button class="btn" id="sheet-docx">Скачать DOCX</button>
        <button class="btn pri" id="sheet-print">Печать в PDF</button>
      </div>`, (root, close) => {
      const n = $$('.sheet', root).length;
      $('#sheet-count', root).textContent = n + ' ' + D.plural(n, 'лист', 'листа', 'листов');
      fitSheets(root);
      $('#sheet-print', root).addEventListener('click', () => {
        document.body.classList.add('printmode');
        window.print();
        setTimeout(() => document.body.classList.remove('printmode'), 500);
      });
      $('#sheet-docx', root).addEventListener('click', () => exportDocx(st));
    });
  }

  /** Лист A4 шире телефона — ужимаем его под ширину окна, на печать это не влияет. */
  function fitSheets(root) {
    const box = $('#sheets', root);
    if (!box) return;
    const avail = box.clientWidth - 36;
    const first = $('.sheet', box);
    const width = first ? first.offsetWidth : 210 * X.MM;
    const z = avail > 0 ? Math.min(1, avail / width) : 1;
    box.style.setProperty('--zoom', z.toFixed(3));
    // При масштабе transform не сжимает занимаемую высоту — компенсируем вручную,
    // иначе под последним листом остаётся полоса пустоты.
    for (const s of $$('.sheet', box)) s.style.marginBottom = (z < 1 ? (z - 1) * s.offsetHeight + 14 : 14) + 'px';
  }

  function versionsModal() {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!c || !d || !st) return;
    const vs = [...st.versions].reverse();

    const list = vs.length ? vs.map((v) => `<div class="v">
        <b>Версия ${v.no}</b>
        <span class="m">${esc(D.dateShort(v.createdAt.slice(0, 10)))} ${esc(v.createdAt.slice(11, 16))}
          ${v.note ? ' · ' + esc(v.note) : ''}</span>
        <button class="btn btn-sm" data-act="view-version" data-id="${v.id}">Посмотреть</button>
        <button class="btn btn-sm" data-act="restore-version" data-id="${v.id}">Восстановить</button>
      </div>`).join('')
      : '<p class="hint">Версий пока нет. Сохраните текущую — потом можно будет сравнить и вернуться.</p>';

    const options = vs.map((v) => `<option value="${v.id}">Версия ${v.no}</option>`).join('');

    openModal(`<h3>Версии — ${esc(S.kindOf(st).name.toLowerCase())}</h3>
      <p class="lead">Каждая версия — снимок состава блоков и собранного текста.</p>
      <div class="versions">${list}</div>
      ${vs.length ? `<div class="card" style="margin:14px 0 0;box-shadow:none">
        <h3>Сравнение</h3>
        <div class="form">
          <div class="f"><label class="lb">Версия A</label><select id="cmp-a">${options}</select></div>
          <div class="f"><label class="lb">Версия B</label><select id="cmp-b"><option value="current">Текущее состояние</option>${options}</select></div>
        </div>
        <div class="diff" id="diff" style="margin-top:12px"></div>
      </div>` : ''}
      <div class="foot"><button class="btn" data-act="modal-close">Закрыть</button>
        <button class="btn pri" id="ver-save">Сохранить текущую версию</button></div>`, (root, close) => {
      $('#ver-save', root).addEventListener('click', () => { close(); saveVersion(); });

      const a = $('#cmp-a', root), b = $('#cmp-b', root);
      if (a && b) {
        const textOf = (id) => id === 'current' ? S.documentText(db, c, d, st)
          : (st.versions.find((v) => v.id === id) || { text: '' }).text;
        const draw = () => {
          $('#diff', root).innerHTML = S.diffLines(textOf(a.value), textOf(b.value))
            .map((l) => `<span class="${l.op === '+' ? 'add' : l.op === '-' ? 'del' : 'same'}">` +
              esc((l.op === ' ' ? '  ' : l.op + ' ') + l.text) + '</span>').join('');
        };
        a.addEventListener('change', draw);
        b.addEventListener('change', draw);
        draw();
      }

      root.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const v = st.versions.find((x) => x.id === btn.dataset.id);
        if (btn.dataset.act === 'view-version' && v) {
          close();
          openModal(`<h3>Версия ${v.no}</h3><div class="diff">${esc(v.text)}</div>
            <div class="foot"><button class="btn pri" data-act="modal-close">Закрыть</button></div>`);
        } else if (btn.dataset.act === 'restore-version' && v) {
          close();
          confirmBox('Восстановить версию ' + v.no + '? Текущий состав блоков будет заменён.', () => {
            S.restoreVersion(st, v.id);
            saveNow();
            render();
          });
        }
      });
    });
  }

  function libModal(block) {
    editBlock = block;
    const isNew = !block.id;
    openModal(`<h3>${isNew ? 'Новый блок' : 'Блок «' + esc(block.name) + '»'}</h3>
      <p class="lead">Условие показа записывается как <code>deal.unequal = true</code>. Доступны поля
        deal.unequal, deal.harm, deal.affiliation, deal.preference, deal.awareness, deal.objectType,
        deal.performance, deal.gratuitous, deal.amount, deal.documents, case.procedure.</p>
      <div class="form">
        ${field({ label: 'Название блока', bind: 'block.name', wide: true, required: true })}
        ${field({ label: 'Описание', bind: 'block.description', wide: true })}
        ${field({ label: 'Раздел', bind: 'block.group' })}
        ${field({ label: 'Выравнивание', bind: 'block.align', type: 'select', options: [
          { id: 'justify', name: 'По ширине' }, { id: 'center', name: 'По центру' },
          { id: 'right', name: 'По правому краю' }, { id: 'left', name: 'По левому краю' }] })}
        ${field({ label: 'Условие показа', bind: 'block.condition', wide: true, placeholder: 'deal.unequal = true' })}
        <div class="f wide"><label class="lb">Текст шаблона</label>
          <textarea data-bind="block.template" rows="12" id="lib-template">${esc(block.template || '')}</textarea></div>
        <div class="f wide"><label class="chk"><input type="checkbox" data-bind="block.required"
          ${block.required ? 'checked' : ''}><span>Обязательный блок</span></label></div>
      </div>
      <div class="foot">
        <button class="btn left" id="lib-var">Вставить переменную</button>
        <button class="btn" data-act="modal-close">Отмена</button>
        <button class="btn pri" id="lib-save">Сохранить</button>
      </div>`, (root, close) => {
      $('#lib-var', root).addEventListener('click', () => {
        const ta = $('#lib-template', root);
        // Окно переменных заменит текущее — сначала запомним, куда вставлять.
        varsModalKeep(ta, block);
      });
      $('#lib-save', root).addEventListener('click', () => {
        if (!editBlock.name) { note('У блока должно быть название.'); return; }
        saveLibBlock(editBlock);
        editBlock = null;
        close();
        render();
      });
    });
  }

  /*
   * Пикер переменных поверх редактора блока: одно модальное окно на всё
   * приложение, поэтому редактор пересобирается после вставки — с уже
   * изменённым текстом.
   */
  function varsModalKeep(textarea, block) {
    block.template = textarea.value;
    const pos = textarea.selectionStart == null ? textarea.value.length : textarea.selectionStart;
    openModal('<h3>Вставить переменную</h3><p class="lead">Значение подставится при сборке документа.</p>' +
      '<div class="vars">' + D.VARS.map((g) => `<div><h4>${esc(g.group)}</h4>` +
        g.items.map((it) => `<button data-var="${attr(it.name)}">${esc(it.label)}<code>{{${esc(it.name)}}}</code></button>`).join('') +
        '</div>').join('') + '</div>' +
      '<div class="foot"><button class="btn" data-act="modal-close">Закрыть</button></div>',
      (root, close) => {
        root.addEventListener('click', (e) => {
          const b = e.target.closest('[data-var]');
          if (!b) return;
          const token = '{{' + b.dataset.var + '}}';
          block.template = block.template.slice(0, pos) + token + block.template.slice(pos);
          close();
          libModal(block);
        });
      });
  }

  function saveLibBlock(block) {
    if (block.custom || !D.BLOCKS.some((b) => b.id === block.id)) {
      block.custom = true;
      if (!block.id) block.id = 'own_' + S.uid();
      const at = db.customBlocks.findIndex((b) => b.id === block.id);
      if (at >= 0) db.customBlocks[at] = block; else db.customBlocks.push(block);
    } else {
      // Для стандартного блока правится только текст: остальное задано программой,
      // иначе обновление приложения молча потеряло бы чужие настройки.
      db.edits[block.id] = block.template;
    }
    saveNow();
  }

  /* ================= действия ================= */

  function newCase(values = {}) {
    const c = S.newCase();
    c.managerName = db.profile.name;
    c.managerSro = db.profile.sro;
    c.managerAddress = db.profile.address;
    c.managerContacts = db.profile.contacts;
    S.debtorOf(c).fio = values.name || '';
    c.number = values.number || '';
    db.cases.push(c);
    selectedCaseId = c.id;
    find = '';
    return c;
  }

  function startStatement(caseId, initialKind = 'statement', preferredDealId = '') {
    const selected = db.cases.find(c => c.id === caseId) || homeCase();
    const standalone = ['amendment','explanation','attachment_motion'];
    const group = (title, list) => `<optgroup label="${title}">${list.map(k => `<option value="${k.id}"${k.id === initialKind ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</optgroup>`;
    openModal(`<h3>Создать документ</h3>
      <div class="form"><div class="f wide"><label class="lb" for="create-case">Дело</label>
      <select id="create-case">${db.cases.map(c => `<option value="${attr(c.id)}" ${c.id === selected?.id ? 'selected' : ''}>${esc([S.partyName(S.debtorOf(c)) || 'Должник не указан', c.number].filter(Boolean).join(' · '))}</option>`).join('')}
      <option value="new" ${!selected ? 'selected' : ''}>Новое дело</option></select></div>
      <div class="f wide"><label class="lb" for="create-kind">Документ</label><select id="create-kind">
      ${group('Оспаривание сделки и связанные документы', D.DOC_KINDS.filter(k => !standalone.includes(k.id)))}
      ${group('Уточнения, пояснения и приобщение', D.DOC_KINDS.filter(k => standalone.includes(k.id)))}</select></div></div>
      <div id="create-case-fields" class="create-case-fields" ${selected ? 'hidden' : ''}>
        <button class="create-import" id="create-import">${icon('upload')}<span><b>Загрузить печатную форму</b><small>Реквизиты подставятся из DOCX</small></span></button>
        <div class="form"><div><label class="lb" for="create-name">ФИО должника</label><input id="create-name" type="text" autocomplete="off"></div>
        <div><label class="lb" for="create-number">Номер дела</label><input id="create-number" type="text" placeholder="А00-000/2026" autocomplete="off"></div></div>
      </div>
      <div class="form" style="margin-top:16px"><div class="f wide"><label class="lb" for="create-link">Связь со сделкой</label><select id="create-link"></select></div>
      <div class="f wide" id="create-actor-field"><label class="lb" for="create-actor">Кто совершил сделку?</label><select id="create-actor"><option value="debtor">Должник</option><option value="spouse">Супруг / супруга должника</option></select></div>
      <div class="f wide" id="create-source-field" hidden><label class="lb" for="create-source">На основе заявления</label><select id="create-source"></select></div>
      <div class="f wide" id="create-filing-field" hidden><label class="lb" for="create-filing">Дата подачи заявления в суд</label><input type="date" id="create-filing"></div></div>
      <p class="hint" id="create-kind-hint"></p><p class="create-error" id="create-error" role="alert" hidden></p>
      <div class="foot"><button class="btn" data-act="modal-close">Отмена</button><button class="btn pri" id="create-submit">Создать документ</button></div>`, (root, close) => {
      const selectedCase = () => db.cases.find(c => c.id === $('#create-case',root).value);
      const refreshDetails = () => {
        const kind = $('#create-kind',root).value, link = $('#create-link',root).value;
        $('#create-actor-field',root).hidden = link !== 'new';
        $('#create-filing-field',root).hidden = kind !== 'efrsb_filing';
        const deal = selectedCase()?.deals.find(d => d.id === link);
        const sources = (deal ? deal.statements : selectedCase()?.documents || []).filter(st => st.kind === 'statement');
        $('#create-source-field',root).hidden = kind !== 'amendment' || !sources.length;
        $('#create-source',root).innerHTML = '<option value="">Готовый шаблон</option>' + sources.map(st => `<option value="${attr(st.id)}">${esc(st.name || 'Заявление о признании сделки недействительной')}</option>`).join('');
        $('#create-kind-hint',root).textContent = standalone.includes(kind) || link === 'none' ? 'Данные дела подставятся в шаблон. Текст можно сразу редактировать.' : kind === 'efrsb_filing' ? 'Подготовим поля и текст для переноса в ЕФРСБ.' : 'Документ будет использовать сведения выбранной сделки.';
      };
      const refreshLinks = () => {
        const kind = $('#create-kind',root).value, kase = selectedCase();
        $('#create-case-fields',root).hidden = !!kase;
        $('#create-error',root).hidden = true;
        const links = (kase?.deals || []).map(d => `<option value="${attr(d.id)}">${esc(dealLabel(d))}</option>`).join('');
        $('#create-link',root).innerHTML = (kind === 'statement' ? '<option value="new">Новая сделка</option>' : '') + '<option value="none">Без привязки к сделке</option>' + links;
        if (kind !== 'statement' && !standalone.includes(kind) && kase?.deals.length) $('#create-link',root).value = kase.deals[0].id;
        if (kase?.deals.some(d => d.id === preferredDealId)) $('#create-link',root).value = preferredDealId;
        refreshDetails();
      };
      $('#create-case',root).addEventListener('change',refreshLinks);
      $('#create-kind',root).addEventListener('change',refreshLinks);
      $('#create-link',root).addEventListener('change',refreshDetails);
      $('#create-import',root).addEventListener('click', () => importPrintForm(null, {createDocumentKind:$('#create-kind',root).value, unlinked:$('#create-link',root).value === 'none', actor:$('#create-actor',root).value, filingDate:$('#create-filing',root).value}));
      $('#create-submit',root).addEventListener('click', () => {
        let kase = selectedCase();
        const kind = $('#create-kind',root).value, link = $('#create-link',root).value;
        if (!kase) {
          const name = $('#create-name',root).value.trim(), number = $('#create-number',root).value.trim();
          if (!name && !number) { const err=$('#create-error',root);err.textContent='Укажите имя должника или номер дела.';err.hidden=false;$('#create-name',root).focus();return; }
          kase = newCase({name,number});
        }
        if (link === 'new') {
          const actor = $('#create-actor',root).value;
          close(); homeTab='documents'; newDeal(kase.id, actor); return;
        }
        const deal = kase.deals.find(d => d.id === link) || null;
        const source = (deal ? deal.statements : kase.documents).find(st => st.id === $('#create-source',root).value);
        const st = S.createCaseDocument(db,kase,kind,deal,{source,filingDate:$('#create-filing',root).value});
        if (kind === 'statement' && deal) {
          st.guide = {baseline:{}};
          const patches=G.candidate(kase,deal);G.apply(st,patches,Object.keys(patches),kase,deal);deal.guide.step=0;
        }
        selectedCaseId=kase.id;homeTab='documents';close();
        if (!saveNow()) return;
        if(kind==='statement' && deal) go(guideLink(kase,deal));
        else go(builderLink(kase,deal || S.caseDocumentContext(kase),st));
      });
      refreshLinks();
    });
  }

  function newDeal(caseId, actor = 'debtor') {
    const c = caseId ? db.cases.find(c => c.id === caseId) : currentCase();
    if (!c) return;
    const d = S.newDeal();
    d.actor = actor;
    if (actor === 'spouse') S.ensureSpouse(c,d);
    c.deals.push(d);
    c.updatedAt = new Date().toISOString();
    saveNow();
    // Первый вопрос по новой сделке — по какому пункту её оспаривать.
    tabs.deal = 'ground';
    go('#/guide/' + c.id + '/' + d.id);
  }

  function toggleFree() {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!c || !d || !st) return;

    if (S.isFree(st)) {
      confirmBox('Вернуться к сборке из разделов? Текст, написанный руками, будет потерян — ' +
        'документ соберётся заново из блоков и данных дела. Сохраните версию, если правки нужны.', () => {
        S.exitFree(st);
        saveNow(); render();
      });
      return;
    }

    // Снимок перед заморозкой: вернуться к собранному тексту потом будет
    // неоткуда, а сравнить — единственный способ увидеть, что наменяли.
    S.saveVersion(db, c, d, st, 'перед свободной правкой');
    S.enterFree(db, c, d, st);
    saveNow();
    render();
    note('Текст заморожен и теперь правится прямо в листе. Разделы и данные дела его больше ' +
      'не меняют: поправите суд или сумму — здесь останется старое значение. ' +
      'Снимок собранного текста сохранён в версиях.');
  }

  function reassembleFree() {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!c || !d || !st || !S.isFree(st)) return;
    confirmBox('Собрать текст заново из разделов и данных дела? Всё, что написано руками, ' +
      'будет заменено. Свободная правка останется включённой.', () => {
      S.saveVersion(db, c, d, st, 'перед пересборкой');
      S.exitFree(st);
      S.enterFree(db, c, d, st);
      saveNow(); render();
    });
  }

  function saveVersion() {
    const c = currentCase(), d = currentDeal(), st = currentDoc();
    if (!c || !d || !st) return;
    const v = S.saveVersion(db, c, d, st, '');
    saveNow();
    render();
    note('Сохранена версия ' + v.no + '.');
  }

  function exportDocx(st) {
    const c = currentCase(), d = currentDeal();
    if (!c || !d || !st) return;
    const check = S.validate(db, c, d, st);
    const paras = S.buildDocument(db, c, d, { mark: false, statement: st });
    if (!paras.length) return note('Не включён ни один блок — выгружать нечего.');

    const name = X.safeName(S.kindOf(st).file + ' — ' + (c.number || 'дело') + ' — ' +
      (S.partyShort(d.caseDocument ? S.debtorOf(c) : S.counterpartyOf(c, d)) || (d.caseDocument ? 'должник' : 'контрагент')));
    const make = () => {
      X.download(X.docxBytes(paras, name, formatOf(c)), name + '.docx', X.DOCX_MIME);
      st.status = check.ready ? 'ready' : 'draft';
      saveNow();
    };

    const findings = check.errors.map(e => 'Не заполнено: ' + e.field + '.').concat(check.warnings);
    if (check.missingVars.length) findings.push('Пустые поля: ' + check.missingVars.map(n => D.VAR_INDEX.get(n)?.label || n).join(', ') + '.');
    if (findings.length) {
      confirmBox('Черновик: ' + findings.join(' ') + ' Скачать для дальнейшей проверки и заполнения?', make);
    } else {
      make();
    }
  }


  /* ================= импорт печатной формы и отчёта ОКБ ================= */

  /** Разовый выбор файла: скрытый input живёт ровно столько, сколько нужно. */
  function pickFile(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.remove();
        resolve(file || null);
      });
      // Отмена в диалоге события change не даёт — вешаемся на фокус окна.
      window.addEventListener('focus', () => setTimeout(() => {
        if (document.body.contains(input) && !(input.files && input.files.length)) {
          input.remove();
          resolve(null);
        }
      }, 400), { once: true });
      input.click();
    });
  }

  /** Поля печатной формы → дело. Пустое в форме ничего не затирает. */
  function applyPrintForm(kase, data) {
    const set = (obj, key, value) => { if (value) obj[key] = value; };

    set(kase, 'court', data.court);
    set(kase, 'courtAddress', data.courtAddress);
    set(kase, 'number', data.caseNumber);
    set(kase, 'caseStartDate', data.caseStartDate);
    set(kase, 'judicialAct', data.judicialAct);
    set(kase, 'procedure', data.procedure);
    set(kase, 'procedureDate', data.procedureDate);
    set(kase, 'debtorNameGen', data.debtorNameGen);
    set(kase, 'managerName', data.managerName);
    set(kase, 'managerAddress', data.managerAddress);
    set(kase, 'managerInn', data.managerInn);
    set(kase, 'managerSnils', data.managerSnils);
    set(kase, 'managerRegNumber', data.managerRegNumber);
    if (data.sroName) {
      kase.managerSro = data.sroName +
        (data.sroOgrn ? ' (ОГРН ' + data.sroOgrn + (data.sroInn ? ', ИНН ' + data.sroInn : '') +
          (data.sroAddress ? ', адрес: ' + data.sroAddress : '') + ')' : '');
    }

    const debtor = S.debtorOf(kase);
    if (debtor && data.debtorName) {
      // Должник в печатной форме — всегда гражданин.
      debtor.kind = 'person';
      set(debtor, 'fio', data.debtorName);
      set(debtor, 'address', data.debtorAddress);
      set(debtor, 'inn', data.debtorInn);
      set(debtor, 'birthDate', data.debtorBirthDate);
      set(debtor, 'birthPlace', data.debtorBirthPlace);
      set(debtor, 'snils', data.debtorSnils);
    }

    // Ответчик заводится стороной дела, только если форма его уже знает.
    if (data.respondentName && !kase.parties.some((p) => S.partyName(p) === data.respondentName)) {
      const party = S.newParty('person');
      party.fio = data.respondentName;
      party.address = data.respondentAddress || '';
      kase.parties.push(party);
      return party;
    }
    return null;
  }

  async function importPrintForm(cardTarget, options = {}) {
    const file = await pickFile('.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    if (!file) return;

    let data, imported;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      data = IMP.parsePrintForm(await IMP.readDocx(bytes));
      imported = await F.read(bytes);
    } catch (e) {
      return note('Не удалось прочитать файл: ' + (e && e.message ? e.message : e));
    }
    if (!data.court && !data.caseNumber && !data.debtorName) {
      return note('В файле не нашлось ни суда, ни номера дела, ни должника. ' +
        'Похоже, это не печатная форма — заполните дело вручную.');
    }

    const shown = Object.keys(IMP.FIELD_NAMES).filter((k) => data[k]);
    const rows = shown.map((k) => `<tr><td class="sub">${esc(IMP.FIELD_NAMES[k])}</td><td><b>${esc(
      k === 'procedure' ? D.nameOf(D.PROCEDURES, data[k])
        : /Date$/.test(k) ? D.dateShort(data[k]) : data[k])}</b></td></tr>`).join('');
    const lost = data.missing.filter((k) => IMP.FIELD_NAMES[k]).map((k) => IMP.FIELD_NAMES[k]);
    const target = (options.createStatement || options.createDocumentKind) ? null : cardTarget || currentCase();

    openModal(`<h3>Печатная форма прочитана</h3>
      <p class="lead">Распознано ${shown.length} ${D.plural(shown.length, 'поле', 'поля', 'полей')}.
        Проверьте и подтвердите — пустые значения ничего не затрут.</p>
      <table><tbody>${rows}</tbody></table>
      ${F.importHtml(imported, data.managerName)}
      ${lost.length ? `<div class="note calm" style="margin-top:14px">Не нашлось: ${esc(lost.join(', '))}.
        Эти поля заполните руками.</div>` : ''}
      <div class="foot">
        <button class="btn" data-act="modal-close">Отмена</button>
        ${target ? '<button class="btn" id="imp-here">Обновить текущее дело</button>' : ''}
        ${target ? '' : '<button class="btn pri" id="imp-new">Создать дело</button>'}
      </div>`, (root, close) => {
      const finish = (kase) => {
        const respondent = applyPrintForm(kase, data);
        F.attach(kase, imported, Number($('#imp-signature', root).value), data.managerName);
        // Ответчика из формы сразу подставляем в новую сделку — иначе его
        // придётся выбирать руками, хотя приложение его уже знает.
        if (respondent) for (const deal of kase.deals) if (!deal.counterpartyId) deal.counterpartyId = respondent.id;
        if (!saveNow()) return;
        close();
        selectedCaseId = kase.id;
        if (options.createDocumentKind) {
          if (options.createDocumentKind === 'statement' && !options.unlinked) {
            newDeal(kase.id, options.actor);
            if (respondent) kase.deals.at(-1).counterpartyId = respondent.id;
            saveNow();
          } else {
            const st=S.createCaseDocument(db,kase,options.createDocumentKind,null,{filingDate:options.filingDate});
            if(saveNow())go(builderLink(kase,S.caseDocumentContext(kase),st));
          }
        } else if (options.createStatement) {
          newDeal(kase.id);
          if (respondent) kase.deals.at(-1).counterpartyId = respondent.id;
          saveNow();
        } else { go('#/case/' + kase.id); render(); }
      };
      if ($('#imp-new', root)) $('#imp-new', root).addEventListener('click', () => {
        const kase = S.newCase();
        db.cases.push(kase);
        finish(kase);
      });
      if (target) $('#imp-here', root).addEventListener('click', () => finish(target));
    });
  }

  /**
   * Разбор кредитного отчёта. Тот же parser.js, что и в анализаторе отчётов:
   * файл читается в браузере и никуда не отправляется.
   */
  async function importOkb() {
    const kase = currentCase();
    if (!kase) return;
    const file = await pickFile('application/pdf,.pdf');
    if (!file) return;

    const close = openModal(`<h3>Разбираю отчёт</h3>
      <p class="lead" id="okb-text">Читаю файл…</p>
      <div class="meter"><i id="okb-bar" style="width:2%"></i></div>`);
    const step = (text, ratio) => {
      const el = $('#okb-text'), bar = $('#okb-bar');
      if (el) el.textContent = text;
      if (bar) bar.style.width = Math.round(ratio * 100) + '%';
      return new Promise((r) => setTimeout(r, 0));
    };

    try {
      const buf = await file.arrayBuffer();
      const doc = await globalThis.pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const tc = await page.getTextContent();
        pages.push({
          num: n,
          rows: P.buildRows(tc.items.map((it) => ({
            str: it.str, x: it.transform[4], y: it.transform[5], width: it.width
          }))),
          // Нужен старому формату отчёта: статус платежа нарисован иконкой.
          shapes: P.buildShapes(await page.getOperatorList(), globalThis.pdfjsLib.OPS)
        });
        if (n % 4 === 0 || n === doc.numPages) await step(`Страница ${n} из ${doc.numPages}`, n / doc.numPages);
      }

      const parsed = P.parse(pages);
      if (!parsed.contracts.length) {
        throw new Error('в файле не найдено кредитных договоров — похоже, это не отчёт ОКБ или «Кредистории»');
      }
      kase.okb = OKB.compact(parsed);
      kase.okb.fileName = file.name;
      // Состав блоков пересобирать не будем: условие `case.okb = true` откроет
      // таблицы, а включать их или нет — решает человек в конструкторе.
      saveNow();
      close();
      render();

      const starts = OKB.overdueStarts(kase.okb);
      const first = OKB.earliestUncured(starts);
      note('Отчёт разобран: ' + kase.okb.contracts.length + ' ' +
        D.plural(kase.okb.contracts.length, 'обязательство', 'обязательства', 'обязательств') +
        ', просрочка отмечена по ' + starts.length + '. ' +
        (first && first.since ? 'Самая ранняя непогашенная — ' + D.dateShort(first.since) +
          ' (' + first.creditor + '). ' : '') +
        'Таблицы включаются в конструкторе заявления.');
    } catch (e) {
      close();
      note('Не удалось разобрать отчёт: ' + (e && e.message ? e.message : e));
    }
  }

  /* ================= счета должника ================= */

  const ACC = () => globalThis.ZAccounts;

  /** Текст PDF постранично — общий шаг для сведений ФНС и справок банков. */
  async function pdfPages(file, onStep) {
    const buf = await file.arrayBuffer();
    const doc = await globalThis.pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const tc = await (await doc.getPage(n)).getTextContent();
      const t = ACC().pageText(tc.items);
      out.push({ num: n, text: t.text, angle: t.angle });
      if (onStep) await onStep(n, doc.numPages);
    }
    return out;
  }

  function progress(title) {
    const close = openModal(`<h3>${esc(title)}</h3>
      <p class="lead" id="pg-text">Читаю файл…</p>
      <div class="meter"><i id="pg-bar" style="width:2%"></i></div>`);
    return {
      close: close,
      step: (n, total) => {
        const el = $('#pg-text'), bar = $('#pg-bar');
        if (el) el.textContent = 'Страница ' + n + ' из ' + total;
        if (bar) bar.style.width = Math.round(n / total * 100) + '%';
        return new Promise((r) => setTimeout(r, 0));
      }
    };
  }

  async function importFns() {
    const kase = currentCase();
    if (!kase) return;
    const file = await pickFile('application/pdf,.pdf');
    if (!file) return;

    const pg = progress('Читаю сведения ФНС');
    try {
      const pages = await pdfPages(file, pg.step);
      const parsed = ACC().parseFns(pages);
      if (!parsed.banks.length && !parsed.closedOnly.length) {
        throw new Error('в файле не нашлось ни одного номера счёта, сошедшегося с БИК по ключу ' +
          'проверки. Похоже, это не сведения ФНС об открытых и закрытых счетах — или скан ' +
          'распознан настолько плохо, что верить ему нельзя');
      }
      const added = S.applyFns(db, kase, parsed, file.name);
      saveNow();
      pg.close();
      tabs.case = 'accounts';
      render();

      const bad = parsed.unreadable;
      note('Найдено ' + parsed.banks.length + ' ' +
        D.plural(parsed.banks.length, 'банк', 'банка', 'банков') + ' с открытыми счетами' +
        (added < parsed.banks.length ? ' (новых — ' + added + ')' : '') + '. ' +
        (parsed.closed ? 'Закрытых счетов: ' + parsed.closed + ' — в ходатайство они не идут. ' : '') +
        (bad.length ? 'Страницы ' + bad.join(', ') + ' прочитать не удалось: скан перевёрнут, ' +
          'и цифры на нём распознались неверно. Банки с этих страниц добавьте вручную либо ' +
          'загрузите их справки об остатках — банк заведётся сам. ' : '') +
        'Проверьте названия банков: в сведениях ФНС они часто не читаются.');
    } catch (e) {
      pg.close();
      note('Не удалось разобрать сведения: ' + (e && e.message ? e.message : e));
    }
  }

  async function importBalance(bankId) {
    const kase = currentCase();
    if (!kase) return;
    const file = await pickFile('application/pdf,.pdf');
    if (!file) return;

    const pg = progress('Читаю справку банка');
    try {
      const pages = await pdfPages(file, pg.step);
      const text = pages.map((p) => p.text).join('\n');
      const bal = ACC().parseBalance(text);
      const bik = ACC().bikFromStatement(text);

      const clicked = bankId ? (kase.accounts || []).find((b) => b.id === bankId) : null;
      const aim = clicked ? targetBank(kase, clicked, bik, file.name) : { bank: null, moved: '', wrong: '' };
      const bank = aim.bank
        ? applyToBank(aim.bank, bal, bik, file.name)
        : S.applyStatement(db, kase, { bik: bik, total: bal.total, method: bal.method }, file.name);

      saveNow();
      pg.close();
      render();

      const head = aim.moved
        ? 'Справка легла не в ту строку, где нажата кнопка, а к «' + S.bankTitle(bank) +
          '»: этот банк назван в самой справке (' + aim.moved + '). '
        : aim.wrong
          ? 'Справка приложена к «' + S.bankTitle(bank) + '», но в имени файла назван другой банк — ' +
            aim.wrong + '. Проверьте, туда ли она легла. '
          : '';

      if (bal.total == null) {
        note(head + 'Остаток из справки прочитать не удалось: в файле нет текстового слоя — это скан. ' +
          'Впишите сумму по «' + S.bankTitle(bank) + '» вручную, приложение ничего не додумывает.');
      } else {
        note(head + 'Остаток по «' + S.bankTitle(bank) + '» — ' + D.money(bal.total) + ' ₽ (' + bal.method +
          (bal.parts.length > 1 ? ', сумма по ' + bal.parts.length + ' счетам' : '') +
          '). Проверьте цифру по справке и поправьте, если банк печатает её иначе.');
      }
    } catch (e) {
      pg.close();
      note('Не удалось разобрать справку: ' + (e && e.message ? e.message : e));
    }
  }

  const sameBank = (a, b) => {
    const n = (s2) => String(s2 || '').toLowerCase().replace(/[«»"'()\s.,-]/g, '');
    if (!n(a) || !n(b)) return false;
    return n(a).includes(n(b)) || n(b).includes(n(a));
  };

  /**
   * Куда лечь справке.
   *
   * По умолчанию — в ту строку, где нажата кнопка: человек знает, что делает.
   * Но если справка сама называет другой банк из списка — БИК в тексте или
   * название в имени файла, — она уходит туда: промахнуться строкой в списке
   * из восьми банков легко, а неверный остаток в ходатайстве не заметен.
   */
  function targetBank(kase, clicked, bik, fileName) {
    const list = kase.accounts || [];
    const byBik = bik ? list.find((b) => b.bik === bik) : null;
    if (byBik && byBik !== clicked) return { bank: byBik, moved: 'БИК ' + bik, wrong: '' };

    const fromFile = ACC().nameFromFile(fileName);
    if (fromFile && !sameBank(clicked.name, fromFile)) {
      const byName = list.find((b) => b !== clicked && sameBank(b.name, fromFile));
      if (byName) return { bank: byName, moved: 'имя файла', wrong: '' };
      // Другого подходящего банка в списке нет: строку не меняем, но и молчать
      // об этом нельзя.
      if (clicked.name) return { bank: clicked, moved: '', wrong: fromFile };
    }
    return { bank: clicked, moved: '', wrong: '' };
  }

  /** Справка, положенная в выбранную строку банка. */
  function applyToBank(bank, bal, bik, fileName) {
    if (!bank.bik && bik) bank.bik = bik;
    if (!bank.name) bank.name = ACC().bankName(bank.bik, bank.inn, db.banks, ACC().nameFromFile(fileName));
    bank.statement = fileName || '';
    bank.balance = bal.total == null ? bank.balance : String(Math.round(bal.total * 100) / 100);
    bank.balanceNote = bal.total == null ? '' : bal.method;
    if (bank.bik && bank.name) db.banks[bank.bik] = bank.name;
    return bank;
  }

  /* ================= отрисовка ================= */

  function notFound() {
    return `<div class="empty"><b>Ничего не найдено</b>Возможно, запись была удалена.
      <div style="margin-top:16px"><button class="btn pri" data-go="#/">К списку дел</button></div></div>`;
  }

  function render() {
    document.body.classList.add('graphite');
    document.body.classList.toggle('home-screen',route.name==='cases');
    $('#nav-cases').classList.toggle('active',route.name!=='blocks');
    $('#nav-library').classList.toggle('active',route.name==='blocks');
    const app = $('#app');
    app.innerHTML = route.name === 'guide' ? (currentCase() && currentDeal() ? GU.screen(guideCtx()) : notFound()) : route.name === 'case' ? screenCase()
      : route.name === 'deal' ? screenDeal()
        : route.name === 'builder' ? screenBuilder()
          : route.name === 'blocks' ? screenBlocks()
            : screenCases();
    if (route.name === 'guide') save();
    if (route.name === 'builder' && currentDeal() && !currentDeal().caseDocument && currentDoc()?.kind === 'statement') app.insertAdjacentHTML('afterbegin', `<div class="mode-bar"><button class="btn" data-go="#/guide/${route.caseId}/${route.dealId}">Помощник создания заявления</button><span class="m">Конструктор: блоки, свои тексты и свободное редактирование</span></div>`);
    if(route.name==='builder'&&currentDoc()?.guide&&!S.isFree(currentDoc())&&G.needsUpdate(currentDoc(),currentCase(),currentDeal()))app.insertAdjacentHTML('afterbegin','<p class="note warn">Ответы или приложения изменились после сборки. Чтобы обновить заявление и проверить ручные правки, откройте «Обновить заявление» в помощнике.</p>');
    if (route.name === 'builder') save();     // statementBlocks мог достроить состав
    $('#path').innerHTML = pathLine();
    document.title = titleFor() + ' — Конструктор заявлений';
    // Наверх — только при переходе на другой экран: перерисовка после ответа
    // на вопрос не должна утаскивать страницу от места, где человек читает.
    const key = [route.name, route.caseId, route.dealId].join('/');
    if (key !== lastScreen) { lastScreen = key; window.scrollTo(0, 0); }
  }

  let lastScreen = null;

  /**
   * Путь в верхней строке — единственная постоянная часть оформления.
   * Заголовков экрана и хлебных крошек по отдельности нет: где мы находимся,
   * сказано один раз и в одном месте.
   */
  function pathLine() {
    const bits = [];
    const link = (href, text) => `<a href="${href}">${esc(text)}</a>`;
    const c = currentCase(), d = currentDeal(), st = currentDoc();

    if (route.name === 'cases') return '<b>Мои дела</b>';
    bits.push(link('#/', 'Мои дела'));
    if (route.name === 'blocks') { bits.push('<b>библиотека блоков</b>'); return bits.join('<i>·</i>'); }
    if (!c) return bits.join('<i>·</i>');

    const num = c.number || 'дело без номера';
    const debtor = S.partyShort(S.debtorOf(c));
    if (route.name === 'case') bits.push('<b>' + esc(num) + '</b>', esc(debtor));
    else bits.push(link('#/case/' + c.id, num), esc(debtor));

    if (d && !d.caseDocument) {
      const name = S.dealTypeName(d) + (d.date ? ' от ' + D.dateShort(d.date) : '');
      if (route.name === 'deal') bits.push('<b>' + esc(name) + '</b>');
      else bits.push(link('#/deal/' + c.id + '/' + d.id, name));
    }
    if (route.name === 'builder' && st) bits.push('<b>' + esc(S.kindOf(st).name.toLowerCase()) + '</b>');
    return bits.filter(Boolean).join('<i>·</i>');
  }

  function titleFor() {
    const c = currentCase();
    if (route.name === 'guide') return 'Помощник';
    if (route.name === 'builder') return 'Конструктор';
    if (route.name === 'blocks') return 'Библиотека блоков';
    if (c) return c.number || 'Дело';
    return 'Мои дела';
  }

  /* ================= события ================= */

  document.addEventListener('input', (e) => {
    const el = e.target;

    if (el.dataset.claimIndex !== undefined) {
      editClaims(items => { items[Number(el.dataset.claimIndex)] = el.value; });
      return;
    }

    if (el.id === 'find') {
      find = el.value;
      refreshRegistry();
      return;
    }

    // Правка прямо в листе. Перерисовывать лист на каждую букву нельзя —
    // уедет каретка, — поэтому здесь только чтение разметки в модель.
    if (el.id === 'paper' && el.isContentEditable) {
      const st = currentDoc();
      if (st && S.isFree(st)) { st.free.items = freeRead(el); save(); }
      return;
    }

    if (el.dataset.blocktext) {
      const d = currentDeal();
      if (!d) return;
      const st = currentDoc();
      const ref = st && st.blocks.find((b) => b.id === el.dataset.blocktext);
      if (ref) { ref.text = el.value; if (ref.id === 'claims') delete ref.claimItems; save(); refreshBuilder(); }
      return;
    }

    if (!el.dataset.bind || el.type === 'radio' || el.type === 'checkbox') return;
    setPath(el.dataset.bind, el.dataset.kind === 'money' ? normMoney(el.value) : el.value);
    save();
    if (route.name === 'builder') refreshBuilder();
    else if (route.name === 'deal') refreshDeal();
    else if (route.name === 'guide') GU.refresh(guideCtx());
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (route.name === 'guide' && currentDeal() && GU.change(el, guideCtx())) return;

    if (el.dataset.arr) {
      const r = resolve(el.dataset.arr);
      if (!r) return;
      const list = new Set(r.obj[r.key] || []);
      if (el.checked) list.add(el.value); else list.delete(el.value);
      r.obj[r.key] = [...list];
      saveNow();
      if (route.name === 'builder') refreshBuilder();
      if (route.name === 'guide') render();
      return;
    }

    if (!el.dataset.bind) return;

    // Поля в модальном окне перерисовывает само окно: общий render()
    // трогает только основной экран.
    const inModal = !!(el.closest && el.closest('#modal-root'));

    if (el.type === 'radio') {
      if (!el.checked) return;
      const path = el.dataset.bind;
      // Часть переключателей отвечает «да / нет» — их значение булево.
      setPath(path, el.value === 'true' ? true : el.value === 'false' ? false : el.value);
      // Способ передачи имущества меняет состав правовых блоков так же,
      // как выбор основания.
      if (path === 'deal.valuation.gratuitous') {
        const kase = currentCase(), deal = currentDeal();
        if (kase && deal) for(const st of deal.statements.filter(st=>!st.guide&&!S.isFree(st))) for(const b of S.statementBlocks(db,kase,deal,st)) if(b.condition&&!b.overridden)b.ref.enabled=b.available;
      }
      saveNow();
      if (!inModal) render();
      return;
    }

    if (el.type === 'checkbox') {
      setPath(el.dataset.bind, el.checked);
      saveNow();
      return;
    }

    if (el.dataset.kind === 'money') {
      el.value = normMoney(el.value);
      setPath(el.dataset.bind, el.value);
    } else {
      setPath(el.dataset.bind, el.dataset.bind === 'deal.valuation.gratuitous' ? el.value === 'true' : el.value);
    }
    saveNow();

    // Селект может менять состав полей (тип сделки, тип стороны, контрагент).
    if ((el.tagName === 'SELECT' || route.name==='guide' && el.dataset.bind==='deal.valuation.date') && !inModal) render();
    else if (route.name === 'builder') refreshBuilder();
    else if (route.name === 'deal') refreshDeal();
    else if (route.name === 'guide') GU.refresh(guideCtx());
  });

  document.addEventListener('click', (e) => {
    const fb = e.target.closest('[data-free]');
    if (fb) {
      const v = fb.dataset.free;
      freeApply(v === 'bold' ? 'bold' : 'align', v === 'bold' ? null : v);
      return;
    }

    const gb = e.target.closest('[data-guide]');
    if (gb) { GU.action(gb, guideCtx()).catch(err => note('Не удалось выполнить: '+err.message)); return; }
    const nav = e.target.closest('[data-go]');
    if (nav) { go(nav.dataset.go); return; }

    const tab = e.target.closest('[data-tab]');
    if (tab) {
      const [screen, id] = tab.dataset.tab.split(':');
      tabs[screen] = id;
      render();
      return;
    }

    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const id = btn.dataset.id;
    const c = currentCase(), d = currentDeal();

    switch (act) {
      case 'card-new-deal': newDeal(id); break;
      case 'card-import': { const target=db.cases.find(x=>x.id===id); if(target) importPrintForm(target); break; }
      case 'modal-close': closeModal(); break;
      case 'start-statement': startStatement(); break;
      case 'create-document': startStatement(id,'statement',btn.dataset.deal || ''); break;
      case 'select-case': selectedCaseId=id;homeTab='documents';refreshRegistry();$$('[data-act="select-case"]').find(el=>el.dataset.id===id)?.focus({preventScroll:true});break;
      case 'home-tab': homeTab=id==='data'?'data':'documents';refreshRegistry();$('#home-'+homeTab)?.focus();break;
      case 'import-form': importPrintForm(); break;
      case 'toggle-free': toggleFree(); break;
      case 'free-reassemble': reassembleFree(); break;
      case 'import-okb': importOkb(); break;
      case 'import-fns': importFns(); break;
      case 'import-balance': importBalance(id); break;
      case 'add-bank':
        c.accounts.push(S.newBank({ source: 'manual' }));
        saveNow(); render();
        break;
      case 'del-bank':
        c.accounts = c.accounts.filter((b) => b.id !== id);
        saveNow(); render();
        break;
      case 'drop-fns':
        confirmBox('Убрать сведения ФНС? Банки и остатки останутся — удалится только отметка о файле.', () => {
          c.accountsMeta = null;
          saveNow(); render();
        });
        break;

      case 'drop-okb':
        confirmBox('Убрать кредитный отчёт из дела? Таблицы по нему исчезнут из заявлений.', () => {
          c.okb = null;
          saveNow(); render();
        });
        break;

      case 'new-deal': newDeal(); break;

      case 'del-case': {
        const target = id ? db.cases.find(x => x.id === id) : c;
        if (!target) break;
        const name = [S.partyName(S.debtorOf(target)), target.number].filter(Boolean).join(' · ') || 'без названия';
        confirmBox('Удалить дело «' + name + '» со всеми сделками и заявлениями? Отменить удаление будет нельзя.', () => {
          db.cases = db.cases.filter(x => x.id !== target.id);
          selectedCaseId = homeCase()?.id || '';
          homeTab = 'documents';
          if (!saveNow()) return;
          if (route.name === 'cases') { render(); ($('.case-choice.selected') || $('#find'))?.focus(); }
          else go('#/');
        }, { label: 'Удалить дело', danger: true });
        break;
      }

      case 'del-deal':
        confirmBox('Удалить сделку вместе с заявлением?', () => {
          c.deals = c.deals.filter((x) => x.id !== d.id);
          saveNow(); go('#/case/' + c.id);
        });
        break;

      case 'clone-deal': {
        const copy = S.cloneDeal(d);
        c.deals.push(copy);
        saveNow();
        go('#/deal/' + c.id + '/' + copy.id);
        break;
      }

      case 'new-party': {
        const p = S.newParty('org');
        partyModal(p, () => {
          c.parties.push(p);
          if (d && !d.counterpartyId) d.counterpartyId = p.id;
          saveNow(); render();
        });
        break;
      }

      case 'edit-party': {
        const p = S.findParty(c, id);
        if (p) partyModal(p, () => { saveNow(); render(); }, p.id === c.debtorId);
        break;
      }

      case 'del-party':
        confirmBox('Удалить сторону? В сделках, где она выбрана, контрагент станет пустым.', () => {
          c.parties = c.parties.filter((x) => x.id !== id);
          for (const deal of c.deals) if (deal.counterpartyId === id) deal.counterpartyId = '';
          saveNow(); render();
        });
        break;

      case 'new-doc': {
        const doc = S.newDocument();
        docModal(doc, () => { d.documents.push(doc); saveNow(); render(); });
        break;
      }

      case 'edit-doc': {
        const doc = d.documents.find((x) => x.id === id);
        if (doc) docModal(doc, () => { saveNow(); render(); });
        break;
      }

      case 'del-doc':
        d.documents = d.documents.filter((x) => x.id !== id);
        saveNow(); render();
        break;

      case 'toggle-attach': {
        const doc = d.documents.find((x) => x.id === id);
        if (doc) { doc.attach = btn.checked; saveNow(); render(); }
        break;
      }

      case 'toggle-ground': {
        const set = new Set(d.grounds || []);
        if (btn.checked) set.add(id); else set.delete(id);
        S.setGrounds(d, [...set]);
        // Состав правовых блоков пересобирается по выбору: он и есть ответ
        // на вопрос «что доказываем».
        for (const st of d.statements.filter(st=>!st.guide&&!S.isFree(st))) {
          for (const b of S.statementBlocks(db, c, d, st)) {
            if (b.condition) b.ref.enabled = b.available;
          }
        }
        saveNow(); render();
        break;
      }

      case 'toggle-block': {
        const st = currentDoc();
        const ref = st && st.blocks.find((b) => b.id === id);
        if (ref) {
          ref.enabled = btn.checked;
          btn.closest('.blk').classList.toggle('off', !ref.enabled);
          const counter = $('.blocks .bh .m');
          if (counter) {
            const on = st.blocks.filter((b) => b.enabled).length;
            counter.textContent = 'включено ' + on + ' из ' + st.blocks.length;
          }
          save(); refreshBuilder();
        }
        break;
      }

      case 'open-block':
        if (openBlocks.has(id)) openBlocks.delete(id); else openBlocks.add(id);
        render();
        break;

      case 'builder-tab':
        builderTab = id === 'claims' ? 'claims' : 'sections';
        render();
        break;
      case 'claim-add':
        editClaims(items => items.push(''));
        render();
        $$('.claims-editor textarea').at(-1)?.focus();
        break;
      case 'claim-remove':
        editClaims(items => items.splice(Number(id), 1));
        render();
        break;
      case 'claim-var': {
        const ta = $(`[data-claim-index="${id}"]`);
        if (ta) varsModal(ta);
        break;
      }

      case 'insert-var': {
        const ta = $(`[data-blocktext="${id}"]`);
        if (ta) varsModal(ta);
        break;
      }

      case 'reset-block': {
        const st = currentDoc();
        const ref = st && st.blocks.find((b) => b.id === id);
        if (ref) { ref.text = null; if (ref.id === 'claims') delete ref.claimItems; saveNow(); render(); }
        break;
      }

      case 'reset-blocks':
        confirmBox('Собрать состав блоков заново по ответам на вопросы? Ручные правки состава пропадут.', () => {
          const st = currentDoc();
          const claims = st.blocks.find(b => b.id === 'claims');
          st.blocks = [];
          S.statementBlocks(db, c, d, st);
          if (Array.isArray(claims?.claimItems)) st.blocks.find(b => b.id === 'claims').claimItems = claims.claimItems;
          saveNow(); render();
        });
        break;

      case 'save-version': saveVersion(); break;
      case 'versions': versionsModal(); break;
      case 'remove-facsimile':
        if (c && c.presentation) { c.presentation.signature = null; c.presentation.signatureOwner = ''; saveNow(); render(); }
        break;
      case 'preview-sheets': sheetsModal(id ? S.findStatement(d, id) : currentDoc()); break;
      case 'copy-efrsb': {
        const text = S.buildDocument(db,c,d,{statement:currentDoc()}).filter(p => p.blockId !== 'efrsb_fields').map(p => p.text || '').join('\n');
        const fallback = () => openModal(`<h3>Текст сообщения</h3><p class="hint">Выделите и скопируйте текст для ЕФРСБ.</p><textarea id="efrsb-copy-text" rows="15" readonly>${esc(text)}</textarea><div class="foot"><button class="btn" data-act="modal-close">Закрыть</button></div>`, root => { const ta=$('#efrsb-copy-text',root);ta.focus();ta.select(); });
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => note('Текст сообщения скопирован.')).catch(fallback);
        else fallback();
        break;
      }
      case 'export-docx': exportDocx(id ? S.findStatement(d, id) : currentDoc()); break;

      case 'add-doc-kind': {
        const st = S.createCaseDocument(db,c,id,d.caseDocument ? null : d);
        saveNow();
        go('#/builder/' + c.id + '/' + d.id + '/' + st.id);
        break;
      }

      case 'del-case-document': {
        const kase=db.cases.find(x=>x.id===btn.dataset.case),st=kase?.documents.find(x=>x.id===id);
        if (!st) break;
        confirmBox('Удалить «'+(st.name || S.kindOf(st).name)+'» вместе с версиями?',()=>{
          kase.documents=kase.documents.filter(x=>x.id!==id);
          if(saveNow())render();
        },{label:'Удалить документ',danger:true});
        break;
      }

      case 'del-doc-kind': {
        const st = S.findStatement(d, id);
        if (!st) break;
        confirmBox('Удалить «' + S.kindOf(st).name.toLowerCase() + '» вместе с версиями?', () => {
          if (d.caseDocument) c.documents = c.documents.filter(x => x.id !== id);
          else d.statements = d.statements.filter((x) => x.id !== id);
          saveNow(); render();
        });
        break;
      }

      case 'new-lib':
        libModal({ id: '', name: '', description: '', group: 'Свои блоки', align: 'justify', condition: '', template: '', custom: true });
        break;

      case 'edit-lib': {
        const b = S.library(db).find((x) => x.id === id);
        if (b) libModal(JSON.parse(JSON.stringify(b)));
        break;
      }

      case 'reset-lib':
        delete db.edits[id];
        saveNow(); render();
        break;

      case 'del-lib':
        confirmBox('Удалить свой блок из библиотеки?', () => {
          db.customBlocks = db.customBlocks.filter((x) => x.id !== id);
          saveNow(); render();
        });
        break;
    }
  });

  /* ---------- перетаскивание блоков ---------- */

  let dragId = null;

  // Подсветка кнопок панели идёт за кареткой: где стоит курсор, то и отмечено.
  document.addEventListener('selectionchange', () => {
    if (route.name !== 'builder') return;
    const st = currentDoc();
    if (st && S.isFree(st)) refreshFreeBar();
  });

  document.addEventListener('dragstart', (e) => {
    const blk = e.target.closest ? e.target.closest('.blk') : null;
    if (!blk) return;
    // Из раскрытого блока тянут текст, а не сам блок.
    if (e.target.closest('.body')) { e.preventDefault(); return; }
    dragId = blk.dataset.block;
    blk.classList.add('drag');
    e.dataTransfer.effectAllowed = 'move';
    // Firefox не начнёт перетаскивание без данных в буфере.
    e.dataTransfer.setData('text/plain', dragId);
  });

  document.addEventListener('dragend', () => {
    dragId = null;
    for (const el of $$('.blk')) el.classList.remove('drag', 'over');
  });

  document.addEventListener('dragover', (e) => {
    const blk = e.target.closest ? e.target.closest('.blk') : null;
    if (!dragId || !blk || blk.dataset.block === dragId) return;
    e.preventDefault();
    for (const el of $$('.blk')) el.classList.toggle('over', el === blk);
  });

  document.addEventListener('drop', (e) => {
    const blk = e.target.closest ? e.target.closest('.blk') : null;
    const d = currentDeal();
    if (!dragId || !blk || !d) return;
    e.preventDefault();

    const st = currentDoc();
    if (!st) return;
    const list = st.blocks;
    const from = list.findIndex((b) => b.id === dragId);
    const to = list.findIndex((b) => b.id === blk.dataset.block);
    if (from < 0 || to < 0 || from === to) return;

    list.splice(to, 0, list.splice(from, 1)[0]);
    list.forEach((b, i) => { b.order = i; });
    dragId = null;
    saveNow();
    render();
  });

  /* ---------- шапка и маршрут ---------- */

  document.addEventListener('keydown', e => {
    if (!e.target.matches?.('.workspace-tabs [role="tab"]') || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const tabs=$$('.workspace-tabs [role="tab"]');
    const index=e.key==='Home'?0:e.key==='End'?tabs.length-1:(tabs.indexOf(e.target)+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    tabs[index].click();
  });
  $('#btn-profile').addEventListener('click', profileModal);

  function openRoute() {
    route = parseHash();
    if (route.caseId) { selectedCaseId=route.caseId;homeTab='documents'; }
    const d = currentDeal();
    if (d && route.name === 'builder') currentDoc().lastOpenedAt = new Date().toISOString();
    if (d && route.name === 'guide') d.guide.lastOpenedAt = new Date().toISOString();
    render();
  }
  addEventListener('hashchange',()=>{if(editingAllowed)openRoute();});
  addEventListener('storage',event=>{if(editingAllowed&&(event.key===S.KEY||event.key===null)&&!S.isCurrent(db))storageNotice('Данные изменены в другой вкладке. Эта вкладка не перезапишет их.');});
  addEventListener('pagehide',()=>{if(editingAllowed)saveNow();clearTimeout(saveTimer);if(releaseEditor){releaseEditor();releaseEditor=null;}editingAllowed=false;});
  addEventListener('pageshow',event=>{if(event.persisted)startEditor();});
  addEventListener('resize', () => { if ($('#sheets')) fitSheets(document); });
  addEventListener('beforeunload',event=>{if(editingAllowed)saveNow();if(S.changed(db)){event.preventDefault();event.returnValue='';}});

  startEditor();
})();
