import {proxyProof} from '../../ai-gateway/anonymous-identity.mjs';
const productionUrl='https://ydrxuqmjzayejlnjzzew.supabase.co';
const production=new Set(['https://daltownmap.com','https://www.daltownmap.com']);
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'};
const deny=(error,status)=>Response.json({error},{status,headers});

async function boundedText(request) {
  if (Number(request.headers.get('content-length'))>4096) return null;
  const reader=request.body?.getReader();
  const bytes=new Uint8Array(4096);
  let size=0;
  while (reader) {
    const {done,value}=await reader.read();
    if (done) break;
    if (size+value.length>bytes.length) { await reader.cancel(); return null; }
    bytes.set(value,size);
    size+=value.length;
  }
  return new TextDecoder().decode(bytes.subarray(0,size));
}

export function visitorRelay({env,fetcher=fetch}={}) {
  return async (request,context)=>{
    const url=new URL(request.url);
    const path={'/ai-search/visitor/visit':'/visit','/ai-search/visitor/search':'/search'}[url.pathname];
    const project=context.site?.id==='e2667e40-0999-42a3-892b-2b2edff61434' && production.has(url.origin)?productionUrl:null;
    if (url.pathname==='/ai-search/visitor/admin') {
      if (!project || env.SUPABASE_URL?.replace(/\/$/,'')!==project) return deny('disabled',503);
      const authorization=request.headers.get('authorization');
      if (!authorization || authorization.length>4096) return deny('session',401);
      if (!['GET','PUT'].includes(request.method) ||
          (request.method==='PUT' && request.headers.get('origin')!==url.origin)) return deny('origin_or_method',403);
      try {
        const body=request.method==='PUT'?await boundedText(request):undefined;
        if (body===null) return deny('size',413);
        const result=await fetcher(project+'/functions/v1/ai-gateway/admin',{
          method:request.method,body,redirect:'error',signal:AbortSignal.timeout(10000),
          headers:{authorization,origin:url.origin,'content-type':'application/json'}
        });
        if (!result.headers.get('content-type')?.includes('application/json')) return deny('unavailable',503);
        return new Response(result.body,{status:result.status,headers:{...headers,'content-type':'application/json'}});
      } catch { return deny('unavailable',503); }
    }
    if (url.pathname==='/ai-search/visitor-config.json' && request.method==='GET') {
      const siteKey=env.AI_GATEWAY_TURNSTILE_SITE_KEY;
      if (!project || env.SUPABASE_URL?.replace(/\/$/,'')!==project ||
          !/^[A-Za-z0-9_-]{10,100}$/.test(siteKey||'')) return deny('disabled',503);
      return Response.json({siteKey},{headers});
    }
    if (!path || !project || request.method!=='POST' || request.headers.get('origin')!==url.origin) return deny('origin_or_method',403);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')) return deny('content_type',415);
    if (!env.AI_GATEWAY_BRIDGE_KEY || env.SUPABASE_URL?.replace(/\/$/,'')!==project) return deny('disabled',503);
    const cookie=(request.headers.get('cookie')||'').split(';').map(value=>value.trim())
      .filter(value=>value.startsWith('__Host-dtm-ai-visitor=')).join('; ');
    if (cookie.length>512) return deny('size',413);
    try {
      const body=await boundedText(request);
      if (body===null) return deny('size',413);
      const proof=proxyProof(env.AI_GATEWAY_BRIDGE_KEY).build({ip:context.ip,method:'POST',path,origin:url.origin,body,cookie});
      const upstream=await fetcher(project+'/functions/v1/ai-gateway-visitor'+path,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),body,
        headers:{origin:url.origin,cookie,'content-type':'application/json',...Object.fromEntries(
          Object.entries(proof).map(([name,value])=>['x-dtm-proxy-'+name.toLowerCase(),value]))}
      });
      if (path==='/search' && !cookie) {
        const line='issue184-bridge-qa upstream_status='+upstream.status;
        if (!line.includes(env.AI_GATEWAY_BRIDGE_KEY)) console.info(line);
      }
      const responseHeaders=new Headers(headers);
      const issued=path==='/visit' && upstream.status===204 && upstream.headers.get('set-cookie');
      const visitorValue=path==='/visit' && upstream.status===204 && upstream.headers.get('x-dtm-visitor-value');
      if (visitorValue) {
        if (!/^v1\.[A-Za-z0-9_-]{32}\.\d{10}\.[A-Za-z0-9_-]{43}$/.test(visitorValue)) return deny('unavailable',503);
        responseHeaders.set('set-cookie','__Host-dtm-ai-visitor='+visitorValue+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=172800');
      } else if (issued) responseHeaders.set('set-cookie',issued);
      if (upstream.status===204) return new Response(null,{status:204,headers:responseHeaders});
      if (!upstream.headers.get('content-type')?.includes('application/json')) return deny('unavailable',503);
      responseHeaders.set('content-type','application/json');
      return new Response(upstream.body,{status:upstream.status,headers:responseHeaders});
    } catch { return deny('unavailable',503); }
  };
}
export const config={path:['/ai-search/visitor/visit','/ai-search/visitor/search','/ai-search/visitor/admin','/ai-search/visitor-config.json']};

export default (request,context)=>visitorRelay({env:{
  SUPABASE_URL:Netlify.env.get('SUPABASE_URL'),
  AI_GATEWAY_TURNSTILE_SITE_KEY:Netlify.env.get('AI_GATEWAY_TURNSTILE_SITE_KEY'),
  AI_GATEWAY_BRIDGE_KEY:Netlify.env.get('AI_GATEWAY_BRIDGE_KEY')
}})(request,context);
