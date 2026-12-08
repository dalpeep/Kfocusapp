import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';

const cookieName='__Host-dtm-ai-visitor';
const visitorLifetime=48*60*60;
const maxProofAge=30;
const encode=value=>Buffer.from(value).toString('base64url');
const tokenPart=/^[A-Za-z0-9_-]+$/;

function signer(secret) {
  if (!secret || Buffer.byteLength(secret)<32) throw new Error('Missing visitor signing key');
  return (...fields)=>createHmac('sha256',secret).update(JSON.stringify(fields)).digest('base64url');
}
function equal(expected,actual) {
  if (typeof actual!=='string' || expected.length!==actual.length || !tokenPart.test(actual)) return false;
  return timingSafeEqual(Buffer.from(expected),Buffer.from(actual));
}

export function visitorCookie(secret, clock=Date.now) {
  const sign=signer(secret);
  function read(header) {
    const cookies=(header||'').split(';').map(cookie=>cookie.trim())
      .filter(cookie=>cookie.startsWith(cookieName+'='));
    if (cookies.length!==1) return null;
    const match=/^v1\.([A-Za-z0-9_-]{32})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(cookies[0].slice(cookieName.length+1));
    if (!match) return null;
    const [,id,expires,signature]=match;
    const age=Number(expires)-Math.floor(clock()/1000);
    if (age<=0 || age>visitorLifetime || !equal(sign('visitor',id,expires),signature)) return null;
    return id;
  }
  function issue() {
    const id=encode(randomBytes(24));
    const expires=String(Math.floor(clock()/1000)+visitorLifetime);
    return [cookieName+'=v1.'+id+'.'+expires+'.'+sign('visitor',id,expires),
      'Path=/','HttpOnly','Secure','SameSite=Strict','Max-Age='+visitorLifetime].join('; ');
  }
  return {read,issue};
}

export function proxyProof(secret, clock=Date.now) {
  const sign=signer(secret);
  function build({ip, method, path, origin, body, cookie}) {
    if (!isIP(ip || '')) throw new Error('Missing platform client address');
    const ipHash=sign('address',ip);
    const timestamp=String(Math.floor(clock()/1000));
    const nonce=encode(randomBytes(18));
    return {ipHash,timestamp,nonce,keyConfirm:sign('owner-test-bridge-diagnosis',timestamp,nonce),signature:sign('proxy',timestamp,nonce,ipHash,method,path,origin,body,cookie)};
  }
  function verify({ipHash,timestamp,nonce,signature}, {method,path,origin,body,cookie}) {
    if (!/^\d{10}$/.test(timestamp||'') || !/^[A-Za-z0-9_-]{24}$/.test(nonce||'') ||
        !/^[A-Za-z0-9_-]{43}$/.test(ipHash||'') ||
        Math.abs(Math.floor(clock()/1000)-Number(timestamp))>maxProofAge) return false;
    return equal(sign('proxy',timestamp,nonce,ipHash,method,path,origin,body,cookie),signature);
  }
  return {build,verify};
}

export async function verifyVisitorChallenge({token,secret,hostname,fetcher=fetch}) {
  if (!secret || typeof token!=='string' || token.length<1 || token.length>2048) return false;
  const response=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
    body:new URLSearchParams({secret,response:token})
  });
  if (!response.ok) return false;
  const result=await response.json();
  return result.success===true && result.hostname===hostname && result.action==='ai_search_visitor';
}
