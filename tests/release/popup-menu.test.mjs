import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../../admin/index.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../../admin/assets/admin.js',import.meta.url),'utf8');
test('popup nav uses one section inside main with no legacy footer panel',()=>{
  assert.equal((html.match(/<button[^>]*data-section="popup"/g)||[]).length,1);
  assert.equal((html.match(/id="section-popup"/g)||[]).length,1);
  assert.match(html,/<section id="section-popup" class="admin-section"/);
  const pos=html.indexOf('id="section-popup"');
  assert.ok(html.indexOf('<main class="content">')<pos&&pos<html.lastIndexOf('</main>'));
  assert.ok(!html.includes('id="promo-video-admin"'));
});
test('popup switching calls mount for authorized admins and hides other sections',()=>{
  let mounts=0;
  const node=(id,section)=>({id,dataset:{section},classList:{toggle:(key,on)=>{if(key==='active-section')nodeState[id]=on;}}});
  const nodeState={};
  const sections=['banners','popup'].map(s=>node('section-'+s,s));
  const window={ADMIN_ROLE:'super_admin',V220PopupAdmin:{mount:()=>mounts++}};
  const ctx=vm.createContext({window,qs:()=>null,$$:sel=>sel==='.admin-section'?sections:[],setPageMeta(){},currentSection:'banners'});
  vm.runInContext(js.slice(js.indexOf('const REGIONAL_ADMIN_SECTIONS'),js.indexOf('function applyAdminRegionUI')),ctx);
  vm.runInContext(js.slice(js.indexOf('function switchSection(section)'),js.indexOf('function setPageMeta()')),ctx);
  vm.runInContext("switchSection('banners')",ctx);
  assert.equal(mounts,0); assert.equal(nodeState['section-popup'],false);
  vm.runInContext("switchSection('popup')",ctx);
  assert.equal(mounts,1); assert.equal(nodeState['section-popup'],true); assert.equal(nodeState['section-banners'],false);
  vm.runInContext("switchSection('banners')",ctx);
  assert.equal(nodeState['section-popup'],false);
  window.ADMIN_ROLE='regional_editor';
  vm.runInContext("switchSection('popup')",ctx);
  assert.equal(mounts,2);assert.equal(nodeState['section-popup'],true);
  vm.runInContext("switchSection('banners')",ctx);
  window.ADMIN_ROLE='unknown';
  vm.runInContext("switchSection('popup')",ctx);
  assert.equal(mounts,2);assert.equal(nodeState['section-popup'],false);
});
test('multi popup manager mounts in exact container once and is no longer eagerly booted',()=>{
  const code=js.slice(js.indexOf('// V220: multi popup'),js.indexOf('// === V229:'));
  assert.match(code,/if\(!canOpenAdminSection\('popup'\)\)return false/);
  assert.match(code,/if\(el\('v218PopupAdmin'\)\)return true/);
  assert.match(code,/const panel=el\('section-popup'\)/);
  assert.match(code,/panel.appendChild\(box\)/);
  assert.match(code,/window.V220PopupAdmin=\{mount,load,save:saveAll\}/);
  assert.doesNotMatch(code,/setInterval\(/);
});

test('popup uses scoped API only, and fails closed if load fails',()=>{
 const code=js.slice(js.indexOf('// V220: multi popup'),js.indexOf('// === V229:'));
 assert.match(code,/newsroomEdgeCall\('get_popup_settings'/);
 assert.match(code,/newsroomEdgeCall\('save_popup_settings',\{region:loadedRegion,popup_config\}/);
 assert.match(code,/!loaded \|\| loadedRegion!==getAppRegion\(\)/);
 assert.doesNotMatch(code,/newsroomEdgeCall\('(?:get_settings|save_settings)'|\.from\('newsroom_settings'\)/);
});
