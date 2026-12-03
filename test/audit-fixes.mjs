// Reproduce the four live user-journey failures with synthetic data only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM, VirtualConsole} from 'jsdom';
const vc=new VirtualConsole(),errors=[];
vc.on('jsdomError',e=>{if(!/Could not parse CSS/.test(e.message))errors.push(e.message);});
const dom=new JSDOM(fs.readFileSync(new URL('../src/app.html',import.meta.url),'utf8'),{url:'https://osparik.example/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
const w=dom.window;w.scrollTo=()=>{};w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.structuredClone=structuredClone;
for(const name of ['data','okb','accounts','import','format','store','guide','guide-ui','doc'])w.eval(fs.readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8'));
const S=w.ZStore,G=w.ZGuide,D=w.ZData,db=S.newDb(),c=S.newCase(),d=S.newDeal();
c.number='А00-001/2026';c.deals.push(d);db.cases.push(c);S.setGrounds(d,['unequal']);
const initial=d.statements[0];S.statementBlocks(db,c,d,initial);
const generated=S.newStatement('statement');generated.guide={baseline:{}};S.statementBlocks(db,c,d,generated);G.apply(generated,G.candidate(c,d),Object.keys(G.candidate(c,d)),c,d);d.statements.push(generated);
// The legacy document was visited after generation, exactly as in the audit.
initial.lastOpenedAt='2099-01-01T00:00:00Z';
assert.equal(S.mainStatement(d).id,generated.id);
assert.equal(S.mainStatement({...d,guide:{statementId:'deleted'}}).id,generated.id);
assert.equal(S.mainStatement({...d,statements:[initial],guide:{}}).id,initial.id);
// One neutral title for each supported ground and combined grounds; preserve custom text.
for(const grounds of [['unequal'],['harm'],['preference'],['sham'],['unequal','harm']]){
  S.setGrounds(d,grounds);
  const title=S.statementBlocks(db,c,d,initial).find(b=>b.id==='title').template;
  assert.equal(title,G.candidate(c,d).title);
  assert.ok(!title.includes('в целях причинения'));
}
const titleRef=initial.blocks.find(b=>b.id==='title');titleRef.text='Ручной заголовок';
assert.equal(S.statementBlocks(db,c,d,initial).find(b=>b.id==='title').template,'Ручной заголовок');titleRef.text=null;
db.edits.title='Заголовок пользователя в библиотеке';assert.equal(S.statementBlocks(db,c,d,initial).find(b=>b.id==='title').template,db.edits.title);delete db.edits.title;
S.setGrounds(d,['unequal']);
const valuationIssue=G.issues(c,d).find(x=>x.text.includes('Добавьте приложение: Решение'));
assert.equal(valuationIssue.step,2);assert.equal(valuationIssue.target,'valuation-evidence');
// Entering free mode retains findings and never certifies incomplete text.
const freeTest=S.newStatement('statement');S.statementBlocks(db,c,d,freeTest);freeTest.status='ready';
S.enterFree(db,c,d,freeTest);
assert.equal(freeTest.status,'draft');assert.ok(freeTest.free.validation.errors.length);
let check=S.validate(db,c,d,freeTest);
assert.equal(check.ready,false);assert.ok(check.warnings.some(t=>t.includes('приложено')));assert.ok(check.warnings.some(t=>t.includes('прочерки')));
freeTest.free.items=[{kind:'table',rows:[['Сумма','___']]},{kind:'p',blockId:'sign',text:'___'}];
assert.ok(S.validate(db,c,d,freeTest).warnings.some(t=>t.includes('прочерки')));
freeTest.free.items=[{kind:'p',text:'Ручной текст без незаполненных полей.'},{kind:'p',blockId:'sign',text:'___'}];
check=S.validate(db,c,d,freeTest);assert.ok(!check.warnings.some(t=>t.startsWith('В тексте остались')));assert.equal(check.ready,false);
freeTest.free.items=[{kind:'p',text:' '}];assert.equal(S.validate(db,c,d,freeTest).ok,false);
// Older saved free documents have no snapshot: honest manual-review status.
const legacy=S.newStatement('statement');legacy.status='ready';legacy.free={items:[{kind:'p',text:'Старый свободный текст'}]};d.statements.push(legacy);
S.migrate(db);
assert.equal(S.findStatement(d,legacy.id).status,'draft');
assert.ok(S.validate(db,c,d,S.findStatement(d,legacy.id)).warnings.some(t=>t.includes('ранее сохранённого')));
S.save(db);w.eval(fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8'));
const $=s=>w.document.querySelector(s),settle=()=>new Promise(r=>setTimeout(r,30));
async function click(s){assert.ok($(s),'Missing control: '+s);$(s).click();await settle();}
async function go(hash){w.location.hash=hash;await settle();}
const route='#/builder/'+c.id+'/'+d.id+'/'+generated.id;
await settle();assert.equal($('.document-actions .pri').getAttribute('href'),route);assert.equal($('.constructor-link').getAttribute('href'),route);
await click('.document-actions .pri');assert.equal(w.location.hash,route);
await go('#/builder/'+c.id+'/'+d.id);assert.ok($('#paper').textContent.includes('Заявленное основание: Неравноценное'));
// Explicit links still allow opening an older or manually edited document.
await go('#/builder/'+c.id+'/'+d.id+'/'+initial.id);assert.ok(!$('#paper').textContent.includes('Заявленное основание:'));
await go('#/');assert.equal($('.constructor-link').getAttribute('href'),route);
// Use the actual warning control, not a direct jump to the destination.
await go('#/guide/'+c.id+'/'+d.id);await click('[data-guide="step"][data-step="5"]');
const issue=[...w.document.querySelectorAll('.review-warning')].find(e=>e.textContent.includes('Добавьте приложение: Решение'));
assert.ok(issue);issue.querySelector('button').click();await settle();assert.ok($('#valuation-evidence [data-guide="import-valuation"]'));
assert.equal($('.guide-steps [aria-current="step"]').dataset.step,'2');
// Download stays available for drafts, but always displays findings and never marks ready.
let downloads=0;w.ZDoc.download=()=>{downloads++;};
await go(route);await click('[data-act="export-docx"]');assert.match($('#dialog-title').parentElement.textContent,/Пустые поля|Не заполнено/);assert.equal(downloads,0);await click('#confirm-yes');assert.equal(downloads,1);
await click('[data-act="toggle-free"]');await click('[data-act="modal-close"]');
assert.ok(!$('#check').textContent.includes('Всё заполнено'));assert.match($('#check').textContent,/Свободная правка/);
await click('[data-act="export-docx"]');assert.ok($('#confirm-yes'));assert.equal(downloads,1);await click('#confirm-yes');assert.equal(downloads,2);
const saved=JSON.parse(w.localStorage.getItem(S.KEY));assert.equal(saved.cases[0].deals[0].statements.find(s=>s.id===generated.id).status,'draft');
assert.deepEqual(errors,[]);dom.window.close();console.log('ok audit 1–4: exact document, free/draft export validation, valuation correction route, consistent titles');
