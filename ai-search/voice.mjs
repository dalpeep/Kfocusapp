// Explicit opt-in recording; PCM is capped both here and by the server.
const COPY={
 ko:{start:'음성 검색',stop:'음성 입력 종료',notice:'마이크를 눌러 말하세요. 음성은 인식용으로 OpenAI에 전송되며 달타운맵에 저장하지 않습니다. 개인정보는 말하지 마세요.',permission:'마이크 권한을 확인 중입니다.',listening:'듣고 있습니다. 말씀해 주세요.',processing:'음성 인식 중…',challenge:'자동화 방지 확인을 완료해 주세요.',ready:'음성 입력 완료. 확인 후 검색을 누르세요.',error:'음성을 인식하지 못했습니다. 다시 시도하거나 직접 입력해 주세요.',empty:'인식된 음성이 없습니다. 직접 입력하거나 다시 시도하세요.',disabled:'음성 검색이 꺼져 있습니다.',limit:'음성 검색 이용 한도에 도달했습니다. 문자 검색을 이용해 주세요.'},
 en:{start:'Voice search',stop:'Finish voice input',notice:'Tap the microphone and speak. Audio is sent to OpenAI for transcription and is not stored by DaltownMap. Do not say personal information.',permission:'Checking microphone permission…',listening:'Listening. Speak now.',processing:'Transcribing…',challenge:'Complete verification to continue.',ready:'Voice input ready. Review it, then press Search.',error:'Voice input failed. Try again or type.',empty:'No speech detected. Try again or type.',disabled:'Voice search is off.',limit:'Voice search limit reached. Use text search.'}
};
export function encodeWave(samples){
 const count=Math.min(samples.length,240000),buffer=new ArrayBuffer(44+count*2),v=new DataView(buffer);
 const str=(offset,text)=>{for(let i=0;i<text.length;i++)v.setUint8(offset+i,text.charCodeAt(i));};
 str(0,'RIFF');v.setUint32(4,36+count*2,true);str(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,count*2,true);
 for(let i=0;i<count;i++)v.setInt16(44+i*2,Math.max(-1,Math.min(1,samples[i]))*(samples[i]<0?32768:32767),true);
 return new Uint8Array(buffer);
}
function base64(bytes){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);}
export function attachVoiceSearch({input,form,getLanguage,host=window,doc=document}){
 const mic=doc.createElement('button');mic.type='button';mic.className='dtm-voice-button';mic.hidden=true;
 mic.innerHTML='<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"></rect><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"></path></svg>';
 const status=doc.createElement('p');status.className='dtm-voice-status';status.setAttribute('role','status');status.hidden=true;
 input.after(mic);form.after(status);
 const Context=host.AudioContext||host.webkitAudioContext;
 let enabled=false,active=null,message='notice',locale=getLanguage()==='en'?'en':'ko',configSerial=0;
 const refresh=()=>{mic.hidden=status.hidden=!enabled;mic.disabled=!!active&&active.stage!=='recording';mic.setAttribute('aria-label',COPY[locale][active?'stop':'start']);mic.setAttribute('aria-pressed',String(active?.stage==='recording'));mic.title=COPY[locale].start;status.textContent=COPY[locale][message];};
 function release(s){host.clearTimeout(s.timer);try{s.processor?.disconnect();s.source?.disconnect();}catch{}if(s.processor)s.processor.onaudioprocess=null;s.stream?.getTracks().forEach(t=>t.stop());try{s.context?.close().catch(()=>{});}catch{}}
 function cancel(key='notice'){const s=active;active=null;if(s){release(s);s.abort.abort();s.cleanup?.();}message=key;refresh();}
 async function syncConfig(){const id=++configSerial;let on=false;try{const r=await host.fetch('/ai-search/voice/config',{cache:'no-store',signal:AbortSignal.timeout(5000)});on=r.ok&&(await r.json()).enabled===true;}catch{}if(id!==configSerial)return;enabled=on&&!!Context&&!!host.navigator?.mediaDevices?.getUserMedia;if(!enabled&&active)cancel();refresh();}
 async function verify(s){
  const response=await host.fetch('/ai-search/visitor-config.json',{cache:'no-store',signal:s.abort.signal});if(!response.ok)throw Error();
  const {siteKey}=await response.json();if(!/^[A-Za-z0-9_-]{10,100}$/.test(siteKey||''))throw Error();
  if(!host.turnstile){await new Promise((resolve,reject)=>{const script=doc.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.onload=resolve;script.onerror=reject;doc.head.append(script);s.abort.signal.addEventListener('abort',reject,{once:true});});}
  if(active!==s)throw Error();
  message='challenge';refresh();const holder=doc.createElement('div');status.after(holder);let widget;
  s.cleanup=()=>{if(widget!==undefined)host.turnstile.remove(widget);holder.remove();};
  const token=await new Promise((resolve,reject)=>{s.abort.signal.addEventListener('abort',reject,{once:true});widget=host.turnstile.render(holder,{sitekey:siteKey,action:'ai_search_visitor',language:locale,appearance:'interaction-only',callback:resolve,'error-callback':reject,'timeout-callback':reject});});
  s.cleanup();s.cleanup=null;
  const issued=await host.fetch('/ai-search/visitor/visit',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({challenge:token}),signal:s.abort.signal});if(!issued.ok)throw Error();
 }
 async function finish(s){
  if(active!==s||s.stage!=='recording')return;
  release(s);s.stage='processing';message='processing';refresh();
  if(!s.spoken||s.count<1600){cancel('empty');return;}
  try{
   const payload=JSON.stringify({audio:base64(encodeWave(s.samples.subarray(0,s.count))),language:locale,request_id:host.crypto.randomUUID()});
   s.samples=null;s.timer=host.setTimeout(()=>{if(active===s)cancel('error');},65000);
   const call=()=>host.fetch('/ai-search/voice/transcribe',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:payload,signal:s.abort.signal});
   let r=await call(),data=await r.json();
   if(data.error==='visitor_required'){await verify(s);message='processing';refresh();r=await call();data=await r.json();}
   if(active!==s)return;
   if(!r.ok){if(data.error==='disabled'){enabled=false;cancel('disabled');}else cancel(['rate_limit','budget'].includes(data.error)?'limit':'error');return;}
   if(!data.text){cancel('empty');return;}
   input.value=String(data.text).slice(0,input.maxLength>0?input.maxLength:256);cancel('ready');
  }catch{if(active===s)cancel('error');}
 }
 mic.addEventListener('click',async()=>{
  if(!enabled)return;if(active){if(active.stage==='recording')void finish(active);return;}
  const s={stage:'permission',abort:new AbortController(),samples:new Float32Array(240000),count:0,spoken:false,silent:0,position:0};active=s;message='permission';refresh();
  s.timer=host.setTimeout(()=>{if(active===s)cancel('error');},15000);
  try{
   s.context=new Context();const resume=s.context.resume();resume.catch(()=>{});const stream=await host.navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
   if(active!==s){stream.getTracks().forEach(t=>t.stop());return;}s.stream=stream;await resume;if(active!==s)return;
   s.source=s.context.createMediaStreamSource(stream);s.processor=s.context.createScriptProcessor(4096,1,1);
   const ratio=s.context.sampleRate/16000;if(!Number.isFinite(ratio)||ratio<=0)throw Error();
   s.processor.onaudioprocess=e=>{
    if(active!==s||s.stage!=='recording')return;
    const frame=e.inputBuffer.getChannelData(0);let power=0;
    for(let i=0;i<frame.length;i++)power+=frame[i]*frame[i];
    if(Math.sqrt(power/frame.length)>.009){s.spoken=true;s.silent=0;}else if(s.spoken)s.silent+=frame.length/s.context.sampleRate;
    for(;s.position<frame.length&&s.count<240000;s.position+=ratio)s.samples[s.count++]=frame[Math.floor(s.position)];
    s.position-=frame.length;
    if(s.count>=240000||s.silent>=1.5)void finish(s);
   };
   s.source.connect(s.processor);s.processor.connect(s.context.destination);s.stage='recording';message='listening';host.clearTimeout(s.timer);s.timer=host.setTimeout(()=>void finish(s),15000);refresh();
  }catch{if(active===s)cancel('error');}
 });
 input.addEventListener('input',()=>{if(active)cancel();});form.addEventListener('submit',()=>{if(active)cancel();},true);host.addEventListener('pagehide',()=>cancel());doc.addEventListener('visibilitychange',()=>{if(doc.hidden&&active)cancel();else if(!doc.hidden)void syncConfig();});
 refresh();void syncConfig();host.setInterval(()=>{if(!doc.hidden&&!active)void syncConfig();},30000);
 return {syncLanguage(){const next=getLanguage()==='en'?'en':'ko';if(next!==locale){cancel();locale=next;refresh();}},cancel};
}
