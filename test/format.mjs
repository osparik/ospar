// All text and pictures below are synthetic. No uploaded documents or real signatures.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
globalThis.DOMParser = DOMParser;
for (const f of ['data','import','format','store','doc']) new Function(fs.readFileSync(new URL('../src/'+f+'.js',import.meta.url),'utf8'))();
const F=globalThis.ZFormat, I=globalThis.ZImport, X=globalThis.ZDoc;
let checks=0;
function test(name, fn) { fn(); checks++; console.log('  ok  '+name); }
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A='http://schemas.openxmlformats.org/drawingml/2006/main';
const WP='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const REL='http://schemas.openxmlformats.org/package/2006/relationships';
// A one-pixel PNG, deliberately not a depiction of a signature.
const pixel=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64'));
const styles=`<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"/><w:style w:type="paragraph" w:styleId="Parent"><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="24"/></w:rPr><w:pPr><w:ind w:firstLine="567"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Body"><w:basedOn w:val="Parent"/><w:pPr><w:jc w:val="both"/></w:pPr></w:style></w:styles>`;
const drawing=`<w:r><w:drawing><wp:anchor><wp:extent cx="914400" cy="457200"/><a:graphic><a:graphicData><a:blip r:embed="img1"/></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
function fixture({image=true,bodyFont='',second=false,external=false,manager=true}={}) {
  const xml=`<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:a="${A}" xmlns:wp="${WP}"><w:body>
<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>Арбитражный суд города Примера</w:t></w:r></w:p>
<w:p><w:r><w:t>Дело № А00-100/2026</w:t></w:r></w:p>
<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/></w:rPr><w:t>ЗАЯВЛЕНИЕ</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Body"/></w:pPr><w:r>${bodyFont?`<w:rPr><w:rFonts w:ascii="${bodyFont}"/><w:sz w:val="20"/></w:rPr>`:''}<w:t>${'Вымышленный текст для проверки оформления документа. '.repeat(12)}</w:t></w:r></w:p>
${manager?'<w:p><w:r><w:t>Финансовым управляющим утвержден Тестовый Первый Управляющий (ИНН 000000000000)</w:t></w:r></w:p>':''}
<w:p>${image?drawing:''}${second?drawing.replace('img1','img2'):''}<w:r><w:t>Подпись</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11907" w:h="16839"/><w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="1701"/></w:sectPr>
</w:body></w:document>`;
  return X.zip([{name:'word/document.xml',data:xml},{name:'word/styles.xml',data:styles},
    {name:'word/theme/theme1.xml',data:`<a:theme xmlns:a="${A}"><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:theme>`},
    {name:'word/_rels/document.xml.rels',data:`<Relationships xmlns="${REL}"><Relationship Id="img1" Type="${R}/image" Target="${external?'https://invalid.example/image.png':'media/one.png'}" ${external?'TargetMode="External"':''}/><Relationship Id="img2" Type="${R}/image" Target="media/two.png"/></Relationships>`},
    {name:'word/media/one.png',data:pixel},{name:'word/media/two.png',data:Uint8Array.from([...pixel,0])}]);
}
const imported=await F.read(fixture());
test('format inherits paragraph styles and direct run formatting',()=>{ assert.equal(imported.format.roles.body.font,'Arial');assert.equal(imported.format.roles.body.size,12);assert.equal(imported.format.roles.body.firstLine,567);assert.equal(imported.format.roles.body.line,276);assert.equal(imported.format.roles.body.after,120); });
test('theme font is resolved for heading and direct size preserved',()=>{assert.equal(imported.format.roles.title.font,'Calibri');assert.equal(imported.format.roles.title.size,13);assert.equal(imported.format.roles.title.bold,true);});
test('page margins follow the source',()=>assert.deepEqual(imported.format.page,{w:11907,h:16839,top:567,right:567,bottom:567,left:1701}));
test('no source text, filename, or manager details in extracted style',()=>{const json=JSON.stringify(imported);assert.ok(!json.includes('Тестовый'));assert.ok(!json.includes('Вымышленный'));assert.ok(!json.includes('А00-100'));assert.ok(!json.includes('one.png'));});
test('image bytes and dimensions are preserved',()=>{assert.equal(imported.images.length,1);assert.equal(imported.images[0].width,914400);assert.equal(imported.images[0].height,457200);assert.deepEqual(Buffer.from(imported.images[0].dataUrl.split(',')[1],'base64'),Buffer.from(pixel));});
const explicit=await F.read(fixture({bodyFont:'Courier New'}));
test('different uploaded font overrides inherited font',()=>{assert.equal(explicit.format.roles.body.font,'Courier New');assert.equal(explicit.format.roles.body.size,10);});
const blank=await F.read(fixture({image:false})), external=await F.read(fixture({external:true})), multi=await F.read(fixture({second:true}));
test('no image in source means no signature',()=>assert.equal(blank.images.length,0));
test('external image relationships never loaded',()=>assert.equal(external.images.length,0));
test('multiple pictures require explicit selection',()=>{assert.equal(multi.images.length,2);assert.match(F.importHtml(multi,'Первый'),/value="-1" selected/);});
const c1={managerName:'Первый Управляющий'}, c2={managerName:'Второй Управляющий'};
F.attach(c1,imported,0,c1.managerName);F.attach(c2,explicit,0,c2.managerName);
const f1=F.presentation(c1,{}), f2=F.presentation(c2,{});
test('cases keep independent formatting and signatures',()=>{assert.equal(f1.roles.body.font,'Arial');assert.equal(f2.roles.body.font,'Courier New');assert.ok(f1.signature);assert.ok(f2.signature);});
c1.managerName='Другой Управляющий';
test('changing the manager disables the former signature',()=>assert.equal(F.presentation(c1,{}).signature,null));
c1.managerName='Первый Управляющий';
F.attach(c1,blank,-1,c1.managerName);
test('import without signature clears earlier signature',()=>assert.equal(F.presentation(c1,{}).signature,null));
F.attach(c1,imported,0,'');
test('unknown source manager cannot inherit case or profile signature',()=>assert.equal(F.presentation(c1,{name:'Первый Управляющий'}).signature,null));
F.attach(c1,imported,0,c1.managerName);
const f=F.presentation(c1,{});
const paras=[{kind:'p',text:'Тестовый итоговый текст',blockId:'deal_info',align:'justify'},{kind:'p',text:'_________________ / Первый Управляющий /',blockId:'sign',align:'left'}];
const bytes=X.docxBytes(paras,'Synthetic output',f);
const readXml=async(name)=>new TextDecoder().decode(await I.inflate(I.findEntry(bytes,name)));
const output=await readXml('word/document.xml'),rels=await readXml('word/_rels/document.xml.rels');
test('DOCX has source font, size, spacing, indents, margins',()=>{for(const value of ['w:ascii="Arial"','w:val="24"','w:after="120"','w:line="276"','w:firstLine="567"','w:top="567"'])assert.ok(output.includes(value),value);});
test('DOCX embeds selected image and internal relationship',()=>{assert.match(output,/r:embed="rIdSignature"/);assert.match(output,/cx="914400" cy="457200"/);assert.match(rels,/Target="media\/signature.png"/);assert.deepEqual(Buffer.from(I.findEntry(bytes,'word/media/signature.png').data),Buffer.from(pixel));});
test('source without page numbers does not acquire them',()=>assert.ok(!output.includes('footerReference')));
const parsed=new DOMParser().parseFromString(output,'application/xml');
test('generated XML has all drawing namespaces',()=>{assert.equal(parsed.getElementsByTagNameNS(A,'blip').length,1);assert.equal(parsed.getElementsByTagNameNS(WP,'extent').length,1);});
const withoutSign=X.docxBytes(paras.slice(0,1),'No signature block',f);
test('disabling signature block removes image from DOCX',()=>assert.equal(I.findEntry(withoutSign,'word/media/signature.png'),null));
test('preview uses same font, size, signature geometry',()=>{const p=F.paragraphHtml(paras[0],f,'test');assert.match(p,/Arial/);assert.match(p,/font-size:12pt/);const sign=F.paragraphHtml(paras[1],f,F.esc(paras[1].text));assert.match(sign,/<img/);assert.match(sign,/width:72pt;height:36pt/);});
test('unsafe style and image values from backups are rejected',()=>{assert.equal(F.cleanImage({dataUrl:'data:image/svg+xml;base64,AAAA'}),null);const bad=structuredClone(imported.format);bad.roles.body.font="x';background:url(https://invalid.example)";assert.equal(F.normalize(bad).roles.body.font,'Times New Roman');});
test('edited signature name cannot receive a former manager facsimile',()=>assert.equal(F.signatureFor({...paras[1],text:'_________________ / Другой Управляющий /'},f),null));
test('free edit alignment and bold take priority over source',()=>{const s=F.style({blockId:'title',freeStyle:true,align:'left',bold:false},f);assert.equal(s.align,'left');assert.equal(s.bold,false);});
const row={kind:'p',blockId:'sign',align:'left',text:'Финансовый управляющий должника Тестового\t_________________\tПервый Управляющий'};
const rowBytes=X.docxBytes([row],'Synthetic signature row',f);
const rowXml=new TextDecoder().decode(await I.inflate(I.findEntry(rowBytes,'word/document.xml')));
const rowDoc=new DOMParser().parseFromString(rowXml,'application/xml');
test('signature DOCX keeps role, centred image and manager in one borderless row',()=>{
 const cells=[...rowDoc.getElementsByTagNameNS(W,'tc')];assert.equal(cells.length,3);assert.match(cells[0].textContent,/Финансовый управляющий должника/);assert.equal(cells[1].getElementsByTagNameNS(A,'blip').length,1);assert.match(cells[2].textContent,/Первый Управляющий/);
 assert.deepEqual(cells.map(c=>c.getElementsByTagNameNS(W,'jc')[0].getAttribute('w:val')),['left','center','right']);
 const widths=[...rowDoc.getElementsByTagNameNS(W,'gridCol')].map(e=>Number(e.getAttribute('w:w')));assert.equal(widths[0],widths[2]);assert.equal(widths.reduce((a,b)=>a+b),f.page.w-f.page.left-f.page.right);assert.match(rowXml,/w:cantSplit/);assert.match(rowXml,/w:top w:val="nil"/);
});
test('signature preview has the same three aligned columns and retains typography',()=>{
 const html=F.paragraphHtml(row,f,F.esc(row.text));assert.match(html,/grid-template-columns:40% 20% 40%/);assert.match(html,/data-signature-part="role"/);assert.match(html,/data-signature-part="image"[^>]*text-align:center[^>]*><img/);assert.match(html,/data-signature-part="name"[^>]*text-align:right/);assert.match(html,/font-family/);
});
test('signature row has no image for a different manager or absent facsimile',()=>{
 for(const format of [null,{...f,signatureOwner:'Другой Управляющий'}]){assert.ok(!F.paragraphHtml(row,format,F.esc(row.text)).includes('<img'));assert.equal(I.findEntry(X.docxBytes([row],'No signature',format),'word/media/signature.png'),null);}
});
test('default signature template places the debtor role before the image and manager',()=>{const template=ZData.BLOCKS.find(b=>b.id==='sign').template;assert.match(template,/MANAGER_TITLE}}\t_+\t{{MANAGER_NAME/);});
test('wide facsimile fits the middle column without changing its aspect ratio',()=>{const wide={...f.signature,width:3000000,height:1000000};const fitted=F.fitSignature(wide,1000000);assert.equal(fitted.width,1000000);assert.ok(Math.abs(fitted.height-333333)<=1);const html=F.paragraphHtml(row,{...f,signature:wide},F.esc(row.text));assert.ok(!html.includes('width:'+wide.width/12700+'pt'));});
// The fixture is optional for local UI smoke tests and is never written unless explicitly requested.
if(process.env.OSPAR_UI_FIXTURE) fs.writeFileSync(process.env.OSPAR_UI_FIXTURE,fixture());
console.log(`Проверок оформления: ${checks}, успешно: ${checks}`);
