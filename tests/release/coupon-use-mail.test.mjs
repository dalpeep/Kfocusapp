import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import handler from '../../netlify/functions/coupon-used-notify.mjs';
import {makeCouponMailScheduler} from '../../supabase/functions/_shared/coupon-use-mail.mjs';

const redemption = '10000000-0000-4000-8000-000000000007';
const secret = 'fixture-only-internal-signing-secret';
const job = {
  redemption_id: redemption,
  recipient: 'owner@example.invalid',
  coupon_title: 'QA coupon',
  used_at: '2026-11-17T12:00:00Z',
};

test('signed coupon notification rejects tampering and stale requests before Resend', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Untrusted request reached Resend'));
  t.mock.method(Date, 'now', () => 1794916800000);
  const previous = process.env.COUPON_NOTIFY_INTERNAL_SECRET;
  process.env.COUPON_NOTIFY_INTERNAL_SECRET = secret;
  t.after(() => {
    if (previous === undefined) delete process.env.COUPON_NOTIFY_INTERNAL_SECRET;
    else process.env.COUPON_NOTIFY_INTERNAL_SECRET = previous;
  });

  const body = JSON.stringify(job);
  for (const [age, data] of [[0, body + ' '], [121, body]]) {
    const timestamp = String(Math.floor(Date.now() / 1000) - age);
    const signature = createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
    const response = await handler(new Request('https://fixture.invalid', {
      method: 'POST',
      headers: {'X-Coupon-Mail-Time': timestamp, 'X-Coupon-Mail-Signature': signature},
      body: data,
    }));
    assert.equal(response.status, 401);
  }
});

test('coupon redemption mail records provider failure without a second send', async t => {
  const previous = Object.fromEntries(['COUPON_NOTIFY_INTERNAL_SECRET','RESEND_API_KEY','RESEND_FROM_EMAIL'].map(name => [name,process.env[name]]));
  Object.assign(process.env, {COUPON_NOTIFY_INTERNAL_SECRET:secret,RESEND_API_KEY:'fixture',RESEND_FROM_EMAIL:'sender@example.invalid'});
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const provider = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.headers['Idempotency-Key'], 'coupon-use/' + redemption + '/owner');
    assert.deepEqual(JSON.parse(options.body).to, [job.recipient]);
    return new Response(null, {status: 503});
  });
  let claimed = false;
  const outcomes = [];
  const jobs = [];
  const request = async (url, options) => {
    if (url.endsWith('claim_owner_coupon_use_mail_v1')) {
      const result = claimed ? null : job;
      claimed = true;
      return Response.json(result);
    }
    if (url.endsWith('finish_owner_coupon_use_mail_v1')) {
      outcomes.push(JSON.parse(options.body));
      return Response.json(null);
    }
    assert.ok(url.endsWith('/coupon-used-notify'));
    return handler(new Request(url, options));
  };
  const schedule = makeCouponMailScheduler({
    project:'https://fixture.invalid', service:'fixture', secret,
    waitUntil: promise => jobs.push(promise), request,
  });
  schedule({actor:redemption,business:redemption,coupon:redemption,proof:'ABCDEF'});
  schedule({actor:redemption,business:redemption,coupon:redemption,proof:'ABCDEF'});
  await Promise.all(jobs);
  assert.equal(provider.mock.callCount(), 1);
  assert.deepEqual(outcomes, [{p_redemption:redemption,p_delivery:'failed'}]);
});

test('display coupon use derives recipients from the atomic server record',async t=>{
  const coupon='10000000-0000-4000-8000-000000000021';
  const settings={SUPABASE_URL:'https://ydrxuqmjzayejlnjzzew.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY:'server-fixture',COUPON_DISPLAY_REDEEM_MODE:'live',
    RESEND_API_KEY:'mail-fixture',RESEND_FROM_EMAIL:'sender@example.invalid',COUPON_EMAIL_MODE:''};
  const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
  Object.assign(process.env,settings);
  t.after(()=>{for(const [key,value] of Object.entries(previous)) {
    if(value===undefined) delete process.env[key]; else process.env[key]=value;
  }});
  const call=(values={})=>handler(new Request(process.env.COUPON_DISPLAY_REDEEM_MODE==='live'?'https://daltownmap.com':'https://fixture.invalid',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({coupon_id:coupon,request_id:redemption,...values})
  }),{site:{id:'e2667e40-0999-42a3-892b-2b2edff61434'}});
  let driver='ok';
  let deliveries=0;
  const fetcher=t.mock.method(globalThis,'fetch',async(url,req)=>{
    if(url.endsWith('/record_display_coupon_use_v1')) {
      assert.equal(req.headers.Authorization,'Bearer server-fixture');
      assert.deepEqual(JSON.parse(req.body),{p_coupon:coupon,p_request:redemption});
      if(driver==='limit') return Response.json({code:'PT429'},{status:429});
      if(driver==='unavailable') return Response.json({code:'PT409'},{status:409});
      return Response.json({...job,used_count:2,recipient:'Owner@example.invalid;owner@example.invalid\nsecond@example.invalid'});
    }
    assert.equal(url,'https://api.resend.com/emails');
    assert.equal(req.headers['Idempotency-Key'],'coupon-use/'+redemption+'/display');
    assert.deepEqual(JSON.parse(req.body).to,['owner@example.invalid','second@example.invalid']);
    deliveries++;
    return new Response(null,{status:deliveries===1?503:200});
  });
  assert.equal((await call({notify_emails:'untrusted@example.invalid'})).status,400);
  assert.equal(fetcher.mock.callCount(),0);
  assert.deepEqual(await (await call()).json(),{ok:true,used_count:2,used_at:job.used_at,notification:'pending'});
  assert.deepEqual(await (await call()).json(),{ok:true,used_count:2,used_at:job.used_at,notification:'sent'});
  driver='limit';
  assert.equal((await call()).status,429);
  driver='unavailable';
  assert.equal((await call()).status,409);
  driver='ok';
  process.env.COUPON_DISPLAY_REDEEM_MODE='owner-test';
  assert.equal((await call()).status,503);
  process.env.SUPABASE_URL='https://aaikttogoejfvxbosktg.supabase.co';
  assert.deepEqual(await (await call()).json(),{ok:true,used_count:2,used_at:job.used_at,notification:'skipped'});
  assert.equal(deliveries,2);
});

const app=readFileSync(new URL('../../app-v99.js',import.meta.url),'utf8');
const couponLoader=app.slice(app.indexOf('async function loadCouponsFromSupabase(){'),
  app.indexOf('// V281: iPhone'));
const displayUse=app.slice(app.indexOf('const pendingCouponUses = new Map();'),app.indexOf('let couponCustomerKey;'));

test('public list projection works without optional owner verification and excludes contacts',async()=>{
  const key=process.env.COUPON_PRIVACY_QA_PUBLIC_KEY||'sb_publishable_fixture';
  const live=key!=='sb_publishable_fixture';
  const context={console:{log(){},warn(){}},coupons:[],
    getConfig:()=>({SUPABASE_URL:'https://aaikttogoejfvxbosktg.supabase.co',SUPABASE_ANON_KEY:key})};
  const projections=[];
  context.fetch=async(url,options)=>{
    const fields=new URL(url).searchParams.get('select');
    projections.push(fields);
    assert.doesNotMatch(fields,/notify_email|notify_phone/);
    assert.equal(options.headers.Authorization,undefined);
    if (live) return fetch(url,options);
    if (fields.includes('owner_verified_use')) return Response.json(
      {code:'42703',message:'column coupons.owner_verified_use does not exist'},{status:400});
    return Response.json([{id:redemption,title:'가상 쿠폰',description:'쿠폰 상세',coupon_code:'EXAMPLE',
      notify_emails:'placeholder@example.invalid',notify_phones:'placeholder',is_active:true}]);
  };
  assert.equal(await runInNewContext(couponLoader+'\nloadCouponsFromSupabase()',context),true);
  assert.ok(context.coupons.length>0);
  assert.ok(context.coupons.every(row=>!Object.hasOwn(row,'notify_emails')&&!Object.hasOwn(row,'notify_phones')));
  if(!live) {
    assert.equal(projections.length,2);
    assert.equal(context.coupons[0].description,'쿠폰 상세');
    assert.equal(context.coupons[0].couponCode,'EXAMPLE');
  }
});

test('display coupon proof uses only the server receipt and reuses the request after reload',async()=>{
  const storage=new Map();
  const coupon={id:redemption,title:'가상 쿠폰',notify_emails:'do-not-send@example.invalid'};
  const requests=[];
  const context={coupon,couponUseCard:{},getBiz:()=>null,esc:String,crypto:{randomUUID:()=>job.redemption_id},
    sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    fetch:async(url,options)=>{
      assert.equal(url,'/.netlify/functions/coupon-used-notify');
      requests.push(JSON.parse(options.body));
      if(requests.length===1) return new Response(null,{status:503});
      return Response.json({ok:true,used_count:5,used_at:job.used_at,notification:'sent'});
    }};
  const run=()=>runInNewContext(displayUse+'\nuseCouponNow(coupon)',{...context});
  await assert.rejects(run(),/쿠폰을 사용할 수 없습니다/);
  assert.equal(storage.size,1);
  context.crypto.randomUUID=()=>assert.fail('Redemption retry must retain its request id');
  assert.equal(await run(),true);
  assert.deepEqual(requests,[{coupon_id:redemption,request_id:redemption},{coupon_id:redemption,request_id:redemption}]);
  assert.equal(storage.size,0);
  assert.equal(coupon.used_count,5);
  assert.match(context.couponUseCard.innerHTML,/사용이 확인되었습니다/);
});

test('owner-test mail sends only for the exact synthetic coupon, request, and recipient',async t=>{
  const fixture='20000000-0000-4000-8000-000000000042';
  const inbox='designated@example.invalid';
  const settings={SUPABASE_URL:'https://aaikttogoejfvxbosktg.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY:'server-fixture',COUPON_DISPLAY_REDEEM_MODE:'owner-test',
    COUPON_EMAIL_MODE:'qa-single-recipient',COUPON_QA_EMAIL_TO:inbox,COUPON_QA_MAIL_COUPON_ID:fixture,
    COUPON_QA_MAIL_REQUEST_ID:redemption,RESEND_API_KEY:'mail-fixture',RESEND_FROM_EMAIL:'sender@example.invalid',
    RESEND_REPLY_TO:'customer@example.invalid'};
  const previous=Object.fromEntries(Object.keys(settings).map(name=>[name,process.env[name]]));
  Object.assign(process.env,settings);
  t.after(()=>{for(const [name,value] of Object.entries(previous)){
    if(value===undefined) delete process.env[name]; else process.env[name]=value;
  }});
  let title='[QA 184 abcdef12] Synthetic coupon';
  let recipient=inbox;
  let deliveries=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/record_display_coupon_use_v1')){
      return Response.json({...job,redemption_id:JSON.parse(options.body).p_request,
        recipient,coupon_title:title,used_count:1});
    }
    assert.equal(url,'https://api.resend.com/emails');
    const mail=JSON.parse(options.body);
    assert.deepEqual(mail.to,[inbox]);
    assert.equal(mail.subject,'[owner-test QA] 쿠폰 사용 알림');
    assert.equal(Object.hasOwn(mail,'reply_to'),false);
    assert.equal(options.headers['Idempotency-Key'],'coupon-use/'+redemption+'/display');
    deliveries++;
    return new Response(null,{status:202});
  });
  const invoke=async(coupon=fixture,id=redemption)=>{
    const response=await handler(new Request('http://fixture.invalid',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({coupon_id:coupon,request_id:id})
    }));
    assert.equal(response.status,200);
    return (await response.json()).notification;
  };
  assert.equal(await invoke('20000000-0000-4000-8000-000000000043'),'skipped');
  assert.equal(await invoke(fixture,'30000000-0000-4000-8000-000000000043'),'skipped');
  recipient=inbox+';another@example.invalid';
  assert.equal(await invoke(),'skipped');
  recipient='customer@example.invalid';
  assert.equal(await invoke(),'skipped');
  recipient=inbox;
  title='Regular merchant coupon';
  assert.equal(await invoke(),'skipped');
  title='[QA 184 abcdef12] Synthetic coupon';
  process.env.COUPON_EMAIL_MODE='dry-run';
  assert.equal(await invoke(),'skipped');
  assert.equal(deliveries,0);
  process.env.COUPON_EMAIL_MODE='qa-single-recipient';
  assert.equal(await invoke(),'sent');
  assert.equal(deliveries,1);
});
