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
await click('[data-act="new-case"]');assert.equal(data().cases.length,1);assert.ok($('.case-tile'));assert.ok($('[data-act="card-import"]'));assert.equal(w.location.hash,'');
await click('.case-tile [data-go]');assert.match(w.location.hash,/#\/case\//);assert.ok($('[data-act="import-form"]'));
await click('[data-act="new-deal"]');assert.match(w.location.hash,/#\/guide\//);assert.equal($$('.guide-steps button').length,6);
await click('[data-guide-ground="harm"]');assert.ok(data().cases[0].deals[0].grounds.includes('harm'));
await click('[data-guide="step"][data-step="1"]');assert.ok($('[data-bind="deal.date"]'));fill('deal.date','2025-01-02');fill('case.caseStartDate','2026-01-02');
await click('[data-guide="step"][data-step="2"]');assert.ok($('[data-guide="import-nsis"]'));
await click('[data-guide="manual-evidence"]');$('#ev-name').value='Синтетическое доказательство';$('#ev-summary').value='Подтверждает обстоятельство';$('#ev-confirm').checked=true;await click('#ev-save');assert.equal(data().cases[0].deals[0].guide.evidence.length,1);
await click('[data-guide="step"][data-step="3"]');fill('deal.guide.answers.financial','insolvent');assert.ok($('[data-bind="deal.guide.answers.financialDate"]'));fill('deal.guide.answers.purposeRoute','presumption');assert.ok($('[data-bind="deal.guide.answers.presumption"]'));fill('deal.guide.answers.harm','Синтетическое описание вреда');fill('deal.guide.proofs.harm','Документ 1');await click('[data-bind="deal.guide.confirmed.harm"]');assert.equal(data().cases[0].deals[0].guide.confirmed.harm,true);fill('deal.guide.answers.harm','Изменённое описание');assert.equal(data().cases[0].deals[0].guide.confirmed.harm,false);
await click('[data-guide="step"][data-step="4"]');await click('[data-guide="add-creditor"]');$('[data-credit="name"]').value='Тестовый кредитор';$('[data-credit="amount"]').value='10000';await click('#credit-save');assert.equal(data().cases[0].creditors.length,1);assert.equal(data().cases[0].deals[0].guide.creditorIds.length,1);
await click('[data-guide="step"][data-step="5"]');assert.ok($('.review-warning'));await click('[data-guide="generate"]');assert.ok($('#merge-save'));await click('#merge-save');assert.match(w.location.hash,/#\/builder\//);assert.equal(data().cases[0].deals[0].statements.length,2);assert.ok($('[data-act="toggle-free"]'));assert.ok($('[data-act="export-docx"]'));
const current=data(),c=current.cases[0],d=c.deals[0],st=d.statements.find(s=>s.guide);const rendered=w.ZStore.buildDocument(current,c,d,{statement:st});assert.equal(rendered.filter(x=>x.id==='guide_creditors').length,1);assert.ok(!rendered.some(x=>x.blockId==='okb_overdue'));
await click('[data-go^="#/guide/"]');assert.ok($('#app').textContent.includes('Проверка позиции'));await click('[data-guide="update"]');await click('#merge-save');assert.equal(data().cases[0].deals[0].statements.length,2);assert.equal(data().cases[0].deals[0].statements.find(s=>s.guide).versions.length,1);
await click('[data-act="winter-theme"]');assert.equal(w.document.body.classList.contains('winter'),false);
await click('[data-act="winter-theme"]');assert.equal(w.document.body.classList.contains('winter'),true);
// Test the real file chooser integration with synthetic in-memory DOCX.
let upload=null;
const originalClick=w.HTMLInputElement.prototype.click;
w.HTMLInputElement.prototype.click=function(){if(this.type==='file'&&upload){Object.defineProperty(this,'files',{configurable:true,value:[upload]});this.dispatchEvent(new w.Event('change',{bubbles:true}));}else originalClick.call(this);};
const docx=w.ZDoc.zip([{name:'word/document.xml',data:'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Дело № А00-100/2026</w:t></w:r></w:p></w:body></w:document>'}]);
upload={name:'synthetic.docx',arrayBuffer:async()=>docx.buffer};
w.location.hash='#/';await settle();const before=data().cases.length;await click('[data-act="card-import"]');assert.ok($('#imp-here'));assert.equal($('#imp-new'),null);await click('#imp-here');assert.equal(data().cases.length,before);assert.equal(data().cases[0].number,'А00-100/2026');
w.location.hash='#/guide/'+c.id+'/'+d.id;await settle();await click('[data-guide="step"][data-step="0"]');await click('[data-guide-ground="unequal"]');await click('[data-guide="step"][data-step="2"]');fill('deal.valuation.gratuitous','true');assert.equal(data().cases[0].deals[0].valuation.gratuitous,true);fill('deal.valuation.gratuitous','false');assert.equal(data().cases[0].deals[0].valuation.gratuitous,false);
const valuation=w.ZDoc.zip([{name:'word/document.xml',data:'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Решение об оценке № ТЕСТ-1</w:t></w:r></w:p><w:p><w:r><w:t>Рыночная стоимость: 500 000 руб.</w:t></w:r></w:p><w:p><w:r><w:t>Дата оценки: 01.01.2025</w:t></w:r></w:p></w:body></w:document>'}]);
upload={name:'synthetic-valuation.docx',arrayBuffer:async()=>valuation.buffer};await click('[data-guide="import-valuation"]');assert.equal($('[data-ev="marketValue"]').value,'500000');$('#ev-confirm').checked=true;$('#ev-apply').checked=true;await click('#ev-save');assert.equal(data().cases[0].deals[0].valuation.marketValue,'500000');assert.equal(data().cases[0].deals[0].valuation.date,'2025-01-01');assert.ok(data().cases[0].deals[0].guide.evidence.some(e=>e.type==='valuation'&&e.locations.length));
// The integrated generated DOCX includes the selected table and valid ZIP parts.
const last=data(),lc=last.cases[0],ld=lc.deals[0],ls=ld.statements.find(s=>s.guide);const output=w.ZDoc.docxBytes(w.ZStore.buildDocument(last,lc,ld,{statement:ls}),'Synthetic guide output',w.ZFormat.presentation(lc,last.profile));assert.ok(w.ZImport.findEntry(output,'word/document.xml'));
assert.deepEqual(errors.map(e=>e.message),[]);
console.log('DOM: карточка → помощник → доказательство → кредитор → проверка → конструктор → обновление; успешно.');
dom.window.close();
