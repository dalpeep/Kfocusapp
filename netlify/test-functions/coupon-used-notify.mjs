import {createHmac, timingSafeEqual} from 'node:crypto';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const email = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const reply = status => new Response(null, {status, headers: {'Cache-Control': 'no-store'}});

export default async function handler(request, context) {
  const timestamp = request.headers.get('X-Coupon-Mail-Time');
  const signature = request.headers.get('X-Coupon-Mail-Signature');
  if (timestamp === null && signature === null) return displayCouponUse(request, context);
  if (request.method !== 'POST') return reply(405);

  const secret = process.env.COUPON_NOTIFY_INTERNAL_SECRET;
  if (!secret || secret.length < 32 || !/^\d{10}$/.test(timestamp || '') || !/^[a-f0-9]{64}$/.test(signature || '')) return reply(401);
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 120) return reply(401);
  const body = await request.text();
  if (body.length > 4096) return reply(413);
  const expected = createHmac('sha256', secret).update(timestamp + '.' + body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return reply(401);

  let job;
  try { job = JSON.parse(body); } catch { return reply(400); }
  if (!job || !uuid.test(job.redemption_id || '') || !email.test(job.recipient || '') ||
      !Number.isFinite(Date.parse(job.used_at))) return reply(400);
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!key || !from || /@resend\.dev\b/i.test(from)) return reply(503);
  try {
    const when = new Intl.DateTimeFormat('ko-KR', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Chicago'}).format(new Date(job.used_at));
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': 'coupon-use/' + job.redemption_id + '/owner'},
      body: JSON.stringify({
        from, to: [job.recipient], subject: '달타운맵 쿠폰 사용 확정',
        text: [job.business_name || '업소', job.coupon_title || '쿠폰', when + ' (Dallas)', '사용 내역 확인: https://daltownmap.com/owner-uuid/'].join('\n'),
      }),
    });
    await response.body?.cancel();
    return reply(response.ok ? 204 : 502);
  } catch {
    return reply(502);
  }
}

const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const testProject='https://aaikttogoejfvxbosktg.supabase.co';
const productionProject='https://ydrxuqmjzayejlnjzzew.supabase.co';

async function displayCouponUse(request, context) {
  if (request.method==='OPTIONS') return json({ok:true});
  if (request.method!=='POST') return reply(405);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')) return reply(415);
  if (Number(request.headers.get('Content-Length'))>1024) return reply(413);
  let input;
  try {
    const body=await request.text();
    if (Buffer.byteLength(body)>1024) return reply(413);
    input=JSON.parse(body);
  } catch { return reply(400); }
  if (!input || typeof input.coupon_id!=='string' || typeof input.request_id!=='string' ||
      !uuid.test(input.coupon_id) || !uuid.test(input.request_id) || Object.keys(input).length!==2) return reply(400);

  const project=(process.env.SUPABASE_URL||'').replace(/\/$/,'');
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SERVICE_KEY;
  const productionHost = new URL(request.url).hostname;
  const isPublicProduction = context?.site?.id==='e2667e40-0999-42a3-892b-2b2edff61434' &&
    (productionHost==='daltownmap.com'||productionHost==='www.daltownmap.com');
  const ownerDryRun=context?.site?.id==='21f3c767-9c1d-4a8c-9034-1342e6bbf7c5' &&
    project===testProject && process.env.COUPON_EMAIL_MODE==='dry-run';
  const mode=ownerDryRun?'owner-test':null;
  if (mode==='live' && !isPublicProduction) return reply(503);
  const expectedProject=mode==='owner-test' ? testProject : mode==='live' ? productionProject : null;
  if (!service || project!==expectedProject) return reply(503);
  const headers={apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'};
  let job;
  try {
    const res=await fetch(project+'/rest/v1/rpc/record_display_coupon_use_v1',{
      method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(6000),
      body:JSON.stringify({p_coupon:input.coupon_id,p_request:input.request_id})
    });
    if (!res.ok) {
      const error=await res.json().catch(()=>null);
      return reply(error?.code==='PT429'?429:error?.code==='PT409'?409:503);
    }
    job=await res.json();
  } catch { return reply(503); }
  if (!job || job.redemption_id!==input.request_id.toLowerCase() ||
      !Number.isInteger(job.used_count) || !Number.isFinite(Date.parse(job.used_at))) return reply(503);

  const recipients=[...new Map(String(job.recipient||'').split(/[\n,;]+/)
    .map(value=>value.trim()).filter(value=>email.test(value)).map(value=>[value.toLowerCase(),value])).values()];
  let notification='skipped';
  if (recipients.length && project!==testProject && process.env.COUPON_EMAIL_MODE!=='dry-run') {
    notification=await sendDisplayCouponMail(job,recipients);
  } else if (project===testProject && process.env.COUPON_EMAIL_MODE==='qa-single-recipient') {
    const allowed=(process.env.COUPON_QA_EMAIL_TO||'').trim().toLowerCase();
    const couponId=process.env.COUPON_QA_MAIL_COUPON_ID;
    const requestId=process.env.COUPON_QA_MAIL_REQUEST_ID;
    if (email.test(allowed) && uuid.test(couponId||'') && uuid.test(requestId||'') &&
        input.coupon_id.toLowerCase()===couponId.toLowerCase() &&
        job.redemption_id===requestId.toLowerCase() &&
        /^\[QA 184 [a-f0-9]{8}\] /.test(job.coupon_title||'') &&
        String(job.recipient||'').trim().toLowerCase()===allowed && recipients.length===1) {
      notification=await sendDisplayCouponMail(job,[allowed],{qa:true});
    }
  }
  return json({ok:true,used_count:job.used_count,used_at:job.used_at,notification});
}

async function sendDisplayCouponMail(job,recipients,{qa=false}={}) {
  const key=process.env.RESEND_API_KEY;
  const from=process.env.RESEND_FROM_EMAIL?.trim();
  if (!key || !from || /@resend\.dev\b/i.test(from)) return 'pending';
  const when=new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Chicago'})
    .format(new Date(job.used_at));
  try {
    const res=await fetch('https://api.resend.com/emails',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'coupon-use/'+job.redemption_id+'/display'},
      body:JSON.stringify({from,to:recipients,subject:qa?'[owner-test QA] 쿠폰 사용 알림':'[DalTownMap 관리자] 일반 쿠폰 사용 기록',
        text:['업소명: '+(job.business_name||'업소'),'쿠폰명: '+(job.coupon_title||'쿠폰'),'사용시간: '+when].join('\n'),
        ...(!qa && process.env.RESEND_REPLY_TO ? {reply_to:process.env.RESEND_REPLY_TO} : {})})
    });
    await res.body?.cancel();
    return res.ok ? 'sent' : 'pending';
  } catch { return 'pending'; }
}
