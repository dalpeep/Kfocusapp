import {proxyProof} from '../../ai-gateway/anonymous-identity.mjs';
const PROJECT='https://ydrxuqmjzayejlnjzzew.supabase.co';
const SITE='e2667e40-0999-42a3-892b-2b2edff61434';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','content-type':'application/json'};
const deny=(error,status)=>Response.json({error},{status,headers});
export function voiceRelay({env,fetcher=fetch}){
 return async(request,context)=>{
  const url=new URL(request.url),path=url.pathname.replace(/^\/ai-search\/voice/,'');
  if(context.site?.id!==SITE||!['https://daltownmap.com','https://www.daltownmap.com'].includes(url.origin)||env.SUPABASE_URL?.replace(/\/$/,'')!==PROJECT||!env.AI_GATEWAY_BRIDGE_KEY)return deny('disabled',503);
  if(!['/config','/admin','/transcribe'].includes(path))return deny('route',404);
  if(!(path==='/config'?request.method==='GET':path==='/admin'?['GET','PUT'].includes(request.method):request.method==='POST'))return deny('method',405);
  if(request.method!=='GET'&&(request.headers.get('origin')!==url.origin||!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')))return deny('origin',403);
  try{
   const max=path==='/transcribe'?650000:1024;
   if(Number(request.headers.get('content-length'))>max)return deny('size',413);
   let body='';
   const reader=request.body?.getReader();
   if(reader){const bytes=new Uint8Array(max);let size=0;for(;;){const {done,value}=await reader.read();if(done)break;if(size+value.length>max){await reader.cancel();return deny('size',413);}bytes.set(value,size);size+=value.length;}body=new TextDecoder().decode(bytes.subarray(0,size));}
   const cookie=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('__Host-dtm-ai-visitor=')).join('; ');
   if(cookie.length>512)return deny('size',413);
   const proof=proxyProof(env.AI_GATEWAY_BRIDGE_KEY).build({ip:context.ip,method:request.method,path:'voice'+path,origin:url.origin,body,cookie});
   const auth=request.headers.get('authorization');
   const response=await fetcher(PROJECT+'/functions/v1/ai-search-voice'+path,{method:request.method,body:request.method==='GET'?undefined:body,redirect:'error',signal:AbortSignal.timeout(26000),headers:{origin:url.origin,cookie,'content-type':'application/json',...(path==='/admin'&&auth?{authorization:auth}:{}),...Object.fromEntries(Object.entries(proof).map(([k,v])=>['x-dtm-proxy-'+k.toLowerCase(),v]))}});
   if(!response.headers.get('content-type')?.includes('application/json'))return deny('unavailable',503);
   return new Response(response.body,{status:response.status,headers});
  }catch{return deny('unavailable',503);}
 };
}
export const config={path:['/ai-search/voice/config','/ai-search/voice/admin','/ai-search/voice/transcribe']};
export default (request,context)=>voiceRelay({env:{SUPABASE_URL:Netlify.env.get('SUPABASE_URL'),AI_GATEWAY_BRIDGE_KEY:Netlify.env.get('AI_GATEWAY_BRIDGE_KEY')}})(request,context);
