/* Local, deterministic interview. Facts are supplied and confirmed by the user. */
(function () {
  'use strict';
  const S=()=>globalThis.ZStore, D=()=>globalThis.ZData;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const opts=xs=>xs.map(([id,name])=>({id,name}));
  const yes=opts([['','Не отвечено'],['yes','Да'],['no','Нет'],['unknown','Неизвестно']]);
  const grounds=['unequal','harm','preference','sham'];
  const questions=[
    {id:'payment',label:'Сколько фактически получено за имущество?',type:'money',grounds:['harm']},
    {id:'financial',label:'Какие признаки финансового состояния установлены?',type:'select',options:opts([['','Не отвечено'],['insolvent','Неплатёжеспособность'],['insufficient','Недостаточность имущества'],['both','Оба признака'],['none','Признаки не установлены'],['unknown','Неизвестно']]),grounds:['harm','preference']},
    {id:'financialDate',label:'На какую дату установлены признаки?',type:'date',grounds:['harm','preference'],when:a=>['insolvent','insufficient','both'].includes(a.financial)},
    {id:'financialTiming',label:'Когда возникли признаки относительно сделки?',type:'select',options:opts([['','Не отвечено'],['before','Имелись на дату сделки'],['result','Возникли в результате сделки'],['unknown','Неизвестно']]),grounds:['harm','preference']},
    {id:'assets',label:'Стоимость имущества на указанную дату, ₽',type:'money',grounds:['harm','preference'],when:a=>['insufficient','both'].includes(a.financial)},
    {id:'liabilities',label:'Размер обязательств на ту же дату, ₽',type:'money',grounds:['harm','preference'],when:a=>['insufficient','both'].includes(a.financial)},
    {id:'assetList',label:'Какое имущество и какие обязательства учтены?',grounds:['harm','preference'],when:a=>['insufficient','both'].includes(a.financial)},
    {id:'purposeRoute',label:'Как обосновываем цель причинить вред?',type:'select',options:opts([['','Не отвечено'],['direct','Конкретные обстоятельства и прямые доказательства'],['presumption','Совокупность условий законной презумпции'],['both','Оба направления']]),grounds:['harm']},
    {id:'purpose',label:'Какие действия и обстоятельства указывают на цель причинить вред?',grounds:['harm'],when:a=>['direct','both'].includes(a.purposeRoute)},
    {id:'presumption',label:'Какое дополнительное условие презумпции установлено?',type:'select',options:opts([['','Не выбрано'],['gratuitous','Безвозмездность'],['interested','Заинтересованное лицо по статье 19'],['use','Продолжение владения, пользования или распоряжения'],['concealment','Сокрытие имущества / документов или смена адреса без уведомления кредиторов'],['other','Иное условие пункта 2 статьи 61.2 — описать ниже']]),grounds:['harm'],when:a=>['presumption','both'].includes(a.purposeRoute)},
    {id:'presumptionFacts',label:'Опишите факты и выполнение условий выбранной презумпции',grounds:['harm'],when:a=>['presumption','both'].includes(a.purposeRoute)},
    {id:'relation',label:'Какая связь между сторонами установлена?',type:'select',options:opts([['','Не отвечено'],['spouse','Супруги'],['family','Родственники'],['address','Совпадает адрес'],['corporate','Корпоративная связь'],['other','Иная связь'],['none','Связь не установлена'],['unknown','Неизвестно']])},
    {id:'relationFacts',label:'Кто с кем связан и чем подтверждается связь?',when:a=>a.relation&&!['none','unknown'].includes(a.relation)},
    {id:'interested',label:'Проверено ли соответствие связи критериям статьи 19?',type:'select',options:yes,when:a=>a.relation&&!['none','unknown'].includes(a.relation)},
    {id:'continuedUse',label:'Должник продолжал пользоваться имуществом или определять его судьбу?',type:'select',options:yes},
    {id:'useFacts',label:'Кто пользовался имуществом, оформлял страховку, оплачивал содержание?',when:a=>a.continuedUse==='yes'},
    {id:'pledge',label:'Имущество находится в залоге?',type:'select',options:yes},
    {id:'pledgeFacts',label:'Укажите залогодержателя, обязательство и условия залога',when:a=>a.pledge==='yes'},
    {id:'awarenessRoute',label:'Как обосновываем знание контрагента?',type:'select',options:opts([['','Не отвечено'],['direct','Переписка, доступ к документам и иные факты'],['interested','Презумпция для заинтересованного лица'],['circumstances','Осведомлённость о финансовом состоянии или ущемлении кредиторов'],['unknown','Пока неизвестно']]),grounds:['harm','preference']},
    {id:'awareness',label:'Что именно контрагент знал на дату сделки и откуда?',grounds:['harm','preference']},
    {id:'harmKind',label:'Как сделка повлияла на удовлетворение требований кредиторов?',type:'select',options:opts([['','Не отвечено'],['outflow','Выбыло ликвидное имущество без соразмерного возмещения'],['liability','Увеличились обязательства'],['claim','Утрачено право получить деньги или имущество'],['other','Иной вред'],['unknown','Пока неизвестно']]),grounds:['harm']},
    {id:'harm',label:'Опишите причинённый вред, его размер и связь со сделкой',grounds:['harm']},
    {id:'obligation',label:'Какое обязательство исполнено или обеспечено? Когда оно возникло и когда подлежало исполнению?',grounds:['preference']},
    {id:'preferenceKind',label:'В чём выражается предпочтение?',type:'select',options:opts([['','Не выбрано'],['security','Обеспечение ранее возникшего обязательства'],['order','Изменение очередности по ранее возникшему обязательству'],['early','Досрочное удовлетворение при просроченных долгах другим'],['more','Получено больше, чем при расчётах в порядке очередности'],['other','Иное — описать']]),grounds:['preference']},
    {id:'preference',label:'Какие другие кредиторы существовали и что получил контрагент по сравнению с ними?',grounds:['preference']},
    {id:'intent',label:'Имелось ли у сторон намерение создать соответствующие сделке правовые последствия?',type:'select',options:yes,grounds:['sham']},
    {id:'transfer',label:'Была ли фактическая передача имущества?',type:'select',options:yes,grounds:['sham']},
    {id:'settlement',label:'Произведены ли фактические расчёты?',type:'select',options:yes,grounds:['sham']},
    {id:'sham',label:'Какие согласованные действия сторон указывают на совершение сделки лишь для вида?',grounds:['sham']}
  ];
  function fresh(){return {step:0,extras:{},answers:{},proofs:{},confirmed:{},evidence:[],creditorIds:[],creditorFormat:'table',dateBasis:'date',statementId:''};}
  function ensure(d){d.guide=Object.assign(fresh(),d.guide||{}); return d.guide;}
  function optionalGroup(id) {
    if (['relation','relationFacts','interested'].includes(id)) return 'relation';
    if (['continuedUse','useFacts'].includes(id)) return 'use';
    if (['pledge','pledgeFacts'].includes(id)) return 'pledge';
    return '';
  }
  function extraEnabled(d, group) {
    const w=ensure(d),a=w.answers;
    if (w.extras[group]) return true;
    const harm=(d.grounds||[]).includes('harm');
    const awareness=(d.grounds||[]).some(g=>['harm','preference'].includes(g));
    return group==='relation' && ((harm&&['presumption','both'].includes(a.purposeRoute)&&a.presumption==='interested')||(awareness&&a.awarenessRoute==='interested')) || group==='use'&&harm&&['presumption','both'].includes(a.purposeRoute)&&a.presumption==='use';
  }
  function visible(d) {
    const w=ensure(d);
    return questions.filter(q=>(!q.grounds||q.grounds.some(g=>(d.grounds||[]).includes(g)))&&(!optionalGroup(q.id)||extraEnabled(d,optionalGroup(q.id)))&&(!q.when||q.when(w.answers)));
  }
  function routeSteps(d) {
    const gs=d.grounds||[];
    return [0,1,...(gs.includes('unequal')?[2]:[]),...(gs.some(g=>['harm','preference','sham'].includes(g))?[3]:[]),...(gs.some(g=>['harm','preference'].includes(g))?[4]:[]),5];
  }
  const canNsis=d=>d.object.kind==='vehicle'&&extraEnabled(d,'use')&&ensure(d).answers.continuedUse==='yes';
  const num=v=>v===''||v==null||!Number.isFinite(Number(v))?null:Number(v);
  function validDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;}
  function minusMonths(s,n){const [y,m,d]=s.split('-').map(Number);const v=new Date(Date.UTC(y,m-1-n,1));const end=new Date(Date.UTC(v.getUTCFullYear(),v.getUTCMonth()+1,0)).getUTCDate();v.setUTCDate(Math.min(d,end));return v.toISOString().slice(0,10);}
  function period(c,d,g){const w=ensure(d);const date=w.dateBasis==='performance'?d.performance.date:w.dateBasis==='contract'?d.contractDate:d.date; const base=c.caseStartDate;
    if(g==='sham')return {status:'separate',text:'Ст. 170 ГК РФ: период по ст. 61.2 не применяется; исковая давность проверяется отдельно.'};
    if(!validDate(date)||!validDate(base))return {status:'unknown',text:'Для проверки периода укажите корректные дату оспариваемого действия и дату принятия заявления.'};
    const months=g==='unequal'?12:g==='harm'?36:6;
    const status=date>=base?'after':date<minusMonths(base,months)?'outside':g==='preference'&&date<minusMonths(base,1)?'six':'within';
    return {date,base,status,text: status==='after'?`Оспариваемое действие ${D().dateShort(date)} совершено в дату принятия заявления или после неё (${D().dateShort(base)}).`:status==='outside'?`Дата ${D().dateShort(date)} выходит за период ${months} мес. до ${D().dateShort(base)}.`:status==='six'?'Действие попадает в период от одного до шести месяцев: нужны дополнительные условия пункта 3 статьи 61.3.':`Дата ${D().dateShort(date)} входит в период ${g==='preference'?1:months} мес. до ${D().dateShort(base)}.`};
  }
  const proofGroups={financialDate:'financial',financialTiming:'financial',assets:'assetList',liabilities:'assetList',relation:'relationFacts',interested:'relationFacts',pledge:'pledgeFacts',harmKind:'harm',awarenessRoute:'awareness',preferenceKind:'preference',intent:'sham',transfer:'sham',settlement:'sham',presumption:'presumptionFacts',purposeRoute:'purpose'};
  function proofKey(w,id){return w.proofs[id]?id:(proofGroups[id]||id);}
  function proofText(w,id){return String(w.proofs[proofKey(w,id)]||'').trim();}
  function supported(w,id){return !!w.confirmed[proofKey(w,id)]&&!!proofText(w,id);}
  function presumption(d){const w=ensure(d),a=w.answers;const financial=['insolvent','insufficient','both'].includes(a.financial)&&validDate(a.financialDate)&&['before','result'].includes(a.financialTiming)&&supported(w,'financial');
    const actionDate=period({caseStartDate:a.financialDate},d,'harm').date;
    const chronology=validDate(actionDate)&&(a.financialTiming!=='before'||a.financialDate<=actionDate);
    const extra=!!a.presumption&&!!a.presumptionFacts&&supported(w,'presumptionFacts')&&(a.presumption!=='interested'||a.interested==='yes'&&supported(w,'relationFacts'))&&(a.presumption!=='gratuitous'||d.valuation.gratuitous===true)&&(a.presumption!=='use'||a.continuedUse==='yes'&&supported(w,'useFacts'));
    const sufficientNumbers=!['insufficient','both'].includes(a.financial)||(num(a.assets)!=null&&num(a.liabilities)!=null&&num(a.assets)<num(a.liabilities)&&!!a.assetList);
    return financial&&chronology&&extra&&sufficientNumbers;
  }
  function issues(c,d){const w=ensure(d),a=w.answers,out=[]; const add=(text,step=3)=>out.push({text,step});
    if(!(d.grounds||[]).some(g=>grounds.includes(g)))add('Выберите правовое основание.',0);
    if(!c.number||!c.court||!S().partyName(S().debtorOf(c)))add('Заполните должника, суд и номер дела.',-1);
    if(!d.counterpartyId||!S().partyName(S().counterpartyOf(c,d)))add('Укажите контрагента.',1);
    if(!d.date||!S().objectDescription(d))add('Заполните дату сделки и описание объекта.',1);
    for(const g of (d.grounds||[]).filter(g=>grounds.includes(g))){const p=period(c,d,g);if(['outside','unknown','six','separate'].includes(p.status))add(p.text,1);}
    if(d.currency!=='RUB')add('Расчёты помощника выполняются в рублях. Проверьте валюту и рублёвый эквивалент в конструкторе.',1);
    if((d.grounds||[]).includes('unequal')){const v=S().valueGap(d);if(!v||v.price==null)add('Для сравнения нужны рыночная стоимость и известная цена.',2);else if(v.gap<=0)add('Цена не ниже рыночной стоимости: указанными цифрами неравноценность не подтверждается.',2);if(!supported(w,'valuation'))add('Укажите реквизиты решения об оценке или загрузите документ.',2);}
    if((d.grounds||[]).includes('harm')){
      if(!a.harm||!supported(w,'harm'))add('Опишите вред от сделки и подтвердите его доказательствами.');
      if(!a.purposeRoute)add('Выберите способ обоснования цели причинения вреда.');
      if(['direct','both'].includes(a.purposeRoute)&&(!a.purpose||!supported(w,'purpose')))add('Не подтверждены конкретные обстоятельства цели причинения вреда.');
      if(['presumption','both'].includes(a.purposeRoute)&&!presumption(d))add('Для выбранной презумпции цели не заполнена подтверждённая совокупность условий.');
      if(!a.awareness||!supported(w,'awareness'))add('Не подтверждено знание контрагента о цели причинения вреда.');
    }
    if((d.grounds||[]).some(g=>['harm','preference'].includes(g))&&['insufficient','both'].includes(a.financial)&&(num(a.assets)==null||num(a.liabilities)==null||num(a.assets)>=num(a.liabilities)))add('Недостаточность имущества: проверьте стоимость активов и обязательств на одну дату.');
    if((d.grounds||[]).some(g=>['harm','preference'].includes(g))&&a.awarenessRoute==='interested'&&(a.interested!=='yes'||!supported(w,'relationFacts')))add('Для презумпции осведомлённости подтвердите заинтересованность по статье 19.');
    if((d.grounds||[]).includes('preference')){if(!a.obligation||!a.preference||!supported(w,'preference'))add('Опишите обязательство, предпочтение и подтверждающие документы.'); if(period(c,d,'preference').status==='six'&&!['security','order'].includes(a.preferenceKind)&&!supported(w,'awareness'))add('Для периода от одного до шести месяцев нужны сведения об осведомлённости или иные условия пункта 3 статьи 61.3.');}
    if((d.grounds||[]).includes('sham')&&(a.intent!=='no'||!a.sham||!supported(w,'sham')))add('Мнимость: опишите и подтвердите отсутствие намерения сторон создать правовые последствия.');
    for(const q of visible(d)){if(a[q.id]&&a[q.id]!=='unknown'&&a[q.id]!=='none'&&!['date','money','select'].includes(q.type)&&!supported(w,q.id))add(`Не подтверждено: ${q.label}`);}
    if(!w.creditorIds.length&&(d.grounds||[]).some(g=>['harm','preference'].includes(g)))add('Выберите обязательства кредиторов для заявления.',4);
    for(const r of ((d.grounds||[]).some(g=>['harm','preference'].includes(g))?creditRows(c,d):[])){if(r.source==='manual'&&(!r.asOf||num(r.amount)==null))add('У выбранного обязательства не указаны сумма или дата сведений.',4);if(r.source==='okb'&&!r.snapshot)add('По выбранному обязательству ОКБ нет снимка на дату действия.',4); if(r.source==='okb'&&r.snapshot&&r.snapshot!==period(c,d,'harm').date)add('ОКБ содержит сведения на другую дату: проверьте актуальность выбранных сумм.',4);if(r.rtk==='yes'&&(!r.rtkDate||!r.rtkAct))add('Для отметки РТК укажите дату и реквизиты судебного акта.',4);}
    const knownIds=new Set(creditPool(c,d).map(r=>r.id));
    if((d.grounds||[]).some(g=>['harm','preference'].includes(g))&&w.creditorIds.some(id=>!knownIds.has(id)))add('Часть выбранных обязательств отсутствует в текущем отчёте. Проверьте выбор после повторного импорта.',4);
    return [...new Map(out.map(x=>[x.text,x])).values()];
  }
  function creditPool(c,d){const w=ensure(d),date=period(c,d,'harm').date||d.date;
    const report=(c.okb&&c.okb.contracts||[]).map((x,i)=>{const snaps=(x.snapshots||[]).filter(s=>validDate(s.date)&&s.date<=date).sort((a,b)=>a.date.localeCompare(b.date));const s=snaps.at(-1);return {id:'okb:'+JSON.stringify([x.creditor,x.number,x.date,i]),name:x.creditor,number:x.number,date:x.date||'',amount:s?(s.total??s.principal):null,overdue:s?s.overdue:null,since:s?s.since:null,snapshot:s?s.date:'',source:'okb',page:x.page,rtk:'unknown',sourceText:'ОКБ'+(x.page?', стр. '+x.page:'')};});
    return report.concat(c.creditors||[]);
  }
  function creditRows(c,d){return creditPool(c,d).filter(r=>ensure(d).creditorIds.includes(r.id));}
  function creditOutput(c,d){if(!(d.grounds||[]).some(g=>['harm','preference'].includes(g)))return [];const w=ensure(d);let rows=creditRows(c,d);if(w.creditorFormat==='overdue')rows=rows.filter(r=>num(r.overdue)>0);if(w.creditorFormat==='unpaid')rows=rows.filter(r=>r.source==='manual'?r.unpaid==='yes':num(r.amount)>0);
    const money=v=>num(v)==null?'не установлено':D().money(v)+' ₽';
    const cells=rows.map(r=>[r.name||'Кредитор не указан',[r.number||'—',r.date?'возникло '+D().dateShort(r.date):'',r.due?'срок '+D().dateShort(r.due):''].filter(Boolean).join('; '),money(r.amount),r.since?D().dateShort(r.since):'не установлена',money(r.overdue),r.snapshot||r.asOf||'не указана',r.rtk==='yes'?`Включён: ${r.rtkDate||'дата не указана'}, ${r.rtkAct||'акт не указан'}`:r.rtk==='no'?'Не включён':'Статус РТК не установлен',r.sourceText||'Источник не указан']);
    if(!cells.length)return [];
    if(w.creditorFormat==='table')return [{kind:'table',id:'guide_creditors',head:['Кредитор','Обязательство','Сумма','Просрочка с','Просрочено','Дата сведений','РТК','Источник'],align:['left','left','right','left','right','left','left','left'],rows:cells}];
    return cells.map(row=>({kind:'p',text:row.join('; ')+'.',align:'justify',blockId:'guide_creditors'}));
  }
  function candidate(c,d){const w=ensure(d),a=w.answers; const patches={}; const add=(id,text)=>{patches[id]=text;};
    add('title','ЗАЯВЛЕНИЕ\nо признании сделки недействительной и применении последствий её недействительности');
    add('debtor_info','Должник: {{DEBTOR_NAME}}. {{DEBTOR_REQUISITES}}. Адрес: {{DEBTOR_ADDRESS}}.');
    const chosen=(d.grounds||[]).filter(g=>grounds.includes(g));
    add('deal_circumstances',chosen.map(g=>`${D().GROUNDS.find(x=>x.id===g).law}: ${period(c,d,g).text}`).join('\n')+(d.circumstances?'\n'+d.circumstances:''));
    const names={unequal:'Неравноценное встречное исполнение (п. 1 ст. 61.2)',harm:'Причинение вреда кредиторам (п. 2 ст. 61.2)',preference:'Предпочтение кредитору (ст. 61.3)',sham:'Мнимость (п. 1 ст. 170 ГК РФ)'};
    const legal={unequal:'Пункт 1 статьи 61.2 предусматривает оспаривание при существенном ухудшении цены или иных условий для должника по сравнению с аналогичными сделками в сопоставимых обстоятельствах.',harm:'Для применения пункта 2 статьи 61.2 подлежат установлению цель причинения вреда, вред имущественным правам кредиторов от сделки и знание другой стороны об этой цели. Обстоятельства и доказательства, на которые ссылается заявитель, приведены ниже.',preference:'Статья 61.3 предусматривает оспаривание сделок, предоставляющих или способных предоставить кредитору предпочтение. Для периода от одного до шести месяцев дополнительно проверяются условия пункта 3 этой статьи.',sham:'По пункту 1 статьи 170 ГК РФ сделка, совершённая лишь для вида без намерения создать соответствующие ей правовые последствия, ничтожна. Формальное исполнение не исключает мнимости (п. 86 постановления Пленума ВС РФ от 23.06.2015 № 25).'};
    for(const g of grounds)add(g,chosen.includes(g)?`Заявленное основание: ${names[g]}. ${legal[g]}`:'');
    for(const id of ['affiliation','awareness','okb_insolvency','okb_overdue'])add(id,'');
    if(chosen.includes('unequal')&&supported(w,'valuation')){const v=S().valueGap(d);add('unequal',patches.unequal+(v?`\nРыночная стоимость: ${D().money(v.market)} руб.; цена договора: ${v.price==null?'не установлена':D().money(v.price)+' руб.'}.`+(v.ratio!=null?` Отношение рыночной стоимости к цене: ${S().ratioText(v.ratio)}.`:''):'')+`\nИсточник оценки: ${proofText(w,'valuation')}.`);}
    const labels={payment:'Фактически получено, руб.',financial:'Финансовое состояние должника',financialDate:'Дата установления признаков',financialTiming:'Возникновение признаков относительно сделки',assets:'Стоимость имущества, руб.',liabilities:'Размер обязательств, руб.',assetList:'Имущество и обязательства',purposeRoute:'Способ обоснования цели',purpose:'Обстоятельства, подтверждающие цель причинения вреда',presumption:'Дополнительное условие презумпции',presumptionFacts:'Факты, обосновывающие применение презумпции',relation:'Связь сторон',relationFacts:'Обстоятельства связи сторон',interested:'Соответствие критериям статьи 19 проверено',continuedUse:'Продолжение пользования имуществом',useFacts:'Обстоятельства пользования',pledge:'Наличие залога',pledgeFacts:'Сведения о залоге',awarenessRoute:'Способ обоснования осведомлённости',awareness:'Сведения об осведомлённости контрагента',harmKind:'Характер вреда',harm:'Вред и его связь со сделкой',obligation:'Исполненное или обеспеченное обязательство',preferenceKind:'Характер предпочтения',preference:'Обстоятельства предпочтения',intent:'Намерение создать правовые последствия',transfer:'Фактическая передача',settlement:'Фактические расчёты',sham:'Обстоятельства мнимости'};
    const lines=[];
    if(chosen.includes('unequal')&&num(a.payment)!=null)lines.push('По сведениям заявителя, фактически получено по сделке '+D().money(a.payment)+' руб.');
    for(const q of visible(d)){const val=a[q.id];if(!val||['unknown','none'].includes(val)||!supported(w,q.id))continue;const value=q.options?(q.options.find(o=>o.id===val)||{}).name:val;lines.push(`${labels[q.id]||q.label}: ${value}. Подтверждение: ${proofText(w,q.id)}.`);}
    if(chosen.includes('harm')&&['presumption','both'].includes(a.purposeRoute)&&presumption(d))lines.push('Заявитель ссылается на презумпцию цели причинения вреда по пункту 2 статьи 61.2: подтверждены указанные выше признаки финансового состояния и дополнительное условие. Презумпция является опровержимой.');
    for(const e of w.evidence.filter(e=>e.confirmed&&e.include&&!Object.values(w.proofs).some(p=>String(p).includes(e.name))&&(e.type!=='nsis'||canNsis(d))&&(e.type!=='valuation'||chosen.includes('unequal'))))lines.push(`Доказательство: ${e.name}. ${e.summary||''}${e.page?' Страница '+e.page+'.':''}`);
    add('guide_facts',lines.join('\n'));
    add('performance', 'Сведения об исполнении сделки: {{PERFORMANCE_METHOD}}. Дата исполнения: {{PERFORMANCE_DATE}}.');
    const laws=chosen.map(g=>D().GROUNDS.find(x=>x.id===g).law).join('; ');
    const claims=D().BLOCKS.find(b=>b.id==='claims').template;
    add('claims',claims.replace(/^На основании изложенного[\s\S]*?ПРОШУ:/,`На основании изложенного, ${laws||'указанных оснований'}, статей 166, 167 ГК РФ, статей 61.6, 61.8, 61.9 Закона о банкротстве и статей 125, 126, 223 АПК РФ,\n\nПРОШУ:`));
    return patches;
  }
  function changes(st,patches){return Object.entries(patches).map(([id,text])=>{const b=st.blocks.find(b=>b.id===id);const previous=st.guide&&st.guide.baseline&&st.guide.baseline[id];const disabledManually=previous!==undefined&&b&&b.enabled!==!!previous;return {id,text,old:b?b.text:null,conflict:disabledManually||!!b&&((previous===undefined&&b.text!=null)||(previous!==undefined&&b.text!==previous))};});}
  function apply(st,patches,ids,c,d){if(S().isFree(st))throw Error('Свободный документ не обновляется из анкеты. Создайте новый.');st.guide=st.guide||{baseline:{},creditItems:[]};st.guide.baseline=st.guide.baseline||{};
    for(const id of ids){if(!Object.hasOwn(patches,id))continue;let b=st.blocks.find(b=>b.id===id);if(!b){b={id,order:st.blocks.length,text:null,enabled:true};st.blocks.push(b);}b.text=patches[id];b.enabled=!!patches[id];st.guide.baseline[id]=patches[id];}
    st.guide.creditItems=creditOutput(c,d);st.guide.updatedAt=new Date().toISOString();st.guide.warnings=issues(c,d).map(x=>x.text);st.status='draft';ensure(d).statementId=st.id;
  }
  const fields={valuation:opts([['object','Объект оценки'],['marketValue','Рыночная стоимость, ₽'],['valuationDate','Дата оценки'],['decision','Реквизиты решения']]),nsis:opts([['vin','VIN'],['plate','Госномер'],['policy','Номер полиса'],['start','Начало страхования'],['end','Окончание страхования'],['owner','Собственник по документу'],['insured','Страхователь'],['drivers','Допущенные водители']])};
  function parseEvidence(pages,type){const candidates=[]; const add=(key,value,page,excerpt)=>{if(value&&!candidates.some(c=>c.key===key&&c.value===value))candidates.push({key,value,page,excerpt:excerpt.slice(0,350)});};
    for(const p of pages){const text=String(p.text||'').replace(/\u00a0/g,' ');const lines=text.split(/\n/).map(x=>x.trim()).filter(Boolean);
      for(let i=0;i<lines.length;i++){const line=lines[i],ctx=line+' '+(lines[i+1]||'');
        if(type==='valuation'){
          if(/рыночн\S*\s+стоимост/i.test(line)){for(const m of (/руб|₽/i.test(line)?line:ctx).matchAll(/(\d[\d ]*(?:[,.]\d{1,2})?)\s*(?:руб|₽)/gi))add('marketValue',m[1].replace(/ /g,'').replace(',','.'),p.num,ctx);}
          if(/(?:объект оценки|оценке подлежит)\s*[:—-]/i.test(line))add('object',line.replace(/^.*?(?:объект оценки|оценке подлежит)\s*[:—-]\s*/i,''),p.num,line);
          const date=/(?:дата оценки|по состоянию на)\s*[:—-]?\s*(\d{2}\.\d{2}\.\d{4})/i.exec(ctx);if(date)add('valuationDate',date[1],p.num,ctx);
          if(/решение.*(?:об оценке|№)/i.test(line))add('decision',line,p.num,line);
        }else{
          const vin=/(?:\bVIN|идентификационный номер(?:\s*\(VIN\))?)\s*[:—-]?\s*([A-HJ-NPR-Z0-9]{17})\b/i.exec(ctx);if(vin)add('vin',vin[1].toUpperCase(),p.num,ctx);
          for(const [key,re] of [['plate',/(?:гос(?:ударственный)?\.?\s*(?:регистрационный\s*)?(?:номер|знак))\s*[:—-]\s*(.+)/i],['policy',/(?:номер полиса|полис(?: ОСАГО)?)\s*[:№—-]\s*(.+)/i],['owner',/^собственник(?:\s*\(ФИО\))?\s*[:—-]?\s+(.+)/i],['insured',/^страхователь(?:\s*\(ФИО\))?\s*[:—-]?\s+(.+)/i],['drivers',/^(?:водители|лица, допущенные к управлению)\s*[:—-]\s*(.+)/i]]){const m=re.exec(line)||(/^\s*(?:собственник|страхователь|водители)(?:\s*\(ФИО\))?\s*[:—-]?\s*$/i.test(line)?re.exec(ctx):null);if(m&&!/^(?:VIN|полис|страхователь|собственник|срок)\b/i.test(m[1]))add(key,m[1],p.num,ctx);}
          const interval=/(?:срок|период).*?(\d{2}\.\d{2}\.\d{4}).*?(\d{2}\.\d{2}\.\d{4})/i.exec(ctx);if(interval){add('start',interval[1],p.num,ctx);add('end',interval[2],p.num,ctx);}
        }
      }
    }
    return {type,candidates,hasText:pages.some(p=>String(p.text||'').trim().length>40)};
  }
  globalThis.ZGuide={routeSteps,optionalGroup,extraEnabled,canNsis,fresh,ensure,questions,visible,grounds,yes,fields,num,period,minusMonths,validDate,presumption,issues,creditPool,creditRows,creditOutput,candidate,changes,apply,parseEvidence,clone};
})();
