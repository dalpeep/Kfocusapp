import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=readFileSync(new URL('../admin/assets/admin.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../admin/index.html',import.meta.url),'utf8');
const expected=['business','coupon','couponRedemptions','slide','banners','popup','requests','board','communityAdmin'];
function policy(role,area='dallas'){
 const ctx={window:{ADMIN_ROLE:role,ADMIN_AREA:area},getConfig:()=>({APP_REGION:'dallas'}),getAppCity:()=> 'dallas'};
 vm.createContext(ctx);
 const start=js.indexOf('const REGIONAL_ADMIN_SECTIONS');
 const end=js.indexOf('function applyAdminRegionUI',start);
 vm.runInContext(js.slice(start,end),ctx);
 return ctx;
}
test('regional role sees only the nine operational sections, including dynamic community',()=>{
 const ctx=policy('regional_editor');
 for(const name of expected)assert.equal(vm.runInContext('canOpenAdminSection('+JSON.stringify(name)+')',ctx),true,name);
 const nav=[...html.matchAll(/class="nav-item[^"]*"[^>]*data-section="([^"]+)"/g)].map(m=>m[1]);
 for(const name of [...nav,'smartFlyer','contentStudio','businessEmailQa','adminMail','futureFeature'])if(!expected.includes(name))assert.equal(vm.runInContext('canOpenAdminSection('+JSON.stringify(name)+')',ctx),false,name);
 const css=html.match(/<style id="regional-admin-navigation-style">([\s\S]*?)<\/style>/)[1];
 assert.deepEqual([...css.matchAll(/\[data-section="([^"]+)"\]/g)].map(m=>m[1]),expected);
 assert.deepEqual([...css.matchAll(/#section-([A-Za-z]+)/g)].map(m=>m[1]),expected);
 assert.match(css,/display:none !important/);
 assert.match(css,/\.nav-item:not\(:is/);
});
test('super admin retains every current and future menu, unresolved role opens none',()=>{
 for(const role of ['super_admin','','unknown']){const ctx=policy(role);for(const name of [...expected,'dashboard','newsroom','push','adminUsers','futureFeature'])assert.equal(vm.runInContext('canOpenAdminSection('+JSON.stringify(name)+')',ctx),role==='super_admin');}
});
test('restricted section switch exits before touching UI',()=>{
 const ctx=policy('regional_editor');
 const start=js.indexOf('function switchSection(section)');
 const end=js.indexOf('function setPageMeta()',start);
 vm.runInContext(js.slice(start,end),ctx);
 for(const name of ['adminUsers','push','newsroom','dashboard','performance','smartFlyer'])assert.doesNotThrow(()=>vm.runInContext('switchSection('+JSON.stringify(name)+')',ctx));
});
test('regional area is pinned independently of the app default, super scope unchanged',()=>{
 const start=js.indexOf('function getAppRegion()');
 const end=js.indexOf('function getAppCityLabel()',start);
 for(const [role,area,want] of [['regional_editor','colorado','colorado'],['regional_editor','dallas','dallas'],['super_admin','all','dallas']]){
 const ctx=policy(role,area);vm.runInContext(js.slice(start,end),ctx);
 assert.equal(vm.runInContext('getAppRegion()',ctx),want);
 }
});
