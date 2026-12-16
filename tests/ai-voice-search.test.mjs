import test from 'node:test';
import assert from 'node:assert/strict';
import {attachVoiceSearch} from '../ai-search/voice.mjs';
function setup({supported=true,prefixed=false,navigator={}}={}){
  const element=()=>({events:{},attributes:{},value:'existing',maxLength:256,focus(){this.focused=true;},after(node){this.next=node;},addEventListener(name,fn){this.events[name]=fn;},setAttribute(k,v){this.attributes[k]=v;}});
  const instances=[];const timers=new Map();let next=0;let language='ko';
  class Recognition{constructor(){instances.push(this);}start(){this.started=true;}stop(){this.stopped=true;}abort(){this.aborted=true;}}
  const host={navigator,...(supported?{[prefixed?'webkitSpeechRecognition':'SpeechRecognition']:Recognition}:{}),events:{},addEventListener(name,fn){this.events[name]=fn;},setTimeout(fn){timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);}};
  const input=element(),form=element();const api=attachVoiceSearch({input,form,getLanguage:()=>language,host,doc:{createElement:element}});
  return {input,form,api,host,timers,instances,mic:input.next,status:form.next,setLanguage(value){language=value;api.syncLanguage();}};
}
test('Korean voice populates existing text field without submitting or calling a server',()=>{
  const a=setup();a.mic.events.click();const r=a.instances[0];assert.equal(r.lang,'ko-KR');assert.equal(r.started,true);assert.equal(a.mic.attributes['aria-pressed'],'true');
  r.onresult({results:[{isFinal:true,0:{transcript:' 오늘 쿠폰이 있는 곳 '}}]});
  assert.equal(a.input.value,'오늘 쿠폰이 있는 곳');assert.equal(a.mic.attributes['aria-pressed'],'false');assert.equal(a.timers.size,0);assert.match(a.status.textContent,/검색을 누르세요/);
});
test('prefixed recognition uses selected language and stops safely',()=>{
  const a=setup({prefixed:true});a.setLanguage('en');a.mic.events.click();let r=a.instances[0];assert.equal(r.lang,'en-US');a.mic.events.click();assert.equal(r.stopped,true);r.onend();assert.match(a.status.textContent,/No speech/);assert.equal(a.input.value,'existing');
});
test('permission denial and unsupported browser preserve text search',()=>{
  const a=setup();a.mic.events.click();a.instances[0].onerror({error:'not-allowed'});assert.match(a.status.textContent,/마이크 권한/);assert.equal(a.input.value,'existing');
  const b=setup({supported:false});assert.equal(b.mic.disabled,true);assert.match(b.status.textContent,/키보드 음성 입력/);b.mic.events.click();assert.equal(b.instances.length,0);
});
test('language change, typing and page departure cancel stale recognition',()=>{
  const a=setup();a.mic.events.click();let r=a.instances[0];a.setLanguage('en');assert.equal(r.aborted,true);r.onresult({results:[{isFinal:true,0:{transcript:'stale'}}]});assert.equal(a.input.value,'existing');
  a.mic.events.click();r=a.instances[1];a.input.value='typed';a.input.events.input();assert.equal(r.aborted,true);assert.equal(a.input.value,'typed');
  a.mic.events.click();r=a.instances[2];a.host.events.pagehide();assert.equal(r.aborted,true);
});
test('duration limit stops recognition and clears on end',()=>{
  const a=setup();a.mic.events.click();const r=a.instances[0];[...a.timers.values()][0]();assert.equal(r.stopped,true);r.onend();assert.equal(a.timers.size,0);
});
test('transcript respects text length limit',()=>{
  const a=setup();a.input.maxLength=5;a.mic.events.click();a.instances[0].onresult({results:[{isFinal:true,0:{transcript:'123456789'}}]});assert.equal(a.input.value,'12345');
});

test('iPhone with WebKit recognition uses keyboard dictation without starting a speech session',()=>{
 const a=setup({prefixed:true,navigator:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'}});
 assert.equal(a.mic.disabled,false);assert.match(a.status.textContent,/키보드의 마이크/);
 a.mic.events.click();assert.equal(a.input.focused,true);assert.equal(a.instances.length,0);assert.equal(a.timers.size,0);assert.match(a.status.textContent,/받아쓰기/);
 a.input.value='오늘 쿠폰';a.input.events.input();a.form.events.submit();assert.equal(a.input.value,'오늘 쿠폰');assert.equal(a.instances.length,0);
});
test('iPad desktop-mode navigator and iOS without speech API use the keyboard',()=>{
 const a=setup({navigator:{platform:'MacIntel',maxTouchPoints:5,userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X)'}});
 a.setLanguage('en');a.mic.events.click();assert.equal(a.input.focused,true);assert.equal(a.instances.length,0);assert.match(a.status.textContent,/keyboard microphone/);
 const b=setup({supported:false,navigator:{userAgent:'iPhone'}});b.mic.events.click();assert.equal(b.mic.disabled,false);assert.equal(b.input.focused,true);
});
test('desktop Safari-like user agent without touch still uses recognition',()=>{
 const a=setup({prefixed:true,navigator:{platform:'MacIntel',maxTouchPoints:0,userAgent:'Macintosh'}});
 a.mic.events.click();assert.equal(a.instances.length,1);
});
