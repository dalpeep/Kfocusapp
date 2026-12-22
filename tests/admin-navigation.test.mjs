import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=readFileSync(new URL('../admin/assets/admin.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../admin/index.html',import.meta.url),'utf8');
test('admin starts binding all section menus without treating AI external link as a section',()=>{
 const sections=[...html.matchAll(/class="nav-item[^"]*"[^>]*data-section="([^"]+)"/g)].map(m=>m[1]);
 assert.ok(sections.length>8);
 const nodes=sections.map(section=>({dataset:{section},addEventListener(type,fn){assert.equal(type,'click');this.click=fn;}}));
 const selected=[];
 const start=js.indexOf('function bindEvents() {');
 const end=js.indexOf('BUSINESS_FIELDS.concat',start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext(js.slice(start,end)+'}\nbindEvents();',{
 document:{querySelectorAll(selector){assert.equal(selector,'#adminNav .nav-item[data-section]');return nodes;}},
 switchSection(section){selected.push(section);}
 });
 nodes.forEach(n=>n.click());
 assert.deepEqual(selected,sections);
 assert.match(html,/<a class="nav-item" id="aiSearchAdminNav" href="\/ai-search\/manage.html"/);
});
test('fairness audit accepts loaded regional data and all sections without missing globals',()=>{
 const active={id:1,name_ko:'업소',is_featured:true,is_new:true,is_popular:true};
 const hidden={id:2,is_featured:true,list_visible:false};
 const paid={id:3,is_featured:true,paid_active:true};
 const ctx={businesses:[active,hidden,paid],businessesRegion:'dallas',getAppRegion:()=> 'dallas',todayKey:()=> '2026-12-22',
 adsV236PublicActive:b=>b&&b.is_active!==false&&b.list_visible!==false,
 paidActiveOnDate:b=>b.paid_active===true,
 adSeededRandom:x=>x.length,
 pickRotation:(rows,section,limit,date,all)=>{assert.ok(Array.isArray(rows));assert.equal(rows,all);assert.equal(limit,6);assert.match(date,/^2026-12-/);return rows.filter(b=>b['is_'+section]).slice(0,limit);}
 };
 const start=js.indexOf('function v234DateKeyAdd');
 const end=js.indexOf('function ensureV234FairnessStyles',start);
 vm.createContext(ctx);vm.runInContext(js.slice(start,end),ctx);
 for(const section of ['featured','new','popular','free']){
 const result=vm.runInContext('v234BuildFairnessStats('+JSON.stringify(section)+', 3)',ctx);
 assert.equal(result.stats.find(x=>x.id==='1').exposures,3);
 assert.equal(result.stats.find(x=>x.id==='1').name,'업소');
 assert.ok(!result.stats.some(x=>x.id==='2'));
 if(section==='free')assert.ok(!result.stats.some(x=>x.id==='3'));
 }
 ctx.businessesRegion='other';
 assert.equal(vm.runInContext("v234BuildFairnessStats('featured',7).stats.length",ctx),0);
});
