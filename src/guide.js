/* Local, deterministic interview. Facts are supplied and confirmed by the user. */
(function () {
  'use strict';
  const S=()=>globalThis.ZStore, D=()=>globalThis.ZData;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const opts=xs=>xs.map(([id,name])=>({id,name}));
  const yes=opts([['','Не отвечено'],['yes','Да'],['no','Нет'],['unknown','Неизвестно']]);
  const grounds=['unequal','harm','preference','sham'];
  // Exact choice catalog from docs/user-prompt.md. Legacy answers remain in storage.
  const specOptions={
    financial:opts([['','Выберите вариант'],['insolvent','Неплатёжеспособность'],['insufficient','Недостаточность имущества'],['both','Неплатёжеспособность + недостаточность имущества'],['none','Неплатёжеспособности не было']]),
    purposeBasis:opts([['','Выберите вариант'],['financial','Неплатёжеспособность или её возникновение в результате сделки'],['affiliation','Аффилированность сторон']]),
    relation:opts([['','Выберите вариант'],['address','Одинаковый адрес регистрации'],['insurance','Оформление страховки после ДКП'],['family','Родственные отношения'],['spouse','Супруги'],['other','Свой вариант']]),
    creditorFormat:opts([['table','Таблица: кредиторы, обязательства и даты просрочек'],['unpaid','Список неисполненных обязательств'],['overdue','Список кредиторов с просроченной задолженностью']])
  };
  const questions=[
    {id:'payment',label:'Сколько фактически получено за имущество?',type:'money',grounds:['harm']},
    {id:'financial',label:'Какие признаки финансового состояния установлены?',type:'select',options:opts([['','Не отвечено'],['insolvent','Неплатёжеспособность'],['insufficient','Недостаточность имущества'],['both','Оба признака'],['none','Признаки не установлены'],['unknown','Неизвестно']]),grounds:['harm','preference']},
    {id:'financialDate',label:'На какую дату установлены признаки?',type:'date',grounds:['harm','preference'],when:a=>['insolvent','insufficient','both'].includes(a.financial)},
    {id:'financialTiming',label:'Когда возникли признаки относительно сделки?',type:'select',options:opts([['','Не отвечено'],['before','Имелись на дату сделки'],['result','Возникли в результате сделки'],['unknown','Неизвестно']]),grounds:['harm','preference']},
    {id:'assets',label:'Стоимость имущества на указанную дату, ₽',type:'money',grounds:['harm','preference'],when:a=>['insufficient','both'].includes(a.financial)},
    {id:'liabilities',label:'Размер обязательств на ту же дату, ₽',type:'money',grounds:['harm','preference'],when:a=>['insufficient','both'].includes(a.financial)},
    {id:'assetList',label:'Какое имущество и какие обязательства учтены?',grounds:['harm','preference'],when:a=>['insufficient','both'].includes(a.financial)},
    {id:'purposeBasis',label:'Через что подтверждаем цель причинить вред?',type:'select',options:specOptions.purposeBasis,grounds:['harm']},
    {id:'purposeRoute',label:'Как обосновываем цель причинить вред?',type:'select',options:opts([['','Не отвечено'],['direct','Конкретные обстоятельства и прямые доказательства'],['presumption','Совокупность условий законной презумпции'],['both','Презумпция и дополнительные обстоятельства']]),grounds:['harm']},
    {id:'purpose',label:'Какие действия и обстоятельства указывают на цель причинить вред?',grounds:['harm'],when:a=>a.purposeBasis==='financial'||['direct','both'].includes(a.purposeRoute)},
    {id:'presumption',label:'Какое дополнительное условие презумпции установлено?',type:'select',options:opts([['','Не выбрано'],['gratuitous','Безвозмездность'],['interested','Заинтересованное лицо по статье 19'],['use','Продолжение владения, пользования или распоряжения'],['concealment','Сокрытие имущества / документов или смена адреса без уведомления кредиторов'],['other','Иное условие — требуется отдельное обоснование']]),grounds:['harm'],when:a=>['presumption','both'].includes(a.purposeRoute)},
    {id:'presumptionFacts',label:'Опишите факты и выполнение условий выбранной презумпции',grounds:['harm'],when:a=>['presumption','both'].includes(a.purposeRoute)},
    {id:'relation',label:'Чем подтверждается заинтересованность?',type:'select',options:specOptions.relation},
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
  const specFlow=d=>ensure(d).specFlow===true;
  function beginSpec(d){ensure(d).specFlow=true;}
  function optionalGroup(id) {
    if (['relation','relationFacts','interested'].includes(id)) return 'relation';
    if (['continuedUse','useFacts'].includes(id)) return 'use';
    if (['pledge','pledgeFacts'].includes(id)) return 'pledge';
    return '';
  }
  function extraEnabled(d, group) {
    const w=ensure(d),a=w.answers;
    if (w.extras[group]) return true;
    if (w.specFlow&&(d.grounds||[]).includes('harm')) return group==='relation'&&(a.purposeBasis==='affiliation'||(d.grounds||[]).includes('preference')&&a.awarenessRoute==='interested');
    const harm=(d.grounds||[]).includes('harm');
    const awareness=(d.grounds||[]).some(g=>['harm','preference'].includes(g));
    return group==='relation' && ((harm&&['presumption','both'].includes(a.purposeRoute)&&a.presumption==='interested')||(awareness&&a.awarenessRoute==='interested')) || group==='use'&&harm&&['presumption','both'].includes(a.purposeRoute)&&a.presumption==='use';
  }
  const financialIds=['financial','financialDate','financialTiming','assets','liabilities','assetList'];
  const purposeUsesPresumption=d=>['presumption','both'].includes(ensure(d).answers.purposeRoute);
  const financialNeeded=d=>(d.grounds||[]).includes('preference') || (d.grounds||[]).includes('harm')&&(specFlow(d)||purposeUsesPresumption(d));
  function actionDate(d){const w=ensure(d);return w.dateBasis==='performance'?d.performance.date:w.dateBasis==='contract'?d.contractDate:d.date;}
  function answers(d){const a={...ensure(d).answers};if(financialNeeded(d)&&['insolvent','insufficient','both'].includes(a.financial)&&!a.financialDate)a.financialDate=actionDate(d);return a;}
  function visible(d) {
    const w=ensure(d),a=answers(d),gs=d.grounds||[],spec=w.specFlow&&gs.includes('harm');
    return questions.filter(q=>(q.id!=='purposeBasis'||spec)
      &&(!spec||!['purposeRoute','presumption','presumptionFacts','harmKind'].includes(q.id))
      &&(!spec||gs.includes('preference')||!['awarenessRoute','awareness'].includes(q.id))
      &&(!spec||q.id!=='purpose'||a.purposeBasis==='financial')
      &&(!spec||q.id!=='financialTiming'||a.purposeBasis==='financial'||gs.includes('preference'))
      &&(!q.grounds||q.grounds.some(g=>gs.includes(g)))
      &&(!financialIds.includes(q.id)||financialNeeded(d))
      &&(q.id!=='financialTiming'||['insolvent','insufficient','both'].includes(a.financial))
      &&(q.id!=='presumptionFacts'||!!a.presumption&&!['interested','use'].includes(a.presumption))
      &&(q.id!=='awareness'||gs.includes('preference')||['direct','circumstances'].includes(a.awarenessRoute))
      &&(q.id!=='payment'||!gs.includes('unequal')&&(spec?a.financial==='none':a.harmKind==='outflow'))
      &&(!optionalGroup(q.id)||extraEnabled(d,optionalGroup(q.id)))&&(!q.when||q.when(a)));
  }
  function routeSteps(d) {
    const gs=d.grounds||[];
    return [0,1,...(gs.includes('unequal')?[2]:[]),...(gs.some(g=>['harm','preference','sham'].includes(g))?[3]:[]),...((gs.includes('preference')||gs.includes('harm')&&!specFlow(d))?[4]:[]),5];
  }
  const nsisTarget=d=>extraEnabled(d,'relation')&&ensure(d).answers.relation==='insurance'?'relationFacts':'useFacts';
  const canNsis=d=>d.object.kind==='vehicle'&&(nsisTarget(d)==='relationFacts'||extraEnabled(d,'use')&&ensure(d).answers.continuedUse==='yes');
  function nsisAfterSale(d){const date=d.contractDate||d.date;if(!validDate(date))return false;return ensure(d).evidence.some(e=>{const start=e.values?.start||'',parts=start.split('.'),iso=parts.length===3?parts.reverse().join('-'):start;return e.type==='nsis'&&e.factKey==='relationFacts'&&e.confirmed&&e.include&&validDate(iso)&&iso>date;});}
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
  function interestedSupported(d){const w=ensure(d),a=w.answers;return !!(a.relation&&!['none','unknown'].includes(a.relation)&&a.relationFacts?.trim()&&a.interested==='yes'&&supported(w,'relationFacts')&&!!selectedFact(d,'relationFacts').value);}
  function awarenessSupported(d){const w=ensure(d),a=w.answers;if(w.specFlow&&(d.grounds||[]).includes('harm')&&(a.purposeBasis==='affiliation'&&interestedSupported(d)||!(d.grounds||[]).includes('preference')))return a.purposeBasis==='affiliation'&&interestedSupported(d);return a.awarenessRoute==='interested'?interestedSupported(d):['direct','circumstances'].includes(a.awarenessRoute)&&!!a.awareness?.trim()&&supported(w,'awareness');}
  function presumption(d){const w=ensure(d),a=answers(d),date=actionDate(d);
    const financial=['insolvent','insufficient','both'].includes(a.financial)&&validDate(a.financialDate)&&['before','result'].includes(a.financialTiming)&&supported(w,'financial');
    const chronology=validDate(date)&&(a.financialTiming==='before'?a.financialDate<=date:a.financialDate>=date);
    let extra=false;
    if(a.presumption==='interested')extra=interestedSupported(d);
    if(a.presumption==='use')extra=a.continuedUse==='yes'&&!!a.useFacts?.trim()&&supported(w,'useFacts');
    if(['gratuitous','concealment'].includes(a.presumption))extra=!!a.presumptionFacts?.trim()&&supported(w,'presumptionFacts')&&(a.presumption!=='gratuitous'||d.valuation.gratuitous===true||d.type==='donation');
    // Free-form "other" is never treated as an automatically verified statutory condition.
    const numbers=!['insufficient','both'].includes(a.financial)||(num(a.assets)!=null&&num(a.liabilities)!=null&&num(a.assets)>=0&&num(a.assets)<num(a.liabilities)&&!!a.assetList?.trim()&&supported(w,'assetList'));
    return !!(financial&&chronology&&extra&&numbers);
  }
  function issues(c,d){const w=ensure(d),a=answers(d),out=[]; const add=(text,step=3,target='')=>{if(w.specFlow&&(d.grounds||[]).includes('harm')&&step===4&&!(d.grounds||[]).includes('preference'))step=3;target=target||(step===3&&(d.grounds||[]).includes('harm')?(/Осведомлённость|осведомлённости/.test(text)?'harm-awareness':/Опишите вред/.test(text)?'harm-result':/цел[ьи]|презумпц|Недостаточность имущества/.test(text)?'harm-purpose':''):'');out.push({text,step,target});};
    if(!(d.grounds||[]).some(g=>grounds.includes(g)))add('Выберите правовое основание.',0);
    if(!c.number||!c.court||!S().partyName(S().debtorOf(c)))add('Заполните должника, суд и номер дела.',-1);
    if(!d.counterpartyId||!S().partyName(S().counterpartyOf(c,d)))add('Укажите контрагента.',1);
    if(!d.date||!S().objectDescription(d))add('Заполните дату сделки и описание объекта.',1);
    for(const g of (d.grounds||[]).filter(g=>grounds.includes(g))){const p=period(c,d,g);if(['outside','unknown','six','separate'].includes(p.status))add(p.text,1);}
    if(d.currency!=='RUB')add('Расчёты помощника выполняются в рублях. Проверьте валюту и рублёвый эквивалент в конструкторе.',1);
    if((d.grounds||[]).includes('unequal')){
      const v=S().valueGap(d);
      if(d.valuation.gratuitous||d.type==='donation')add('Безвозмездная сделка: п. 1 ст. 61.2 не применяется к дарению и сделкам, не предусматривающим встречного исполнения. Проверьте основание; п. 2 требует отдельного обоснования.',0);
      else if(!v||v.price==null)add('Для сравнения нужны рыночная стоимость и известная цена.',2);
      else if(v.price<0||v.market<=0)add('Проверьте суммы: цена не может быть отрицательной, рыночная стоимость должна быть положительной.',2);
      else if(v.gap<=0)add('Цена не ниже рыночной стоимости. Эти цифры сами по себе не подтверждают неравноценность; иные условия нужно обосновать отдельно.',2);
      if(!supported(w,'valuation'))add('Укажите источник рыночной стоимости или загрузите оценку.',2);
      if(!validDate(d.valuation.date))add('Укажите, на какую дату определена рыночная стоимость.',2);
      else if(validDate(d.date)&&d.valuation.date!==d.date&&!d.valuation.note?.trim())add('Дата оценки отличается от даты сделки. Поясните, почему оценка применима к условиям на дату сделки.',2);
      if(!a.unequalFacts?.trim())add('Поясните сопоставимость имущества и условий и существенность разницы.',2);
    }
    if((d.grounds||[]).some(g=>['unequal','harm'].includes(g))&&((d.grounds||[]).includes('unequal')||(w.specFlow?a.financial==='none':a.harmKind==='outflow'))&&num(a.payment)!=null){
      if(num(a.payment)<0)add('Фактически полученная сумма не может быть отрицательной.',(d.grounds||[]).includes('unequal')?2:3);
      if(!supported(w,'payment'))add('Укажите источник сведений о фактической оплате. Без источника сумма не включается в заявление.',(d.grounds||[]).includes('unequal')?2:3);
    }
    if((d.grounds||[]).includes('harm')&&w.specFlow){
      if(!['insolvent','insufficient','both','none'].includes(a.financial))add('Выберите, чем подтверждается вред кредиторам.',3);
      if(['insolvent','insufficient','both'].includes(a.financial)&&!supported(w,'financial')&&!(c.okb&&['insolvent','both'].includes(a.financial)))add('Укажите источник сведений о финансовом состоянии.',3);
      if(!a.purposeBasis)add('Выберите способ подтверждения цели из ТЗ.',3);
      if(a.purposeBasis==='financial'&&!['before','result'].includes(a.financialTiming))add('Укажите, была ли неплатёжеспособность на дату сделки или возникла в результате сделки.',3);
      if(a.purposeBasis==='financial'&&(!a.purpose?.trim()||!supported(w,'purpose')))add('Свяжите финансовое состояние с целью сделки и укажите источник. Сам финансовый признак цель не доказывает.',3);
      if(a.purposeBasis==='affiliation'&&(!a.relation||!a.relationFacts?.trim()||!supported(w,'relationFacts')))add('Укажите вариант аффилированности, факты и источник.',3);
      if(a.relation==='insurance'&&a.purposeBasis==='affiliation'&&d.object.kind!=='vehicle')add('Ветка НСИС относится к транспортному средству: проверьте объект сделки.',1);
      if(!a.harm?.trim()||!supported(w,'harm'))add('Опишите вред: какое имущество выбыло и как сделка повлияла на расчёты с кредиторами.',3);
      if(!awarenessSupported(d))add('Для п. 2 ст. 61.2 также нужно обосновать осведомлённость контрагента. Дополните соответствующий текст в конструкторе; одного выбранного признака недостаточно.',-2);
    }
    if((d.grounds||[]).includes('harm')&&!w.specFlow){
      if(!a.harm||!supported(w,'harm'))add('Опишите вред от сделки и подтвердите его доказательствами.');
      if(!a.purposeRoute)add('Выберите способ обоснования цели причинения вреда.');
      if(['direct','both'].includes(a.purposeRoute)&&(!a.purpose||!supported(w,'purpose')))add('Не подтверждены конкретные обстоятельства цели причинения вреда.');
      if(['presumption','both'].includes(a.purposeRoute)&&!presumption(d))add('Для выбранной презумпции цели не заполнена подтверждённая совокупность условий.');
      if(!awarenessSupported(d))add(a.awarenessRoute==='interested'?'Осведомлённость: укажите связь сторон, её источник и соответствие статье 19. Повторно описывать знание не нужно.':'Осведомлённость: выберите путь и укажите, что контрагент знал или должен был знать на дату сделки, и источник.');
    }
    if(financialNeeded(d)&&['insufficient','both'].includes(a.financial)&&(num(a.assets)==null||num(a.liabilities)==null||num(a.assets)>=num(a.liabilities)))add('Недостаточность имущества: проверьте стоимость активов и обязательств на одну дату.');
    if((d.grounds||[]).includes('preference')&&!(d.grounds||[]).includes('harm')&&a.awarenessRoute==='interested'&&!interestedSupported(d))add('Для презумпции осведомлённости подтвердите заинтересованность по статье 19.');
    if((d.grounds||[]).includes('preference')){if(!a.obligation||!a.preference||!supported(w,'preference'))add('Опишите обязательство, предпочтение и подтверждающие документы.'); if(period(c,d,'preference').status==='six'&&!['security','order'].includes(a.preferenceKind)&&!awarenessSupported(d))add('Для периода от одного до шести месяцев нужны сведения об осведомлённости или иные условия пункта 3 статьи 61.3.');}
    if((d.grounds||[]).includes('sham')&&(a.intent!=='no'||!a.sham||!supported(w,'sham')))add('Мнимость: опишите и подтвердите отсутствие намерения сторон создать правовые последствия.');
    for(const q of visible(d)){if(!['harm','purpose','awareness','presumptionFacts'].includes(q.id)&&a[q.id]&&a[q.id]!=='unknown'&&a[q.id]!=='none'&&!['date','money','select'].includes(q.type)&&!supported(w,q.id))add(`Не подтверждено: ${q.label}`);}
    if(!w.creditorIds.length&&(d.grounds||[]).some(g=>['harm','preference'].includes(g)))add('Выберите обязательства кредиторов для заявления.',4);
    for(const r of ((d.grounds||[]).some(g=>['harm','preference'].includes(g))?creditRows(c,d):[])){if(r.source==='manual'&&(!r.asOf||num(r.amount)==null))add('У выбранного обязательства не указаны сумма или дата сведений.',4);if(r.source==='okb'&&!r.snapshot)add('По выбранному обязательству ОКБ нет снимка на дату действия.',4); if(r.source==='okb'&&r.snapshot&&r.snapshot!==period(c,d,'harm').date)add('ОКБ содержит сведения на другую дату: проверьте актуальность выбранных сумм.',4);if(r.rtk==='yes'&&(!r.rtkDate||!r.rtkAct))add('Для отметки РТК укажите дату и реквизиты судебного акта.',4);}
    if(extraEnabled(d,'relation')&&a.relation==='insurance'&&!nsisAfterSale(d))add('Сверьте дату страховки с датой ДКП: оформление после продажи пока не подтверждено распознанными датами.',(d.grounds||[]).includes('harm')?3:2);
    for(const item of attachmentPlan(c,d).filter(x=>x.missing))add('Добавьте приложение: '+item.label+'.',item.id==='need-valuation'?2:3,item.id==='need-valuation'?'valuation-evidence':'');
    const knownIds=new Set(creditPool(c,d).map(r=>r.id));
    if((d.grounds||[]).some(g=>['harm','preference'].includes(g))&&w.creditorIds.some(id=>!knownIds.has(id)))add('Часть выбранных обязательств отсутствует в текущем отчёте. Проверьте выбор после повторного импорта.',4);
    return [...new Map(out.map(x=>[x.text,x])).values()];
  }
  function creditPool(c,d){const w=ensure(d),date=period(c,d,'harm').date||d.date;
    const report=(c.okb&&c.okb.contracts||[]).map((x,i)=>{const snaps=(x.snapshots||[]).filter(s=>validDate(s.date)&&s.date<=date).sort((a,b)=>a.date.localeCompare(b.date));const s=snaps.at(-1);return {id:'okb:'+JSON.stringify([x.creditor,x.number,x.date,i]),name:x.creditor,number:x.number,date:x.date||'',amount:s?(s.total??s.principal):null,overdue:s?s.overdue:null,since:s?s.since:null,snapshot:s?s.date:'',source:'okb',page:x.page,rtk:'unknown',sourceText:'ОКБ'+(x.page?', стр. '+x.page:'')};});
    return report.concat(c.creditors||[]);
  }
  function creditRows(c,d){return creditPool(c,d).filter(r=>ensure(d).creditorIds.includes(r.id));}
  function creditOutput(c,d){if(!(d.grounds||[]).some(g=>['harm','preference'].includes(g)))return [];const w=ensure(d),format=w.specFlow&&(d.grounds||[]).includes('harm')&&w.answers.financial==='none'?'list':w.creditorFormat;let rows=creditRows(c,d);if(format==='overdue')rows=rows.filter(r=>num(r.overdue)>0);if(format==='unpaid')rows=rows.filter(r=>r.source==='manual'?r.unpaid==='yes':num(r.amount)>0);
    const money=v=>num(v)==null?'не установлено':D().money(v)+' ₽';
    const cells=rows.map(r=>[r.name||'Кредитор не указан',[r.number||'—',r.date?'возникло '+D().dateShort(r.date):'',r.due?'срок '+D().dateShort(r.due):''].filter(Boolean).join('; '),money(r.amount),r.since?D().dateShort(r.since):'не установлена',money(r.overdue),r.snapshot||r.asOf||'не указана',r.rtk==='yes'?`Включён: ${r.rtkDate||'дата не указана'}, ${r.rtkAct||'акт не указан'}`:r.rtk==='no'?'Не включён':'Статус РТК не установлен',r.sourceText||'Источник не указан']);
    if(!cells.length)return [];
    if(format==='table')return [{kind:'table',id:'guide_creditors',widths:[14,18,12,12,12,12,10,10],head:['Кредитор','Обязательство','Сумма','Просрочка с','Просрочено','Дата сведений','РТК','Источник'],align:['left','left','right','left','right','left','left','left'],rows:cells}];
    return cells.map(row=>({kind:'p',text:row.join('; ')+'.',align:'justify',blockId:'guide_creditors'}));
  }
  function reportLabel(c){return 'Кредитный отчёт ОКБ'+(c.okb?.reportDate?' от '+D().dateShort(c.okb.reportDate):'')+(c.okb?.fileName?' («'+c.okb.fileName+'»)':'');}
  function evidenceActive(d,e){
    if(!e.confirmed||!e.include)return false;
    if(e.type==='valuation')return (d.grounds||[]).includes('unequal');
    if(e.type==='nsis'){const a=answers(d);return d.object.kind==='vehicle'&&((e.factKey||'useFacts')==='relationFacts'?extraEnabled(d,'relation')&&a.relation==='insurance':extraEnabled(d,'use')&&a.continuedUse==='yes');}
    return true;
  }
  function usesOkb(c,d){const a=answers(d);return (d.grounds||[]).some(g=>['harm','preference'].includes(g))&&(financialNeeded(d)&&['insolvent','both'].includes(a.financial)||creditRows(c,d).some(r=>r.source==='okb'||r.origin==='okb'));}
  function attachmentPlan(c,d){
    const w=ensure(d),plan=[],docs=d.documents||[];
    for(const e of w.evidence.filter(e=>evidenceActive(d,e))){const doc=docs.find(x=>x.evidenceId===e.id);if(doc?.attach===false)continue;plan.push({id:e.id,label:doc?S().documentLine(doc):e.name,missing:false});}
    if(canNsis(d)&&!w.evidence.some(e=>e.type==='nsis'&&evidenceActive(d,e))&&!docs.some(x=>x.attach!==false&&!x.evidenceId&&/НСИС/i.test(x.name||'')))plan.push({id:'need-nsis',label:'Ответ НСИС',missing:true});
    if(usesOkb(c,d))plan.push({id:'okb',label:reportLabel(c),missing:!c.okb});
    if((d.grounds||[]).includes('unequal')&&!w.evidence.some(e=>e.type==='valuation'&&evidenceActive(d,e))&&!docs.some(x=>x.attach!==false&&/оценк/i.test(x.name||'')))plan.push({id:'need-valuation',label:'Решение / отчёт об оценке',missing:true});
    return plan;
  }
  function selectedFact(d,id){const w=ensure(d),source=proofText(w,id),linked=w.evidence.filter(e=>e.name&&source.includes(e.name));
    if(linked.length&&!linked.some(e=>evidenceActive(d,e)))return {value:'',source:''};
    return {value:String(w.answers[id]||'').trim(),source};
  }
  function specFacts(c,d){const w=ensure(d),a=answers(d),lines=[];
    const source=id=>selectedFact(d,id).source||(id==='financial'&&c.okb&&['insolvent','both'].includes(a.financial)?reportLabel(c):'[укажите источник]');
    const fact=(id,label,placeholder)=>`${label}: ${selectedFact(d,id).value||'['+placeholder+']'}. Источник: ${source(id)}.`;
    const financial={insolvent:'неплатёжеспособность должника',insufficient:'недостаточность имущества должника',both:'неплатёжеспособность и недостаточность имущества должника'};
    if(financial[a.financial])lines.push(`В обоснование вреда имущественным правам кредиторов заявитель ссылается на ${financial[a.financial]}. Дата сведений: ${validDate(a.financialDate)?D().dateShort(a.financialDate):'[укажите дату]'}. Источник: ${source('financial')}.`);
    if(['insufficient','both'].includes(a.financial)){
      lines.push(fact('assetList','Имущество и обязательства','укажите состав имущества и обязательств'));
      if(num(a.assets)!=null&&num(a.liabilities)!=null)lines.push(`Имущество: ${D().money(a.assets)} руб.; обязательства: ${D().money(a.liabilities)} руб.`);
    }
    if(a.purposeBasis==='financial'){
      lines.push('Цель причинения вреда заявитель обосновывает неплатёжеспособностью должника'+(a.financialTiming==='before'?' на дату сделки.':a.financialTiming==='result'?', возникшей в результате сделки.':'. [Уточните, имелась ли неплатёжеспособность на дату сделки или возникла в результате сделки.]'));
      lines.push(fact('purpose','Обстоятельства, связывающие финансовое состояние с целью сделки','опишите обстоятельства и причинную связь'));
    }
    if(a.purposeBasis==='affiliation'){
      lines.push('В обоснование цели причинения вреда заявитель ссылается на аффилированность сторон сделки.');
      if(interestedSupported(d))lines.push('Заявитель ссылается на опровержимую презумпцию осведомлённости заинтересованного лица по пункту 2 статьи 61.2.');
    }
    if(a.financial==='none')lines.push('При отсутствии неплатёжеспособности вред обосновывается выбытием ликвидного имущества из конкурсной массы и утратой кредиторами возможности удовлетворить требования за счёт этого имущества. Сведения о кредиторах и включении их требований в реестр приведены в перечне обязательств.');
    lines.push(fact('harm','Вред кредиторам — результат сделки','укажите, какое имущество выбыло и как сделка повлияла на удовлетворение требований кредиторов'));
    return lines.join('\n\n');
  }
  function selectedExtras(d){const w=ensure(d),a=answers(d),lines=[];
    const detail=(id,hint)=>`${selectedFact(d,id).value||'['+hint+']'}. Источник: ${selectedFact(d,id).source||'[укажите источник]'}.`;
    if(extraEnabled(d,'relation')&&a.relation&&!['none','unknown'].includes(a.relation)){
      const phrases={address:'Заявитель указывает на одинаковый адрес регистрации сторон',insurance:'В обоснование связи сторон заявитель ссылается на оформление страховки после ДКП',family:'Заявитель указывает на родственные отношения сторон',spouse:'По доводам заявителя, стороны сделки являются супругами',other:'Заявитель указывает на следующую связь сторон',corporate:'Заявитель указывает на корпоративную связь сторон'};
      lines.push((phrases[a.relation]||'Связь сторон')+'. '+detail('relationFacts','укажите участников, даты и обстоятельства связи'));
      if(a.relation==='insurance'&&!nsisAfterSale(d))lines.push('[Проверьте дату страхования относительно даты ДКП: хронология пока не подтверждена.]');
    }
    if(extraEnabled(d,'pledge')&&['yes','no'].includes(a.pledge))lines.push((a.pledge==='yes'?'Заявитель указывает на наличие залога. ':'По сведениям заявителя, залог отсутствует. ')+(a.pledge==='yes'?detail('pledgeFacts','укажите залогодержателя и обеспеченное обязательство'):''));
    if(extraEnabled(d,'use')&&['yes','no'].includes(a.continuedUse))lines.push(a.continuedUse==='yes'?'По доводам заявителя, после сделки должник продолжал пользоваться имуществом или определять его судьбу. '+detail('useFacts','укажите действия должника и период пользования'):'По сведениям заявителя, после сделки пользование имуществом должником не продолжалось.');
    return lines.join('\n\n');
  }
  function harmFacts(d){const w=ensure(d),a=answers(d),groups=[];
    const fact=(id,label)=>a[id]&&supported(w,id)?`${label}: ${a[id]}. Источник: ${proofText(w,id)}.`:'';
    const purpose=[];
    if(['direct','both'].includes(a.purposeRoute))purpose.push(fact('purpose','Обстоятельства цели'));
    if(purposeUsesPresumption(d)){
      if(['insolvent','insufficient','both'].includes(a.financial)&&supported(w,'financial')){
        const name=questions.find(q=>q.id==='financial').options.find(o=>o.id===a.financial).name;
        purpose.push(`Финансовое состояние: ${name.toLowerCase()}. Дата сведений: ${validDate(a.financialDate)?D().dateShort(a.financialDate):'не указана'}. Источник: ${proofText(w,'financial')}.`);
        if(['before','result'].includes(a.financialTiming))purpose.push(a.financialTiming==='before'?'По сведениям заявителя, признаки имелись на дату сделки.':'По сведениям заявителя, признаки возникли в результате сделки.');
      }
      if(['insufficient','both'].includes(a.financial)&&supported(w,'assetList')){
        purpose.push(fact('assetList','Состав имущества и обязательств'));
        if(num(a.assets)!=null&&num(a.liabilities)!=null)purpose.push(`Стоимость имущества: ${D().money(a.assets)} руб.; обязательства на ту же дату: ${D().money(a.liabilities)} руб.`);
      }
      if(!['interested','use'].includes(a.presumption))purpose.push(fact('presumptionFacts','Дополнительное обстоятельство'));
      if(presumption(d))purpose.push('Заявитель ссылается на опровержимую презумпцию цели по пункту 2 статьи 61.2: указаны финансовый признак и дополнительное условие.');
    }
    if(purpose.some(Boolean))groups.push('Цель причинения вреда.\n'+purpose.filter(Boolean).join('\n'));
    const harm=fact('harm','Вред и причинная связь');if(harm)groups.push('Вред имущественным правам кредиторов.\n'+harm);
    const knowledge=[];
    if(a.awarenessRoute==='interested'&&interestedSupported(d))knowledge.push('Заявитель ссылается на опровержимую презумпцию осведомлённости заинтересованного лица. Связь сторон и её источник приведены ниже.');
    else if(['direct','circumstances'].includes(a.awarenessRoute)){
      knowledge.push(fact('awareness','Сведения об осведомлённости на дату сделки'));
      if(a.awarenessRoute==='circumstances'&&awarenessSupported(d))knowledge.push('Указанные сведения приводятся в обоснование опровержимой презумпции знания о цели должника по пункту 2 статьи 61.2.');
    }
    if(knowledge.some(Boolean))groups.push('Осведомлённость другой стороны.\n'+knowledge.filter(Boolean).join('\n'));
    return groups.join('\n\n');
  }
  function candidate(c,d){const w=ensure(d),a=answers(d); const patches={}; const add=(id,text)=>{patches[id]=text;};
    add('title',D().BLOCKS.find(b=>b.id==='title').template);
    add('debtor_info','Должник: {{DEBTOR_NAME}}. {{DEBTOR_REQUISITES}}. Адрес: {{DEBTOR_ADDRESS}}.');
    const chosen=(d.grounds||[]).filter(g=>grounds.includes(g));
    add('deal_circumstances',chosen.map(g=>`${D().GROUNDS.find(x=>x.id===g).law}: ${period(c,d,g).text}`).join('\n')+(d.circumstances?'\n'+d.circumstances:''));
    const names={unequal:'Неравноценное встречное исполнение (п. 1 ст. 61.2)',harm:'Причинение вреда кредиторам (п. 2 ст. 61.2)',preference:'Предпочтение кредитору (ст. 61.3)',sham:'Мнимость (п. 1 ст. 170 ГК РФ)'};
    const legal={unequal:'Пункт 1 статьи 61.2 предусматривает оспаривание при существенном ухудшении цены или иных условий для должника по сравнению с аналогичными сделками в сопоставимых обстоятельствах.',harm:'Для применения пункта 2 статьи 61.2 подлежат установлению цель причинения вреда, вред имущественным правам кредиторов от сделки и знание другой стороны об этой цели. Обстоятельства и доказательства, на которые ссылается заявитель, приведены ниже.',preference:'Статья 61.3 предусматривает оспаривание сделок, предоставляющих или способных предоставить кредитору предпочтение. Для периода от одного до шести месяцев дополнительно проверяются условия пункта 3 этой статьи.',sham:'По пункту 1 статьи 170 ГК РФ сделка, совершённая лишь для вида без намерения создать соответствующие ей правовые последствия, ничтожна. Формальное исполнение не исключает мнимости (п. 86 постановления Пленума ВС РФ от 23.06.2015 № 25).'};
    for(const g of grounds)add(g,chosen.includes(g)?`Заявленное основание: ${names[g]}. ${legal[g]}`:'');
    for(const id of ['affiliation','awareness','okb_insolvency','okb_overdue','unequal_free'])add(id,'');
    if(chosen.includes('unequal')&&supported(w,'valuation')){
      const v=S().valueGap(d);
      add('unequal',patches.unequal+(v?`\nРыночная стоимость: ${D().money(v.market)} руб.; цена договора: ${v.price==null?'не установлена':D().money(v.price)+' руб.'}.`+(v.ratio!=null?` Отношение рыночной стоимости к цене: ${S().ratioText(v.ratio)}.`:''):'')+
        (validDate(d.valuation.date)?`\nСтоимость определена на ${D().dateShort(d.valuation.date)}.`:'')+`\nИсточник оценки: ${proofText(w,'valuation')}.`+
        (a.unequalFacts?.trim()?`\nСопоставимость и существенность различий: ${a.unequalFacts}.`:'')+
        (d.valuation.note?.trim()?`\nПрименимость оценки: ${d.valuation.note}.`:''));
    }
    const labels={payment:'Фактически получено, руб.',financial:'Финансовое состояние должника',financialDate:'Дата установления признаков',financialTiming:'Возникновение признаков относительно сделки',assets:'Стоимость имущества, руб.',liabilities:'Размер обязательств, руб.',assetList:'Имущество и обязательства',purposeRoute:'Способ обоснования цели',purpose:'Обстоятельства, подтверждающие цель причинения вреда',presumption:'Дополнительное условие презумпции',presumptionFacts:'Факты, обосновывающие применение презумпции',relation:'Связь сторон',relationFacts:'Обстоятельства связи сторон',interested:'Соответствие критериям статьи 19 проверено',continuedUse:'Продолжение пользования имуществом',useFacts:'Обстоятельства пользования',pledge:'Наличие залога',pledgeFacts:'Сведения о залоге',awarenessRoute:'Способ обоснования осведомлённости',awareness:'Сведения об осведомлённости контрагента',harmKind:'Характер вреда',harm:'Вред и его связь со сделкой',obligation:'Исполненное или обеспеченное обязательство',preferenceKind:'Характер предпочтения',preference:'Обстоятельства предпочтения',intent:'Намерение создать правовые последствия',transfer:'Фактическая передача',settlement:'Фактические расчёты',sham:'Обстоятельства мнимости'};
    const lines=[];
    if((chosen.includes('unequal')||chosen.includes('harm')&&(w.specFlow?a.financial==='none':a.harmKind==='outflow'))&&num(a.payment)!=null&&num(a.payment)>=0&&supported(w,'payment'))lines.push('По сведениям заявителя, фактически получено по сделке '+D().money(a.payment)+' руб. Источник: '+proofText(w,'payment')+'.');
    if(chosen.includes('harm')){const text=w.specFlow?specFacts(c,d):harmFacts(d);if(text)lines.push(text);}
    const useSelectedExtras=w.specFlow||chosen.includes('unequal');
    if(useSelectedExtras){const text=selectedExtras(d);if(text)lines.push(text);}
    for(const q of visible(d)){
      if(useSelectedExtras&&optionalGroup(q.id))continue;
      const coveredByHarm=chosen.includes('harm')&&q.grounds?.includes('harm')&&!(chosen.includes('preference')&&['awareness','awarenessRoute'].includes(q.id))&&!(financialIds.includes(q.id)&&!purposeUsesPresumption(d)&&chosen.includes('preference'));
      if(q.id==='payment'||coveredByHarm||q.id==='relation'&&a.relation==='insurance'&&!nsisAfterSale(d))continue;
      const val=a[q.id];if(!val||['unknown','none'].includes(val)||!supported(w,q.id))continue;
      const value=q.options?(q.options.find(o=>o.id===val)||{}).name:val;
      lines.push(`${labels[q.id]||q.label}: ${value}. Подтверждение: ${proofText(w,q.id)}.`);
    }
    for(const e of w.evidence.filter(e=>evidenceActive(d,e)&&!Object.values(w.proofs).some(p=>String(p).includes(e.name))))lines.push(`Доказательство: ${e.name}. ${e.summary||''}${e.page?' Страница '+e.page+'.':''}`);
    add('guide_facts',lines.join('\n'));
    add('performance', [d.performance.method?'Сведения об исполнении сделки: {{PERFORMANCE_METHOD}}.':'',d.performance.date?'Дата исполнения: {{PERFORMANCE_DATE}}.':''].filter(Boolean).join(' '));
    const laws=chosen.map(g=>D().GROUNDS.find(x=>x.id===g).law).join('; ');
    const claims=D().BLOCKS.find(b=>b.id==='claims').template;
    add('claims',claims.replace(/^На основании изложенного[\s\S]*?ПРОШУ:/,`На основании изложенного, ${laws||'указанных оснований'}, статей 166, 167 ГК РФ, статей 61.6, 61.8, 61.9 Закона о банкротстве и статей 125, 126, 223 АПК РФ,\n\nПРОШУ:`));
    add('attachments','Приложения:\n'+S().attachments(d,c,'statement').map((line,i)=>(i+1)+'. '+line).join('\n'));
    return patches;
  }
  function changes(st,patches){return Object.entries(patches).map(([id,text])=>{const b=st.blocks.find(b=>b.id===id);const previous=st.guide&&st.guide.baseline&&st.guide.baseline[id];const disabledManually=previous!==undefined&&b&&b.enabled!==!!previous;return {id,text,old:b?b.text:null,conflict:disabledManually||!!b&&((previous===undefined&&b.text!=null)||(previous!==undefined&&b.text!==previous))};});}
  function apply(st,patches,ids,c,d){if(S().isFree(st))throw Error('Свободный документ не обновляется из анкеты. Создайте новый.');st.guide=st.guide||{baseline:{},creditItems:[]};st.guide.baseline=st.guide.baseline||{};
    for(const id of ids){if(!Object.hasOwn(patches,id))continue;let b=st.blocks.find(b=>b.id===id);if(!b){b={id,order:st.blocks.length,text:null,enabled:true};st.blocks.push(b);}b.text=patches[id];b.enabled=!!patches[id];st.guide.baseline[id]=patches[id];}
    st.guide.creditItems=creditOutput(c,d);st.guide.creditBaseline=clone(st.guide.creditItems);st.guide.creditEnabled=!!st.guide.creditItems.length;const cr=st.blocks.find(b=>b.id==='guide_creditors');if(cr)cr.enabled=st.guide.creditEnabled;st.guide.updatedAt=new Date().toISOString();st.guide.warnings=issues(c,d).map(x=>x.text);st.status='draft';ensure(d).statementId=st.id;
  }
  function needsUpdate(st,c,d){
    if(!st?.guide||S().isFree(st))return false;
    return Object.entries(candidate(c,d)).some(([id,text])=>st.guide.baseline?.[id]!==text)||JSON.stringify(creditOutput(c,d))!==JSON.stringify(st.guide.creditBaseline??st.guide.creditItems??[]);
  }
  function sync(db,c,d,st){
    if(!st?.guide||S().isFree(st))return false;
    const patches=candidate(c,d),allChanges=changes(st,patches),factsConflict=allChanges.some(x=>x.conflict&&x.old!==x.text&&['guide_facts','unequal','harm','preference','sham'].includes(x.id)),updates=allChanges.filter(x=>!x.conflict&&!(factsConflict&&x.id==='attachments')&&(x.old!==x.text||st.blocks.find(b=>b.id===x.id)?.enabled!==!!x.text));
    const credit=creditOutput(c,d),old=st.guide.creditItems||[],baseline=st.guide.creditBaseline,cr=st.blocks.find(b=>b.id==='guide_creditors'),enabled=cr?.enabled,creditChanged=JSON.stringify(credit)!==JSON.stringify(old),creditSafe=(baseline===undefined||JSON.stringify(old)===JSON.stringify(baseline))&&(!cr||enabled===(st.guide.creditEnabled??!!old.length));
    if(!updates.length&&!(creditChanged&&creditSafe))return false;
    S().saveVersion(db,c,d,st,'перед обновлением обстоятельств');
    const statementId=ensure(d).statementId;
    apply(st,patches,updates.map(x=>x.id),c,d);
    if(!creditSafe){st.guide.creditItems=old;st.guide.creditBaseline=baseline;if(cr)cr.enabled=enabled;}
    if(cr&&creditChanged&&creditSafe)cr.enabled=!!credit.length;
    ensure(d).statementId=statementId;
    return true;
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
  globalThis.ZGuide={reportLabel,evidenceActive,attachmentPlan,usesOkb,needsUpdate,sync,nsisAfterSale,specOptions,specFlow,beginSpec,nsisTarget,answers,financialNeeded,financialIds,purposeUsesPresumption,interestedSupported,awarenessSupported,routeSteps,optionalGroup,extraEnabled,canNsis,fresh,ensure,questions,visible,grounds,yes,fields,num,period,minusMonths,validDate,presumption,issues,creditPool,creditRows,creditOutput,candidate,changes,apply,parseEvidence,clone};
})();
