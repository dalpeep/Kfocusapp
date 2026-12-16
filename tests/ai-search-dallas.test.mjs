import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../ai-search/index.html',import.meta.url),'utf8');
const code=fs.readFileSync(new URL('../ai-search/ui.js',import.meta.url),'utf8').replace(/^import .*;\n/,'');
test('public region is always Dallas and no Colorado option is rendered',()=>{
 assert.match(html,/<strong id="search-region">Dallas–Fort Worth<\/strong>/);
 assert.doesNotMatch(html,/colorado|region-all|<select id="search-region"/i);
});
test('legacy Colorado preference cannot influence search payload; language and location remain available',async()=>{
 const map=new Map();const $=id=>{if(!map.has(id))map.set(id,{value:'',textContent:'',events:{},addEventListener(n,f){this.events[n]=f;},replaceChildren(){}});return map.get(id);};
 $('language').value='ko';$('query').value='식당';let payload;
 const ctx={document:{getElementById:$,documentElement:{}},location:{search:'',hash:'',pathname:'/ai-search/'},URLSearchParams,sessionStorage:{getItem:()=>null,removeItem(){}},localStorage:{getItem:()=>{throw Error('legacy region must not be read');}},crypto:{randomUUID:()=> 'test-id'},AbortSignal,attachVoiceSearch:()=>({syncLanguage(){}}),navigator:{geolocation:{getCurrentPosition(ok){ok({coords:{latitude:32.97,longitude:-96.89}});}}},fetch:async(url,opts)=>{payload=JSON.parse(opts.body);return Response.json({results:[],remaining:29});}};
 vm.runInNewContext(code,ctx);
 await $('search').events.submit({preventDefault(){}});
 assert.equal(payload.region,'dallas');
 $('use-location').events.click();
 $('language').value='en';$('language').events.change();
 await $('search').events.submit({preventDefault(){}});
 assert.equal(payload.region,'dallas');assert.deepEqual(payload.location,{lat:32.97,lng:-96.89});assert.equal($('region-label').textContent,'Search region');
});
