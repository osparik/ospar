import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM,VirtualConsole} from 'jsdom';
const errors=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!/Could not parse CSS/.test(e.message))errors.push(e);});
const html=fs.readFileSync(new URL('../src/app.html',import.meta.url),'utf8');
const dom=new JSDOM(html,{url:'https://osparik.example/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
const w=dom.window;w.scrollTo=()=>{};w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.structuredClone=structuredClone;
for(const name of ['data','okb','accounts','import','format','store','guide','guide-ui','doc','app'])w.eval(fs.readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8'));
const $=s=>w.document.querySelector(s), $$=s=>[...w.document.querySelectorAll(s)];
const settle=()=>new Promise(r=>setTimeout(r,30));
async function click(s){const el=$(s);assert.ok(el,'Missing control: '+s);el.click();await settle();}
function fill(path,value){const el=$(`[data-bind="${path}"]`);assert.ok(el,'Missing field: '+path);el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));el.dispatchEvent(new w.Event('change',{bubbles:true}));}
function data(){return JSON.parse(w.localStorage.getItem(w.ZStore.KEY));}
assert.equal($('#btn-backup'),null);
assert.equal($('.sidebar'),null);
assert.equal($('.registry-summary'),null);
assert.equal($('#case-sort'),null);
assert.equal($('.recent-work'),null);
async function createCase(name) {
  await click('[data-act="start-statement"]');
  const select=$('#create-case');select.value='new';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  $('#create-name').value=name;
  await click('#create-submit');
}
assert.ok($('.case-browser'));assert.ok($('.workspace-empty'));
await click('[data-act="start-statement"]');assert.ok($('[role="dialog"][aria-modal="true"]'));assert.equal(w.document.activeElement,$('#create-case'));
w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));assert.equal(w.document.activeElement,$('#create-submit'));
await click('#create-submit');
assert.ok(!$('#create-error').hidden);assert.equal(data()?.cases.length || 0,0);
await click('[data-act="modal-close"]');
await createCase('Тестовый должник А');
assert.equal(data().cases.length,1);assert.equal(data().cases[0].deals.length,1);
assert.match(w.location.hash,/#\/guide\//);assert.equal($$('.guide-steps button').length,3);
const initialCase=data().cases[0],initialDeal=initialCase.deals[0];
w.location.hash='#/';await settle();assert.ok($('.case-choice.selected'));assert.ok($('[data-act="card-import"]'));
await click('[data-act="home-tab"][data-id="data"]');assert.ok($('.case-data'));assert.ok($('#home-data').getAttribute('aria-selected')==='true');
$('#home-data').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));assert.equal($('#home-documents').getAttribute('aria-selected'),'true');
$('#home-documents').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));assert.equal($('#home-data').getAttribute('aria-selected'),'true');
await click('a[href="#/case/'+initialCase.id+'"]');assert.match(w.location.hash,/#\/case\//);assert.ok($('[data-act="import-form"]'));
w.location.hash='#/guide/'+initialCase.id+'/'+initialDeal.id;await settle();
await click('[data-guide-ground="harm"]');assert.ok(data().cases[0].deals[0].grounds.includes('harm'));
await click('[data-guide="step"][data-step="1"]');assert.ok($('[data-bind="deal.date"]'));fill('deal.date','2025-01-02');fill('case.caseStartDate','2026-01-02');
for(const name of ['number','contractDate','subject'])assert.equal($('[data-bind="deal.'+name+'"]'),null);
assert.ok(![...$('[data-bind="deal.guide.dateBasis"]').options].some(o=>o.value==='contract'));
assert.equal($('[data-guide="step"][data-step="2"]'),null);
await click('[data-guide="step"][data-step="3"]');
assert.ok($('#harm-evidence'));assert.ok($('#harm-period'));assert.ok($('#harm-purpose'));assert.ok($('#harm-result'));
assert.equal($('[data-bind="deal.guide.answers.purposeRoute"]'),null);
assert.deepEqual([...$('[data-bind="deal.guide.answers.purposeBasis"]').options].map(o=>o.textContent),['Выберите вариант','Неплатёжеспособность или её возникновение в результате сделки','Аффилированность сторон']);
assert.deepEqual([...$('[data-bind="deal.guide.answers.financial"]').options].map(o=>o.textContent),['Выберите вариант','Неплатёжеспособность','Недостаточность имущества','Неплатёжеспособность + недостаточность имущества','Неплатёжеспособности не было']);
fill('deal.guide.answers.financial','insolvent');assert.ok($('#harm-evidence [data-act="import-okb"]'));
assert.equal($('[data-bind="deal.guide.answers.financialDate"]').value,'2025-01-02');
assert.ok($('[data-bind="deal.guide.creditorFormat"]'));assert.equal($('[data-guide="step"][data-step="4"]'),null);
fill('deal.guide.answers.purposeBasis','financial');fill('deal.guide.answers.financialTiming','before');
fill('deal.guide.answers.harm','Синтетическое описание вреда');fill('deal.guide.proofs.harm','Документ 1');assert.equal(data().cases[0].deals[0].guide.confirmed.harm,true);
await click('[data-guide="add-creditor"]');$('[data-credit="name"]').value='Тестовый кредитор';$('[data-credit="amount"]').value='10000';await click('#credit-save');assert.equal(data().cases[0].creditors.length,1);assert.equal(data().cases[0].deals[0].guide.creditorIds.length,1);
await click('[data-guide="step"][data-step="5"]');assert.ok($('.review-warning'));await click('[data-guide="generate"]');assert.equal($('#merge-save'),null);assert.match(w.location.hash,/#\/builder\//);assert.equal(data().cases[0].deals[0].statements.length,2);assert.ok($('[data-act="toggle-free"]'));assert.ok($('[data-act="export-docx"]'));
const current=data(),c=current.cases[0],d=c.deals[0],st=d.statements.find(s=>s.guide);const rendered=w.ZStore.buildDocument(current,c,d,{statement:st});assert.equal(rendered.filter(x=>x.id==='guide_creditors').length,1);assert.ok(!rendered.some(x=>x.blockId==='okb_overdue'));
await click('[data-go^="#/guide/"]');assert.ok($('#app').textContent.includes('Проверка позиции'));await click('[data-guide="update"]');await click('#merge-save');assert.equal(data().cases[0].deals[0].statements.length,2);assert.equal(data().cases[0].deals[0].statements.find(s=>s.guide).versions.length,1);
assert.equal($('[data-act="winter-theme"]'),null);assert.equal(w.document.body.classList.contains('graphite'),true);
// Test the real file chooser integration with synthetic in-memory DOCX.
let upload=null;
const originalClick=w.HTMLInputElement.prototype.click;
w.HTMLInputElement.prototype.click=function(){if(this.type==='file'&&upload){Object.defineProperty(this,'files',{configurable:true,value:[upload]});this.dispatchEvent(new w.Event('change',{bubbles:true}));}else originalClick.call(this);};
const docx=w.ZDoc.zip([{name:'word/document.xml',data:'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Дело № А00-100/2026</w:t></w:r></w:p></w:body></w:document>'}]);
upload={name:'synthetic.docx',arrayBuffer:async()=>docx.buffer};
w.location.hash='#/';await settle();const before=data().cases.length;await click('[data-act="card-import"]');assert.ok($('#imp-here'));assert.equal($('#imp-new'),null);await click('#imp-here');assert.equal(data().cases.length,before);assert.equal(data().cases[0].number,'А00-100/2026');
w.location.hash='#/guide/'+c.id+'/'+d.id;await settle();await click('[data-guide="step"][data-step="0"]');await click('[data-guide-ground="unequal"]');await click('[data-guide="step"][data-step="2"]');assert.equal($('[data-bind="deal.valuation.gratuitous"]'),null);assert.ok($('[data-bind="deal.guide.proofs.payment"]'));fill('deal.valuation.contractPrice','100000');assert.equal(data().cases[0].deals[0].amount,'100000');
const valuation=w.ZDoc.zip([{name:'word/document.xml',data:'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Решение об оценке № ТЕСТ-1</w:t></w:r></w:p><w:p><w:r><w:t>Рыночная стоимость: 500 000 руб.</w:t></w:r></w:p><w:p><w:r><w:t>Дата оценки: 01.01.2025</w:t></w:r></w:p></w:body></w:document>'}]);
upload={name:'synthetic-valuation.docx',arrayBuffer:async()=>valuation.buffer};await click('[data-guide="import-valuation"]');assert.equal($('[data-ev="marketValue"]').value,'500000');assert.equal($('#ev-confirm'),null);await click('#ev-save');assert.equal(data().cases[0].deals[0].valuation.marketValue,'500000');assert.equal(data().cases[0].deals[0].valuation.date,'2025-01-01');assert.ok(data().cases[0].deals[0].guide.evidence.some(e=>e.type==='valuation'&&e.locations.length));
// The integrated generated DOCX includes the selected table and valid ZIP parts.
const last=data(),lc=last.cases[0],ld=lc.deals[0],ls=ld.statements.find(s=>s.guide);const output=w.ZDoc.docxBytes(w.ZStore.buildDocument(last,lc,ld,{statement:ls}),'Synthetic guide output',w.ZFormat.presentation(lc,last.profile));assert.ok(w.ZImport.findEntry(output,'word/document.xml'));
// Unequal-only path must not expose generic documents, creditors or harm questions.
await click('[data-guide="step"][data-step="0"]');await click('[data-guide-ground="harm"]');
assert.deepEqual($$('.guide-steps button').map(el=>el.dataset.step),['0','1','2','5']);
await click('[data-guide="step"][data-step="2"]');assert.equal($('[data-guide="import-nsis"]'),null);assert.equal($('[data-guide="manual-evidence"]'),null);assert.equal($('[data-bind="deal.guide.answers.financial"]'),null);assert.equal($('[data-bind="deal.guide.answers.relation"]'),null);
await click('[data-guide="add-extra"][data-id="use"]');fill('deal.guide.answers.continuedUse','yes');assert.equal($('[data-guide="import-nsis"]'),null);
await click('[data-guide="step"][data-step="1"]');await click('[data-bind="deal.object.kind"][value="vehicle"]');fill('deal.object.vin','ABCDEFGH123456789');
await click('[data-guide="step"][data-step="2"]');assert.ok($('[data-guide="import-nsis"]'));
// Live price comparison changes without replacing the input or interrupting typing.
const price=$('[data-bind="deal.valuation.contractPrice"]');price.focus();price.value='125000';price.dispatchEvent(new w.Event('input',{bubbles:true}));
assert.equal(w.document.activeElement,price);assert.match($('[data-valuation-summary]').textContent,/4/);
price.dispatchEvent(new w.Event('change',{bubbles:true}));
assert.equal(data().cases[0].deals[0].amount,'125000');
await click('[data-guide="step"][data-step="1"]');assert.equal($('[data-bind="deal.amount"]'),null);
await click('[data-guide="step"][data-step="2"]');assert.equal($('[data-bind="deal.valuation.contractPrice"]').value,'125000');
// Simulate PDF.js text extraction; exercise the parser, review and automatic field application.
let pdfLines=['VIN: ABCDEFGH123456789','Полис ОСАГО: ТЕСТ-123','Страхователь: Тестовый страхователь','Срок страхования 01.01.2025 - 31.12.2025'];
w.pdfjsLib={getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>({getTextContent:async()=>({items:pdfLines.map((str,i)=>({str,width:500,height:12,transform:[1,0,0,1,30,700-i*20]}))})})})})};
upload={name:'synthetic-nsis.pdf',arrayBuffer:async()=>new ArrayBuffer(0)};
await click('[data-guide="import-nsis"]');assert.equal($('[data-ev="insured"]').value,'Тестовый страхователь');assert.equal($('[data-ev="owner"]'),null);assert.equal($('#ev-confirm'),null);await click('#ev-save');
assert.match($('[data-bind="deal.guide.answers.useFacts"]').value,/Тестовый страхователь/);assert.match($('[data-bind="deal.guide.proofs.useFacts"]').value,/synthetic-nsis.pdf/);
const snap=data(),sd=snap.cases[0].deals[0];assert.match(w.ZGuide.candidate(snap.cases[0],sd).guide_facts,/Тестовый страхователь/);
const evidenceCount=sd.guide.evidence.length;
pdfLines=['Это текстовый PDF без сведений о страховании. Содержит достаточно текста для проверки неизвестного формата.'];await click('[data-guide="import-nsis"]');assert.equal($('#ev-save'),null);assert.equal(data().cases[0].deals[0].guide.evidence.length,evidenceCount);
await click('[data-guide="step"][data-step="0"]');await click('[data-guide-ground="harm"]');await click('[data-guide="step"][data-step="3"]');
fill('deal.guide.answers.purposeBasis','affiliation');
assert.deepEqual([...$('[data-bind="deal.guide.answers.relation"]').options].map(o=>o.textContent),['Выберите вариант','Одинаковый адрес регистрации','Оформление страховки после ДКП','Родственные отношения','Супруги','Свой вариант']);
fill('deal.guide.answers.relation','spouse');fill('deal.guide.answers.relationFacts','Тестовая связь супругов');fill('deal.guide.proofs.relationFacts','Свидетельство ТЕСТ');fill('deal.guide.answers.interested','yes');
assert.equal($$('[data-bind="deal.guide.answers.relationFacts"]').length,1);assert.equal($('[data-bind="deal.guide.answers.presumption"]'),null);assert.equal($('[data-bind="deal.guide.answers.awarenessRoute"]'),null);
fill('deal.guide.answers.purposeBasis','financial');assert.equal($('[data-bind="deal.guide.answers.relationFacts"]'),null);assert.equal(data().cases[0].deals[0].guide.answers.relationFacts,'Тестовая связь супругов');
fill('deal.guide.answers.purposeBasis','affiliation');fill('deal.guide.answers.relation','insurance');assert.equal(data().cases[0].deals[0].guide.answers.interested,'');
assert.ok($('#harm-purpose [data-guide="import-nsis"]'));
const previousUse=data().cases[0].deals[0].guide.answers.useFacts;
pdfLines=['VIN: ABCDEFGH123456789','Полис ОСАГО: ТЕСТ-456','Страхователь: Тестовая связь по страховке','Срок страхования 01.02.2025 - 31.01.2026'];
await click('#harm-purpose [data-guide="import-nsis"]');await click('#ev-save');
assert.match($('[data-bind="deal.guide.answers.relationFacts"]').value,/Тестовая связь по страховке/);assert.equal(data().cases[0].deals[0].guide.answers.useFacts,previousUse);assert.ok(w.ZGuide.nsisAfterSale(data().cases[0].deals[0]));
fill('deal.guide.answers.financial','none');assert.equal($('#harm-evidence [data-act="import-okb"]'),null);assert.equal($('[data-bind="deal.guide.creditorFormat"]'),null);
await click('[data-guide-rtk]');assert.equal(data().cases[0].creditors[0].rtk,'yes');
fill('case.creditors.0.rtkDate','2026-01-02');fill('case.creditors.0.rtkAct','Определение ТЕСТ');
assert.ok(w.ZGuide.creditOutput(data().cases[0],data().cases[0].deals[0]).every(x=>x.kind==='p'));
// Home resumes the exact document or guide, and adds transactions to the selected debtor.
w.location.hash='#/';await settle();
assert.equal($$('.case-document').length,1);
assert.equal($$('.recent-item').length,1); // No duplicate of the same generated statement.
assert.equal($('.recent-item').getAttribute('href'),'#/guide/'+c.id+'/'+d.id);
assert.ok(!$('#app').textContent.includes('Всего дел'));
assert.ok(!$('#app').textContent.includes('Черновиков'));
const statementRoute='#/builder/'+c.id+'/'+d.id+'/'+st.id;
w.location.hash=statementRoute;await settle();w.location.hash='#/';await settle();
assert.equal($('.recent-item').getAttribute('href'),statementRoute);
await click('.recent-item');assert.equal(w.location.hash,statementRoute);assert.ok($('[data-act="toggle-free"]'));assert.ok($('[data-act="export-docx"]'));
w.location.hash='#/';await settle();
await createCase('Тестовый должник Б');
const secondCase=data().cases[1];
w.location.hash='#/';await settle();
assert.equal($$('.recent-item').length,2);
assert.equal($('.case-choice.selected').dataset.id,secondCase.id);
await click(`[data-act="create-document"][data-id="${secondCase.id}"]`);await click('#create-submit');
assert.ok(w.location.hash.startsWith('#/guide/'+secondCase.id+'/'));
assert.equal(data().cases[0].deals.length,1);assert.equal(data().cases[1].deals.length,2);
w.location.hash='#/';await settle();
assert.equal($$('.recent-item').length,3);
assert.ok($('.recent-item').getAttribute('href').startsWith('#/guide/'+secondCase.id+'/'));
await click(`[data-act="select-case"][data-id="${c.id}"]`);
assert.equal($('.case-choice.selected').dataset.id,c.id);assert.equal($$('.case-document').length,1);
assert.equal($('.constructor-link').getAttribute('href'),statementRoute);
await click('.constructor-link');assert.equal(w.location.hash,statementRoute);assert.ok($('[data-act="export-docx"]'));
w.location.hash='#/';await settle();
for(let i=0;i<2;i++){
  await createCase('Тестовый должник '+(i+3));
  w.location.hash='#/';await settle();
}
assert.equal($$('.recent-item').length,3);
assert.equal($$('.recent-item').at(-1).getAttribute('href'),statementRoute); // Reopening the constructor refreshed recency.
const search=$('#find');search.focus();search.value='А00-100';search.dispatchEvent(new w.Event('input',{bubbles:true}));
assert.equal($$('.case-choice').length,1);assert.equal($('.case-choice').dataset.id,c.id);assert.equal(w.document.activeElement,search);
search.value='нет такого дела';search.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal($$('.case-choice').length,0);assert.ok($('.search-empty'));
search.value='';search.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal($$('.case-choice').length,4);
await click('#btn-profile');assert.ok($('[data-bind="profile.name"]'));await click('[data-act="modal-close"]');
// Timestamps survive save/load; the original generated statement and formatting data remain intact.
w.dispatchEvent(new w.Event('beforeunload'));
const saved=data();assert.ok(saved.cases[0].deals[0].statements.find(x=>x.id===st.id).lastOpenedAt);
assert.ok(saved.cases[1].deals[0].guide.lastOpenedAt);
assert.equal(saved.cases[0].number,'А00-100/2026');
await click('[data-act="start-statement"]');const countBeforeCancel=data().cases.length;
await click('[data-act="modal-close"]');assert.equal(data().cases.length,countBeforeCancel);
upload={name:'synthetic.docx',arrayBuffer:async()=>docx.buffer};
await click('[data-act="start-statement"]');$('#create-case').value='new';$('#create-case').dispatchEvent(new w.Event('change',{bubbles:true}));
await click('#create-import');assert.ok($('#imp-new'));assert.equal($('#imp-here'),null);
await click('#imp-new');assert.equal(data().cases.length,countBeforeCancel+1);
assert.equal(data().cases.at(-1).number,'А00-100/2026');assert.equal(data().cases.at(-1).deals.length,1);assert.match(w.location.hash,/#\/guide\//);
assert.equal(data().cases[0].deals[0].statements.find(x=>x.id===st.id).id,st.id);
// The constructor shortcut must create/open the guide document, not the initial empty statement.
await click('[data-guide-ground="harm"]');await click('[data-guide="step"][data-step="3"]');
fill('deal.guide.answers.financial','none');fill('deal.guide.answers.purposeBasis','affiliation');fill('deal.guide.answers.relation','spouse');
await click('[data-guide="open-constructor"]');
let latest=data().cases.at(-1),guided=latest.deals[0].statements.find(st=>st.guide);assert.ok(guided);assert.ok(w.location.hash.endsWith('/'+guided.id));assert.match($('#paper').textContent,/супругами/);assert.match($('#paper').textContent,/выбытием ликвидного/);
await click('[data-go^="#/guide/"]');fill('deal.guide.answers.relation','address');assert.equal($('[data-bind="deal.guide.answers.relationFacts"]').value,'');await click('[data-guide="open-constructor"]');assert.match($('#paper').textContent,/одинаковый адрес/);assert.ok(!$('#paper').textContent.includes('супругами'));
assert.equal($$('.signature-row [data-signature-part]').length,3);
const color=s=>s.startsWith('#')?s.slice(1).match(/../g).map(x=>parseInt(x,16)):s.match(/[\d.]+/g).slice(0,3).map(Number);
const lum=s=>color(s).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((a,b,i)=>a+b*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
const marker=$('.paper .miss');assert.ok(marker);const markerStyle=w.getComputedStyle(marker);assert.ok(contrast(markerStyle.color,markerStyle.backgroundColor)>=4.5);
const probe=w.document.createElement('button');probe.className='fb on';w.document.body.append(probe);const control=w.getComputedStyle(probe),rootStyle=w.getComputedStyle(w.document.documentElement);assert.ok(contrast(control.color,rootStyle.getPropertyValue('--acc').trim())>=4.5);probe.remove();
// Claims are edited per statement; adding and deleting immediately updates the exported model.
await click('[data-act="builder-tab"][data-id="claims"]');assert.equal($$('[data-claim-index]').length,2);
assert.ok(!$('#paper').textContent.includes('расходы по уплате государственной пошлины'));
await click('[data-act="claim-add"]');assert.equal($$('[data-claim-index]').length,3);
const customClaim=$('[data-claim-index="2"]');customClaim.value='Тестовое дополнительное требование.';customClaim.dispatchEvent(new w.Event('input',{bubbles:true}));
assert.match($('#paper').textContent,/3\. Тестовое дополнительное требование/);
await click('[data-act="claim-remove"][data-id="1"]');assert.equal($$('[data-claim-index]').length,2);assert.match($('#paper').textContent,/2\. Тестовое дополнительное требование/);
await click('[data-act="builder-tab"][data-id="sections"]');await click('[data-act="builder-tab"][data-id="claims"]');assert.equal($('[data-claim-index="1"]').value,'Тестовое дополнительное требование.');
const beforeClaimsRoute=w.location.hash;w.location.hash='#/';await settle();w.location.hash=beforeClaimsRoute;await settle();assert.equal($('[data-claim-index="1"]').value,'Тестовое дополнительное требование.');
await click('[data-act="toggle-free"]');$('#paper').dispatchEvent(new w.Event('input',{bubbles:true}));await settle();
const freeSignature=data().cases.at(-1).deals[0].statements.find(st=>st.guide).free.items.find(p=>p.blockId==='sign'&&p.text.includes('\t'));assert.ok(freeSignature);assert.equal(freeSignature.text.split('\t').length,3);
// Delete the selected case from the home screen, not an unrelated route's case.
w.location.hash='#/';await settle();
const beforeDelete=data().cases,deleteTarget=beforeDelete.at(-1);assert.ok(beforeDelete.length>1);
await click('[data-act="select-case"][data-id="'+deleteTarget.id+'"]');
await click('.case-detail-heading [data-act="del-case"]');
assert.ok($('.modal').textContent.includes(w.ZStore.partyName(w.ZStore.debtorOf(deleteTarget))));assert.equal($('#confirm-yes').textContent,'Удалить дело');
await click('[data-act="modal-close"]');assert.deepEqual(data().cases,beforeDelete);
await click('.case-detail-heading [data-act="del-case"]');await click('#confirm-yes');
assert.deepEqual(data().cases,beforeDelete.filter(x=>x.id!==deleteTarget.id));assert.equal($('[data-act="select-case"][data-id="'+deleteTarget.id+'"]'),null);assert.ok($('.case-choice.selected'));
for(const remaining of data().cases){await click('[data-act="select-case"][data-id="'+remaining.id+'"]');await click('.case-detail-heading [data-act="del-case"]');await click('#confirm-yes');}
assert.equal(data().cases.length,0);assert.ok($('.workspace-empty'));assert.equal($('[data-act="del-case"]'),null);
assert.deepEqual(errors.map(e=>e.message),[]);
console.log('DOM: графитовый кабинет, создание заявления, выбор дела, импорт, помощник и конструктор; успешно.');
dom.window.close();
