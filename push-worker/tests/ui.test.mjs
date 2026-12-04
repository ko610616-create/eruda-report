import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import shared from '../notification.js';
import {mergeRules} from '../prepare-rules.mjs';

test('edited and custom previews, final confirmation, cancel, duplicate click and background notification agree',async()=>{
  const {window}=new JSDOM('<body></body>');
  Object.assign(globalThis,{document:window.document,Option:window.Option,ErudaPush:shared});
  const {broadcastUI}=await import('../../broadcast-ui.mjs');
  const sent=[],shown=[],dialogs=[];
  let consent=false;
  globalThis.confirm=text=>{dialogs.push(text);return consent};
  const F={collection:(_,name)=>name,doc:name=>({name}),query:a=>a,orderBy:a=>a,
    getDocsFromServer:async()=>({docs:[]}),serverTimestamp:()=>1,
    runTransaction:async(_,fn)=>fn({get:async()=>({exists:()=>false}),set:(ref,data)=>sent.push({ref,data})})};
  const ui=broadcastUI({F,db:{},test:true,config:()=>({broadcastsEnabled:false}),owner:()=> 'owner-id',
    esc:s=>s,toast:()=>{},sheet:html=>{const bg=document.createElement('div');bg.innerHTML=html;document.body.append(bg);return bg;}});
  let background;
  const scope={ErudaPush:shared,importScripts:()=>{},firebase:{initializeApp:()=>{},messaging:()=>({onBackgroundMessage:fn=>background=fn})},
    self:{addEventListener:()=>{},registration:{showNotification:(title,opt)=>shown.push({title,body:opt.body})}}};
  vm.runInNewContext(await readFile(new URL('../../firebase-messaging-sw.js',import.meta.url),'utf8'),scope);
  for(const preset of ['custom','band']){
    ui.compose();
    const q=s=>document.querySelector(s),select=q('select'),input=q('textarea'),send=q('#broadcastSend');
    select.value=preset;select.onchange();q('#testUid').value='test-parent';
    for(const invalid of ['　\n','😀'.repeat(151)]){input.value=invalid;input.oninput();assert.ok(send.disabled);}
    const body=preset+' 수정\n🥋';input.value=body;input.oninput();
    assert.equal(q('#broadcastPreview').textContent,body);
    const prior=sent.length;consent=false;await send.onclick();assert.equal(sent.length,prior);
    consent=true;await Promise.all([send.onclick(),send.onclick()]);
    assert.equal(sent.length,prior+1);const {ref,data}=sent.at(-1);
    assert.equal(ref.name,'pushBroadcastTests');assert.equal(data.ownerUid,'owner-id');
    assert.ok(dialogs.at(-1).endsWith(shared.title+'\n'+body));
    const payload={kind:'broadcast',title:shared.title,eventId:'fixture',message:data.message,preset:data.preset};
    background({data:payload});
    assert.deepEqual(shown.at(-1),{title:shared.title,body});assert.deepEqual(shared.notification(payload),shown.at(-1));
  }
  window.close();
});
test('deployment refuses overlapping allows and preserves unrelated rules',async()=>{
  const fragment=await readFile(new URL('../rules-fragment.txt',import.meta.url),'utf8');
  const base=p=>"rules_version='2';service cloud.firestore {match /databases/{database}/documents {"+p+"}}";
  assert.throws(()=>mergeRules(base('match /{path=**} {allow write: if request.auth != null;}'),fragment));
  const original='match /kids/{id} {allow read: if false;}';
  assert.ok(mergeRules(base(original),fragment).includes(original));
});
