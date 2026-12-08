import {createHmac} from 'node:crypto';
import {Rejected} from './ledger-errors.mjs';
import {ownerTestUrl,productionUrl} from './identity.mjs';

export function hostedLedger({key, quotaKey, url=ownerTestUrl, fetcher=fetch}) {
  if (![ownerTestUrl,productionUrl].includes(url) || !key?.startsWith('sb_secret_') || !quotaKey || Buffer.byteLength(quotaKey)<32) {
    throw new Error('Missing Gateway ledger credentials');
  }

  const prefix=url===ownerTestUrl ? 'owner_test_ai_gateway_' : 'ai_gateway_';
  async function rpc(operation, payload={}) {
    const suffix={reserve_once:'reserve_once_v1',anon_reserve:'anon_reserve_v1',anon_limit:'anon_limit_v1'}[operation]||'ledger_v1';
    const args=operation==='anon_limit'?payload:suffix==='ledger_v1'?{operation,payload}:{payload};
    const response = await fetcher(url+'/rest/v1/rpc/'+prefix+suffix,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{apikey:key,'content-type':'application/json'},
      body:JSON.stringify(args)
    });
    if (!response.ok) {
      const fault=await response.json().catch(()=>null);
      if (fault?.code==='PT429' && ['rate_limit','visitor_limit','budget'].includes(fault.message)) {
        throw new Rejected(429,fault.message);
      }
      if (fault?.code==='PT409') throw new Rejected(409,'duplicate');
      if (fault?.code==='PT503' && fault.message==='disabled') throw new Rejected(503,'disabled');
      throw new Rejected(503,'ledger_unavailable');
    }
    return response.json();
  }

  return {
    enabled:()=>rpc('enabled'),
    setEnabled:enabled=>rpc('toggle',{enabled}),
    stats:()=>rpc('stats'),
    visitorLimit:newLimit=>rpc('anon_limit',{new_limit:newLimit ?? null}),
    reserveAnonymous:(identity,amount)=>rpc('anon_reserve',{...identity,amount}),
    reserve({user,ip,requestId},amount) {
      const keys = [['user',user],['ip',ip]].filter(([,value])=>value)
        .map(([type,value])=>createHmac('sha256',quotaKey).update(JSON.stringify([type,value])).digest('hex'));
      if (user && requestId) {
        const digest=createHmac('sha256',quotaKey).update(JSON.stringify(['request',user,requestId])).digest('hex');
        return rpc('reserve_once',{amount,keys,digest});
      }
      return rpc('reserve',{amount,keys});
    },
    settle:(id,usage)=>rpc('settle',{id,...usage})
  };
}
