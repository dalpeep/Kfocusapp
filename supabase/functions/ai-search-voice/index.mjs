import {Buffer} from 'node:buffer';
import {createHmac} from 'node:crypto';
import {proxyProof,visitorCookie} from './identity.mjs';
const MAX=650000, PROJECT='https://ydrxuqmjzayejlnjzzew.supabase.co';
const HEADERS={'cache-control':'no-store','x-content-type-options':'nosniff'};
const send=(data,status=200)=>Response.json(data,{status,headers:HEADERS});
async function bodyText(request,max){
 if(Number(request.headers.get('content-length'))>max)return null;
 const reader=request.body?.getReader(); if(!reader)return '';
 const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();return null;}chunks.push(value);}
 return Buffer.concat(chunks).toString('utf8');
}
export function parseWave(value){
 if(typeof value!=='string'||value.length>640060||!/^[A-Za-z0-9+/]+={0,2}$/.test(value)||value.length%4)return null;
 const b=Buffer.from(value,'base64');
 if(b.length<44+3200||b.length>44+480000||b.toString('base64')!==value)return null;
 if(b.toString('ascii',0,4)!=='RIFF'||b.readUInt32LE(4)!==b.length-8||b.toString('ascii',8,16)!=='WAVEfmt '||
 b.readUInt32LE(16)!==16||b.readUInt16LE(20)!==1||b.readUInt16LE(22)!==1||b.readUInt32LE(24)!==16000||
 b.readUInt32LE(28)!==32000||b.readUInt16LE(32)!==2||b.readUInt16LE(34)!==16||b.toString('ascii',36,40)!=='data'||
 b.readUInt32LE(40)!==b.length-44||(b.length-44)%2)return null;
 return b;
}
export function createVoiceHandler({env,fetcher=fetch,clock=Date.now}){
 const get=name=>env.get(name);
 const project=get('SUPABASE_URL')?.replace(/\/$/,'');
 const secret=JSON.parse(get('SUPABASE_SECRET_KEYS')||'{}').default;
 const bridge=get('AI_GATEWAY_BRIDGE_KEY'),visitorKey=get('AI_GATEWAY_VISITOR_KEY'),quota=get('AI_GATEWAY_QUOTA_KEY'),apiKey=get('AI_GATEWAY_OPENAI_API_KEY');
 if(project!==PROJECT||!secret||![bridge,visitorKey,quota].every(k=>k&&k.length>=32))return ()=>send({error:'disabled'},503);
 const proof=proxyProof(bridge,clock),visitor=visitorCookie(visitorKey,clock);
 const hash=(encoding,...fields)=>createHmac('sha256',quota).update(JSON.stringify(fields)).digest(encoding);
 const rpc=async(name,payload)=>{
  const r=await fetcher(project+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{apikey:secret,'content-type':'application/json'},body:JSON.stringify(payload)});
  if(!r.ok){const e=await r.json().catch(()=>({}));throw Object.assign(new Error('rpc'),{status:[400,409,429,503].includes(r.status)?r.status:503,code:['disabled','duplicate','rate_limit','budget'].includes(e.message)?e.message:'unavailable'});}
  return r.json();
 };
 return async request=>{
  try{
   const origin=request.headers.get('origin')||'',path=new URL(request.url).pathname.replace(/^\/(?:functions\/v1\/)?ai-search-voice(?=\/)/,'');
   if(!['https://daltownmap.com','https://www.daltownmap.com'].includes(origin)||!['/config','/admin','/transcribe'].includes(path))return send({error:'route'},403);
   if(!(path==='/config'?request.method==='GET':path==='/admin'?['GET','PUT'].includes(request.method):request.method==='POST'))return send({error:'method'},405);
   const raw=await bodyText(request,path==='/transcribe'?MAX:1024);if(raw===null)return send({error:'size'},413);
   const cookie=request.headers.get('cookie')||'';
   const attestation=Object.fromEntries(['ipHash','timestamp','nonce','signature'].map(k=>[k,request.headers.get('x-dtm-proxy-'+k.toLowerCase())]));
   if(!proof.verify(attestation,{method:request.method,path:'voice'+path,origin,body:raw,cookie}))return send({error:'bridge'},403);
   if(path==='/config'){
    const config=await rpc('ai_voice_config_v1',{new_enabled:null});
    return send({enabled:config.enabled===true&&config.master===true&&!!apiKey});
   }
   if(path==='/admin'){
    const authorization=request.headers.get('authorization');
    if(!authorization||authorization.length>4096)return send({error:'session'},401);
    const admin=await fetcher(project+'/functions/v1/ai-gateway/admin',{headers:{authorization,origin},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!admin.ok)return send({error:admin.status===401?'session':admin.status===403?'forbidden':'unavailable'},[401,403].includes(admin.status)?admin.status:503);
    const info=await admin.json();
    if(typeof info.enabled!=='boolean')return send({error:'unavailable'},503);
    let enabled=null;
    if(request.method==='PUT'){
     const data=JSON.parse(raw);
     if(Object.keys(data).length!==1||typeof data.enabled!=='boolean')return send({error:'input'},400);
     if(data.enabled&&!apiKey)return send({error:'provider_unavailable'},503);
     enabled=data.enabled;
    }
    return send({...await rpc('ai_voice_config_v1',{new_enabled:enabled}),providerReady:!!apiKey});
   }
   const config=await rpc('ai_voice_config_v1',{new_enabled:null});
   if(config.enabled!==true||config.master!==true||!apiKey)return send({error:'disabled'},503);
   const id=visitor.read(cookie);
   if(!id)return send({error:'visitor_required'},403);
   const data=JSON.parse(raw);
   if(!['ko','en'].includes(data.language)||typeof data.request_id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data.request_id))return send({error:'input'},400);
   const wave=parseWave(data.audio);if(!wave)return send({error:'audio'},400);
   const reservation=await rpc('ai_voice_reserve_v1',{p_digest:hash('hex','voice-request',id,data.request_id.toLowerCase()),p_visitor:hash('base64url','voice-visitor',id),p_ip:attestation.ipHash});
   if(reservation.allowed!==true)return send({error:'unavailable'},503);
   const form=new FormData();
   form.set('file',new Blob([wave],{type:'audio/wav'}),'search.wav');form.set('model','gpt-4o-mini-transcribe');form.set('language',data.language);form.set('response_format','json');
   const response=await fetcher('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{authorization:'Bearer '+apiKey},body:form,redirect:'error',signal:AbortSignal.timeout(12000)});
   if(!response.ok)return send({error:'provider_unavailable'},503);
   const answer=await response.json();
   const text=typeof answer.text==='string'?answer.text.trim().slice(0,256):'';
   return send({text});
  }catch(e){return send({error:e.code||'unavailable'},e.status||503);}
 };
}
if(typeof Deno!=='undefined')Deno.serve(createVoiceHandler({env:Deno.env}));
