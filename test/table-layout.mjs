import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
for(const name of ['data','format','doc'])new Function(fs.readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8'))();
const X=globalThis.ZDoc,F=globalThis.ZFormat;
const table={kind:'table',head:['Кредитор','Обязательство','Сумма','Просрочка с','Просрочено','Дата сведений','РТК','Источник'],widths:[14,18,12,12,12,12,10,10],align:['left','left','right','left','right','left','left','left'],rows:Array.from({length:4},(_,i)=>['Тестовый кредитор с длинным названием', '123456789012345678901234567890; возникло 01.01.2025', 'не установлено','не установлена','1 234 567,89','не указана','Статус РТК не установлен','ОКБ стр. '+(i+1)])};
const dom=new JSDOM('<!doctype html><html><body></body></html>');
for(const left of [850,1701,2200]){
 const format=F.normalize({version:1});format.page.left=left;
 const xml=X.documentXml([table],format);
 const parsed=new dom.window.DOMParser().parseFromString(xml,'application/xml');
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const grid=[...parsed.getElementsByTagNameNS(W,'gridCol')].map(e=>+e.getAttribute('w:w'));
 assert.equal(grid.reduce((a,b)=>a+b,0),format.page.w-format.page.left-format.page.right);
 assert.match(xml,/<w:tblLayout w:type="fixed"\/>/);assert.match(xml,/<w:tblHeader\/>/);
 assert.ok(table.rows[0].every(text=>parsed.documentElement.textContent.includes(text)));
 dom.window.document.body.innerHTML=X.tableHtml(table,format);
 const cols=[...dom.window.document.querySelectorAll('col')];assert.equal(cols.length,8);assert.equal(cols.reduce((n,col)=>n+parseFloat(col.style.width),0),100);
 const sheets=X.buildSheets([table],{document:dom.window.document,format});assert.match(sheets,/<colgroup>/);assert.equal((sheets.match(/<col style=/g)||[]).length,8);
}
// Saved tables from older releases without explicit column widths still fit exactly.
const legacy={...table};delete legacy.widths;
assert.equal((X.tableHtml(legacy).match(/width:12.5%/g)||[]).length,8);
const css=fs.readFileSync(new URL('../src/app.html',import.meta.url),'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
dom.window.document.head.innerHTML='<style>'+css+'</style>';
dom.window.document.body.innerHTML='<div class="paper">'+X.tableHtml(table)+'</div>';
const style=dom.window.getComputedStyle(dom.window.document.querySelector('table'));assert.equal(style.tableLayout,'fixed');
const cellStyle=dom.window.getComputedStyle(dom.window.document.querySelector('th'));assert.equal(cellStyle.whiteSpace,'normal');assert.equal(cellStyle.overflowWrap,'anywhere');
if(process.env.OSPAR_TABLE_FIXTURE){
 fs.mkdirSync(process.env.OSPAR_TABLE_FIXTURE+'/.openai',{recursive:true});
 fs.writeFileSync(process.env.OSPAR_TABLE_FIXTURE+'/.openai/hosting.json',JSON.stringify({static:{directory:'dist'}}));
 fs.mkdirSync(process.env.OSPAR_TABLE_FIXTURE+'/dist',{recursive:true});
 const f=F.normalize({version:1}),paper=width=>'<div class="paper" style="'+F.pageCss(f)+'width:'+width+'px;min-height:0">'+X.tableHtml(table,f)+'</div>';
 fs.writeFileSync(process.env.OSPAR_TABLE_FIXTURE+'/dist/index.html','<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Проверка ширины таблицы</title><style>'+css+'</style><h1>Вымышленные данные — проверка таблицы</h1><h2>Лист шириной 635 px</h2>'+paper(635)+'<h2>Узкий лист 400 px</h2>'+paper(400)+'<h2>Печатный лист</h2>'+X.buildSheets([table],{document:dom.window.document,format:f}));
}
dom.window.close();console.log('ok table layout: 8 columns, long text, saved tables, page margins, HTML/print grid and fixed DOCX width');
