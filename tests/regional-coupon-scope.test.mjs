import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function mock(file,profile,coupon){
 const calls=[];
 const lib={
  json:(status,body)=>({status,body}),verifyAdmin:async()=>({profile}),getCoupon:async id=>{calls.push(['coupon',id]);return coupon;},
  getBusiness:async()=>null,rest:async(path,options={})=>{calls.push([path,options.method]);return path.startsWith('coupon_redemptions?select=coupon_id')?[{coupon_id:'co'}]:[];}
 };
 const ctx={require:()=>lib,exports:{},console,encodeURIComponent,Date};
 vm.runInNewContext(fs.readFileSync('netlify/legacy-functions/'+file,'utf8'),ctx);
 return {calls,run:body=>ctx.exports.handler({httpMethod:'POST',body:JSON.stringify(body)})};
}
const regional={role:'regional_editor',area:'colorado'};
test('regional global listing denied before accessing any customer records',async()=>{
 const m=mock('coupon-campaign-admin.js',regional,{region:'colorado'});
 assert.equal((await m.run({action:'list_all'})).status,403);
 assert.equal(m.calls.length,0);
});
test('foreign and undefined regions denied all per-coupon actions',async()=>{
 for(const coupon of [{region:'dallas'},{region:'all'},{}]) for(const action of ['list','draw','designate','delete_entries','redeem','resend']){
  const m=mock('coupon-campaign-admin.js',regional,coupon);
  assert.equal((await m.run({action,coupon_id:'tx'})).status,403);
  assert.equal(m.calls.length,1);
 }
});
test('own region can list, global admin can list all',async()=>{
 const m=mock('coupon-campaign-admin.js',regional,{region:'colorado'});
 assert.equal((await m.run({action:'list',coupon_id:'co'})).status,200);
 const g=mock('coupon-campaign-admin.js',{role:'super_admin'},null);
 assert.equal((await g.run({action:'list_all'})).status,200);
});
test('foreign or orphan redemption records cannot be deleted by region admin',async()=>{
 for(const coupon of [{region:'dallas'},null,{}]){
  const m=mock('coupon-redemptions-admin.js',regional,coupon);
  assert.equal((await m.run({action:'delete_many',ids:['r1','r2']})).status,403);
  assert.equal(m.calls.some(x=>x[1]==='DELETE'),false);
 }
});
