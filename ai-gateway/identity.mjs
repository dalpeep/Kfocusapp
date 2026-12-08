import authorization from '../assets/admin-authorization.js';
import {Rejected} from './ledger-errors.mjs';

export const ownerTestProject = 'aaikttogoejfvxbosktg';
export const ownerTestUrl = 'https://'+ownerTestProject+'.supabase.co';
export const productionProject = 'ydrxuqmjzayejlnjzzew';
export const productionUrl = 'https://'+productionProject+'.supabase.co';

export function ownerTestIdentity(options) {
  if (new URL(options.url).href!==ownerTestUrl+'/') throw new Error('Use the owner-test project and its publishable key');
  return gatewayIdentity(options);
}

export function gatewayIdentity({url,key,fetcher=fetch}) {
  const base = new URL(url);
  if (![ownerTestUrl+'/',productionUrl+'/'].includes(base.href) || !key?.startsWith('sb_publishable_')) {
    throw new Error('Use the configured Gateway project and its publishable key');
  }

  async function read(path,token) {
    const response = await fetcher(new URL(path,base),{
      headers:{apikey:key,authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(5000)
    });
    return response;
  }

  return async function identify(req,{admin=false}={}) {
    const header = req.headers.authorization;
    if (!header && !admin) return {};
    const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header??'')?.[1];
    if (!token) throw new Rejected(401,'session');
    const response = await read('/auth/v1/user',token);
    if (response.status===401 || response.status===403) throw new Rejected(401,'session');
    if (!response.ok) throw new Rejected(503,'auth_unavailable');
    const user = await response.json();
    if (typeof user.id!=='string' || !/^[0-9a-f-]{36}$/i.test(user.id)) throw new Rejected(401,'session');
    if (!admin) return {id:user.id};

    const profile = await read('/rest/v1/profiles?select=role,area&user_id=eq.'+user.id+'&limit=2',token);
    if (!profile.ok) throw new Rejected(503,'auth_unavailable');
    const rows = await profile.json();
    if (!Array.isArray(rows) || rows.length>1) throw new Rejected(503,'auth_unavailable');
    const access = authorization.resolve({user:{id:user.id},profile:rows[0]});
    if (access.role!=='super_admin' || access.source!=='profile' || !access.ok) throw new Rejected(403,'admin');
    return {id:user.id};
  };
}
