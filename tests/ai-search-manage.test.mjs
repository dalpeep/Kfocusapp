import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('../ai-search/manage.js',import.meta.url),'utf8').replace(/^import .*;\n/,'');
function fixture({master=true,voice=false,providerReady=true,failVoice=false}={}){
  const e=new Map(),calls=[];
  const make=()=>({checked:false,disabled:false,value:'',textContent:'',dataset:{},events:{},addEventListener(n,f){this.events[n]=f;},replaceChildren(){},append(){},reportValidity(){return true;},get valueAsNumber(){return this.value===''?NaN:Number(this.value);}});
  const $=id=>{if(!e.has(id))e.set(id,make());return e.get(id);};
  $('admin').querySelectorAll=()=>[$('read')];
  let limit=30;
  const data=()=>({enabled:master,visitorDailyLimit:limit,day:'today',month:'month',daily:{calls:0,input:0,output:0,charged:0,held:0},monthly:{calls:0,input:0,output:0,charged:0,held:0},limits:{daily:1000000,monthly:30000000}});
  const ctx={document:{getElementById:$,createElement:make},sessionConfig:async()=>({sessionKey:'x'}),sessionAuthorization:async()=>({authorization:'Bearer test'}),gatewayTarget:async()=>({url:'/gateway',headers:{}}),AbortSignal,fetch:async(url,options)=>{
    const body=options.body?JSON.parse(options.body):null;calls.push({url,method:options.method,body});
    if(url==='/gateway'){if(body&&typeof body.enabled==='boolean')master=body.enabled;if(body?.visitorDailyLimit)limit=body.visitorDailyLimit;return Response.json(data());}
    if(body&&failVoice)return Response.json({}, {status:503});if(body)voice=body.enabled;
    return Response.json({master,enabled:voice,providerReady});
  }};
  vm.runInNewContext(code,ctx);
  const submit=action=>$('admin').events.submit({preventDefault(){},submitter:{value:action}});
  const change=(id,value)=>{$(id).checked=value;$(id).events.change();};
  return {$,calls,submit,change};
}
test('read displays saved ON/OFF consistently and aligned labels',async()=>{
  const f=fixture();await f.submit('read');assert.equal(f.$('search-enabled').checked,true);assert.equal(f.$('master-state').textContent,'ON');assert.equal(f.$('voice-state').textContent,'OFF');assert.equal(f.$('save-settings').disabled,true);assert.equal(f.$('voice-enabled').disabled,false);
  const html=readFileSync(new URL('../ai-search/manage.html',import.meta.url),'utf8');assert.match(html,/\.setting-row input\[type="checkbox"\].*width:23px/);assert.match(html,/for="search-enabled"><input type="checkbox"/);
});
test('pending state is distinct and only voice is updated',async()=>{
  const f=fixture();await f.submit('read');f.change('voice-enabled',true);assert.match(f.$('pending-info').textContent,/변경 예정/);assert.equal(f.$('voice-state').textContent,'OFF');await f.submit('save');assert.equal(f.$('voice-state').textContent,'ON');assert.deepEqual(f.calls.filter(c=>c.method==='PUT'),[{url:'/ai-search/voice/admin',method:'PUT',body:{enabled:true}}]);assert.match(f.$('status').textContent,/저장 완료/);
});
test('master OFF turns both off and blocks voice selection',async()=>{
  const f=fixture({voice:true});await f.submit('read');f.change('search-enabled',false);assert.equal(f.$('voice-enabled').disabled,true);assert.equal(f.$('voice-enabled').checked,false);await f.submit('save');assert.equal(f.$('master-state').textContent,'OFF');assert.equal(f.$('voice-state').textContent,'OFF');
});
test('provider not ready is explicit',async()=>{const f=fixture({providerReady:false});await f.submit('read');assert.equal(f.$('voice-enabled').disabled,true);assert.match(f.$('voice-info').textContent,/사용할 수 없습니다/);});
test('partial save failure reads actual state and never claims success',async()=>{const f=fixture({master:false,failVoice:true});await f.submit('read');f.change('search-enabled',true);f.change('voice-enabled',true);await f.submit('save');assert.equal(f.$('master-state').textContent,'ON');assert.equal(f.$('voice-state').textContent,'OFF');assert.match(f.$('status').textContent,/일부 변경/);});
