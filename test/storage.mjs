import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {JSDOM,VirtualConsole} from 'jsdom';
const scripts=Object.fromEntries(['data','okb','accounts','import','format','store','guide','guide-ui','doc','app'].map(n=>[n,fs.readFileSync(new URL('../src/'+n+'.js',import.meta.url),'utf8')]));
let raw=null;
const storage={getItem:()=>raw,setItem:(_,v)=>{raw=v;}};
function store(){const ctx=vm.createContext({localStorage:storage,console});for(const n of ['data','store'])vm.runInContext(scripts[n],ctx);return ctx.ZStore;}
const one=store(),two=store();const a=one.load(),b=two.load();a.cases.push(one.newCase());assert.equal(one.save(a),true);assert.equal(two.save(b),false);assert.equal(two.saveError(),'conflict');assert.equal(JSON.parse(raw).cases.length,1);
const reloaded=two.load();reloaded.cases.push(two.newCase());assert.equal(two.save(reloaded),true);assert.equal(one.save(a),false);assert.equal(JSON.parse(raw).cases.length,2);
const third=store(),fresh=third.load();raw=null;assert.equal(third.save(fresh),false);assert.equal(raw,null);
console.log('ok storage: stale saves cannot overwrite updates or restore deleted data');
// Real application startup under an in-memory Web Locks implementation: one writer.
let owner=false;const locks={request:async(name,opts,callback)=>{if(owner)return callback(null);owner=true;try{return await callback({name});}finally{owner=false;}}};
const html=fs.readFileSync(new URL('../src/app.html',import.meta.url),'utf8');
const doms=[];let shared=null;const errors=[];
function tab(){const vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!/Could not parse CSS/.test(e.message))errors.push(e.message);});const dom=new JSDOM(html,{url:'https://osparik.example/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});const w=dom.window;w.scrollTo=()=>{};w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.structuredClone=structuredClone;Object.defineProperty(w.navigator,'locks',{value:locks});Object.defineProperty(w,'localStorage',{value:{getItem:()=>shared,setItem:(_,v)=>{shared=v;}}});doms.push(dom);for(const n of Object.keys(scripts))w.eval(scripts[n]);return w;}
const settle=()=>new Promise(r=>setTimeout(r,30));
const first=tab();await settle();assert.equal(first.document.getElementById('storage-notice'),null);
first.document.querySelector('[data-act="start-statement"]').click();await settle();assert.ok(first.document.querySelector('#create-submit'));first.document.querySelector('#create-case').value='new';first.document.querySelector('#create-case').dispatchEvent(new first.Event('change',{bubbles:true}));first.document.querySelector('#create-name').value='Тестовое дело вкладки';first.document.querySelector('#create-submit').click();await settle();assert.equal(JSON.parse(shared).cases.length,1);
const second=tab();await settle();assert.match(second.document.getElementById('storage-notice').textContent,/другой вкладке/);assert.equal(second.document.querySelector('.app-shell').inert,true);
const before=shared;second.dispatchEvent(new second.Event('beforeunload'));assert.equal(shared,before);
first.dispatchEvent(new first.Event('pagehide'));await settle();assert.equal(owner,false);
const resumed=tab();await settle();assert.equal(resumed.document.getElementById('storage-notice'),null);assert.equal(owner,true);
// A legacy tab or external writer must also disable the active editor.
shared=JSON.stringify({...JSON.parse(shared),externalChange:'test'});resumed.dispatchEvent(new resumed.StorageEvent('storage',{key:'osparik-db',newValue:shared}));assert.match(resumed.document.getElementById('storage-notice').textContent,/изменены/);const changed=shared;resumed.dispatchEvent(new resumed.Event('beforeunload'));assert.equal(shared,changed);
resumed.dispatchEvent(new resumed.Event('pagehide'));await settle();
assert.deepEqual(errors,[]);for(const dom of doms)dom.window.close();
console.log('ok storage UI: second tab is blocked, closing it does not save, lock transfers after owner closes');
