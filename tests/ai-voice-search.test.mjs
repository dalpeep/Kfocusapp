import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeWave,attachVoiceSearch} from '../ai-search/voice.mjs';
import {createVoiceHandler,parseWave} from '../supabase/functions/ai-search-voice/index.mjs';
import {proxyProof,visitorCookie} from '../supabase/functions/ai-search-voice/identity.mjs';
const url='https://ydrxuqmjzayejlnjzzew.supabase.co',origin='https://daltownmap.com',key='x'.repeat(40);
const audio=Buffer.from(encodeWave(new Float32Array(16000).fill(.2))).toString('base64');
const cookie=visitorCookie(key).issue().split(';')[0];
const env={get:k=>({SUPABASE_URL:url,SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_secret_test'}),AI_GATEWAY_BRIDGE_KEY:key,AI_GATEWAY_VISITOR_KEY:key,AI_GATEWAY_QUOTA_KEY:key,AI_GATEWAY_OPENAI_API_KEY:'test'})[k]};
const payload={audio,language:'ko',request_id:'a4aa4f38-2a68-4ef5-9a89-7bc792893b20'};
function request(path,{data,method=data?'POST':'GET',withCookie=true,valid=true,authorization}={}){
 const body=data?JSON.stringify(data):'',c=withCookie?cookie:'';
 const proof=proxyProof(key).build({ip:'192.0.2.1',method,path:'voice'+path,origin,body,cookie:c});
 return new Request(url+'/functions/v1/ai-search-voice'+path,{method,body:method==='GET'?undefined:body,headers:{origin,cookie:c,...(authorization?{authorization}:{}),...Object.fromEntries(Object.entries(proof).map(([k,v])=>['x-dtm-proxy-'+k.toLowerCase(),valid?v:'invalid']))}});
}
function fixture({enabled=true,master=true,admin=200,reserve=200}={}){
 let called=0,writes=0,reserved=0;
 const handler=createVoiceHandler({env,fetcher:async(u,opts)=>{
  if(u.endsWith('ai_voice_config_v1')){const data=JSON.parse(opts.body);if(typeof data.new_enabled==='boolean'){writes++;enabled=data.new_enabled;}return Response.json({enabled,master});}
  if(u.endsWith('ai-gateway/admin'))return Response.json({enabled:master},{status:admin});
  if(u.endsWith('ai_voice_reserve_v1')){reserved++;return Response.json(reserve===200?{allowed:true}:{message:'budget'},{status:reserve});}
  if(u==='https://api.openai.com/v1/audio/transcriptions'){called++;assert.equal(opts.body.get('model'),'gpt-4o-mini-transcribe');assert.equal(opts.body.get('file').size,32044);return Response.json({text:'오늘 쿠폰'});}
  throw Error('unexpected');
 }});
 return {handler,counts:()=>({called,writes,reserved})};
}
test('canonical WAV encoding and strict 15s limit',()=>{assert.equal(parseWave(audio).length,32044);assert.equal(encodeWave(new Float32Array(300000)).length,480044);assert.equal(parseWave('not-a-wave'),null);const bad=Buffer.from(audio,'base64');bad.writeUInt32LE(8000,24);assert.equal(parseWave(bad.toString('base64')),null);});
test('OFF rejects before provider and reservation',async()=>{const f=fixture({enabled:false});const r=await f.handler(request('/transcribe',{data:payload}));assert.equal(r.status,503);assert.deepEqual(f.counts(),{called:0,writes:0,reserved:0});});
test('master OFF also blocks audio and public config',async()=>{const f=fixture({master:false});assert.deepEqual(await (await f.handler(request('/config'))).json(),{enabled:false});assert.equal((await f.handler(request('/transcribe',{data:payload}))).status,503);assert.equal(f.counts().called,0);});
test('missing visitor and invalid bridge blocked',async()=>{const f=fixture();assert.equal((await f.handler(request('/transcribe',{data:payload,withCookie:false}))).status,403);assert.equal((await f.handler(request('/transcribe',{data:payload,valid:false}))).status,403);assert.equal(f.counts().called,0);});
test('quota rejection prevents provider cost',async()=>{const f=fixture({reserve:429});assert.equal((await f.handler(request('/transcribe',{data:payload}))).status,429);assert.equal(f.counts().called,0);});
test('validated voice sends canonical audio only after reserve',async()=>{const f=fixture();const r=await f.handler(request('/transcribe',{data:payload}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{text:'오늘 쿠폰'});assert.deepEqual(f.counts(),{called:1,writes:0,reserved:1});});
test('non-admin cannot toggle; authorized admin can',async()=>{const bad=fixture({admin:403});assert.equal((await bad.handler(request('/admin',{data:{enabled:false},method:'PUT',authorization:'Bearer fixture'}))).status,403);assert.equal(bad.counts().writes,0);
 const good=fixture();assert.equal((await good.handler(request('/admin',{data:{enabled:false},method:'PUT',authorization:'Bearer fixture'}))).status,200);assert.equal(good.counts().writes,1);assert.deepEqual(await (await good.handler(request('/config'))).json(),{enabled:false});});
test('UI hides mic and status while config OFF; text input unaffected',async()=>{
 const elements=[];const make=()=>({hidden:false,value:'typed',setAttribute(){},addEventListener(){},after(){}});
 const input=make(),form=make(),doc={createElement(){const e=make();elements.push(e);return e;},addEventListener(){}};
 const host={AudioContext:class{},navigator:{mediaDevices:{getUserMedia(){throw Error('should not start');}}},fetch:async()=>Response.json({enabled:false}),addEventListener(){},setInterval(){},clearTimeout(){}};
 attachVoiceSearch({input,form,getLanguage:()=> 'ko',host,doc});await new Promise(r=>setImmediate(r));assert.equal(elements[0].hidden,true);assert.equal(elements[1].hidden,true);assert.equal(input.value,'typed');
});
