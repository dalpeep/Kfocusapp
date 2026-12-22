import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const js=fs.readFileSync('admin/assets/admin.js','utf8');
const html=fs.readFileSync('admin/index.html','utf8');
test('regional branding stays neutral; main admin wording stays intact',()=>{
  assert.match(js,/scopeLabel.textContent = role === 'regional_editor' \? '지역 관리자'/);
  assert.match(js,/brandTitle.textContent = '관리자 센터'/);
  assert.match(js,/btn.textContent = '홈 보기'/);
  assert.match(html,/html:not\(\[data-dtm-admin-role="super_admin"\]\) :is\(\.ai-guide-panel,#v244TodayAdmin\)/);
});
test('coupon ids fail closed for unknown, orphan and different regions',()=>{
  const ctx=vm.createContext({window:{ADMIN_ROLE:'regional_editor',ADMIN_AREA:'colorado'},coupons:[
    {id:'co',region:'colorado'}, {id:'tx',region:'dallas'}, {id:'orphan'}, {id:'any',region:'all'}, {id:'legacy',area:'Colorado'}, {id:'conflict',region:'dallas',area:'colorado'}
  ]});
  vm.runInContext(js.slice(js.indexOf('function regionalCouponIds'),js.indexOf('function getFilteredCouponRedemptions')),ctx);
  assert.deepEqual(Array.from(vm.runInContext('regionalCouponIds()',ctx)),['co','legacy']);
  ctx.window.ADMIN_AREA='';
  assert.equal(vm.runInContext('regionalCouponIds().size',ctx),0);
});
test('regional history never calls global list and rejects foreign response rows',()=>{
  const body=js.slice(js.indexOf('async function loadV251CouponCampaignHistory'),js.indexOf('const groups=new Map()',js.indexOf('async function loadV251CouponCampaignHistory')));
  assert.match(body,/if \(regional\) \{[\s\S]*?action:'list', coupon_id[\s\S]*?localIds.has\(String\(r.coupon_id\)\)[\s\S]*?else if \(window.ADMIN_ROLE === 'super_admin'\) \{[\s\S]*?action:'list_all'/);
});
