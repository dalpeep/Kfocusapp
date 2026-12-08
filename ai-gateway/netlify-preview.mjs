import {publicCatalog} from './catalog.mjs';
import {ownerTestIdentity,ownerTestUrl,ownerTestProject} from './identity.mjs';
import {createGateway,search,validateQuery} from './search.mjs';
import {isIP} from 'node:net';
import {hostedLedger} from './hosted-ledger.mjs';
import {openAiProvider} from './provider.mjs';

export const config = {path:['/ai-search/search','/ai-search/session','/ai-search/admin']};

const siteId='21f3c767-9c1d-4a8c-9034-1342e6bbf7c5';
const host=/^(?:[a-z0-9-]+--)?daltownmap-owner-preview\.netlify\.app$/;
const respond=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});

export default async function handler(request,context) {
  const url=new URL(request.url);
  if (context.site?.id!==siteId || !host.test(url.hostname) || process.env.SUPABASE_URL?.replace(/\/$/,'')!==ownerTestUrl) {
    return respond({error:'unavailable'},503);
  }
  if (request.headers.has('origin') && request.headers.get('origin')!==url.origin) return respond({error:'origin'},403);
  if (request.method==='GET' && (url.pathname==='/ai-search/session' || url.searchParams.has('session'))) {
    return respond({sessionKey:'sb-'+ownerTestProject+'-auth-token'});
  }
  if (process.env.AI_GATEWAY_HOSTED==='enabled') return hosted(request,context,url);
  if (request.method!=='POST') return respond({error:'method'},405);
  if (Number(request.headers.get('content-length'))>4096) return respond({error:'query'},413);
  const key=process.env.AI_GATEWAY_PUBLIC_KEY || process.env.SUPABASE_ANON_KEY;
  try {
    const body=await request.text();
    if (Buffer.byteLength(body)>4096) return respond({error:'query'},413);
    let input;
    try { input=JSON.parse(body); } catch { return respond({error:'query'},400); }
    const query=validateQuery(input?.query);
    if (!key?.startsWith('sb_publishable_')) return respond({error:'unavailable'},503);
    await ownerTestIdentity({url:ownerTestUrl,key})({headers:{authorization:request.headers.get('authorization')}});
    const region='dallas';
    const records=await publicCatalog({url:ownerTestUrl,key})(region);
    return respond({results:search({query,records,region,now:Date.now()}),site:url.origin,
      eventsUnavailable:!!records.eventsUnavailable && /events?|행사|이벤트/i.test(query),
      communityEventsAvailable:Array.isArray(records.communityEvents)});
  } catch (error) {
    return respond({error:error.status?error.message:'unavailable'},error.status??503);
  }
}

async function hosted(request,context,url) {
  if (url.protocol!=='https:' || !isIP(context.ip || '')) return respond({error:'unavailable'},503);
  const key=process.env.AI_GATEWAY_PUBLIC_KEY || process.env.SUPABASE_ANON_KEY;
  const mode=process.env.AI_GATEWAY_PROVIDER || 'disabled';
  if (!key?.startsWith('sb_publishable_') || !['disabled','openai'].includes(mode)) {
    return respond({error:'unavailable'},503);
  }
  const admin=url.pathname==='/ai-search/admin' || url.searchParams.get('action')==='admin';
  if (!(admin ? ['GET','PUT'] : ['POST']).includes(request.method)) return respond({error:'method'},405);
  if (Number(request.headers.get('content-length'))>4096) return respond({error:'query'},413);
  if (admin && request.method==='PUT' && request.headers.get('origin')!==url.origin) {
    return respond({error:'origin'},403);
  }
  try {
    const identify=ownerTestIdentity({url:ownerTestUrl,key});
    const identity=await identify({headers:{authorization:request.headers.get('authorization')}},{admin});
    const ledger=hostedLedger({key:process.env.AI_GATEWAY_LEDGER_SECRET_KEY,quotaKey:process.env.AI_GATEWAY_QUOTA_KEY});
    let input;
    if (request.method!=='GET') {
      const body=await request.text();
      if (Buffer.byteLength(body)>4096) return respond({error:'query'},413);
      try { input=JSON.parse(body); } catch { return respond({error:'query'},400); }
    }
    if (admin) {
      if (request.method==='PUT') {
        if (typeof input?.enabled!=='boolean') return respond({error:'input'},400);
        await ledger.setEnabled(input.enabled);
      }
      return respond(await ledger.stats());
    }
    const provider=mode==='openai' ? openAiProvider(process.env.OPENAI_API_KEY) : undefined;
    const gateway=createGateway({ledger,provider,load:publicCatalog({url:ownerTestUrl,key})});
    return respond({...await gateway({query:input?.query,identity:{user:identity.id,ip:context.ip}}),site:url.origin});
  } catch (error) {
    return respond({error:error.status?error.message:'unavailable'},error.status??503);
  }
}
