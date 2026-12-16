import {gatewayTarget,sessionConfig,sessionAuthorization} from './session.js';

const $=id=>document.getElementById(id);
const form=$('admin'),status=$('status'),usage=$('usage'),localToken=$('token');
const master=$('search-enabled'),voice=$('voice-enabled'),save=$('save-settings'),limit=$('visitor-limit'),saveLimit=$('save-limit');
let saved=null,busy=false;
const usd=value=>'$'+(value/1_000_000).toFixed(6);
const badge=(id,label,state='')=>{const el=$(id);el.textContent=label;el.dataset.state=state;};
function render(){
  const ready=!!saved;
  const dirty=ready&&(master.checked!==saved.master||voice.checked!==saved.voice);
  master.disabled=!ready||busy;
  voice.disabled=!ready||busy||!master.checked||(!saved.providerReady&&!voice.checked);
  limit.disabled=!ready||busy;
  save.disabled=!ready||busy||!dirty;
  saveLimit.disabled=!ready||busy||limit.valueAsNumber===saved?.limit;
  for(const btn of form.querySelectorAll('button[value="read"]'))btn.disabled=busy;
  if(!ready){
    badge('master-state','조회 필요');badge('voice-state','조회 필요');
    $('voice-info').textContent='설정을 먼저 조회해 주세요.';$('pending-info').textContent='';return;
  }
  const effective=saved.master&&saved.voice&&saved.providerReady;
  badge('master-state',saved.master?'ON':'OFF',saved.master?'on':'off');
  badge('voice-state',effective?'ON':'OFF',effective?'on':'off');
  $('voice-info').textContent=!saved.providerReady?'음성 API를 사용할 수 없습니다.':effective?'현재 음성 검색 버튼 표시 · 음성 검색 이용 가능':'현재 음성 검색 버튼 숨김 · 음성 API 차단';
  $('pending-info').textContent=dirty?'변경 예정: 문자 '+(master.checked?'ON':'OFF')+' · 음성 '+(master.checked&&voice.checked?'ON':'OFF')+' — 설정 저장을 눌러 적용하세요.':'체크박스와 현재 저장 상태가 일치합니다.';
}
master.addEventListener('change',()=>{if(!master.checked)voice.checked=false;render();});
voice.addEventListener('change',render);
limit.addEventListener('input',render);
sessionConfig().then(({sessionKey})=>{if(sessionKey)$('token-wrap').hidden=true;}).catch(()=>{});
function responseError(r){
  return new Error(r.status===401?'기존 관리자 계정으로 로그인해 주세요.':r.status===403?'전체 관리자 권한이 필요합니다.':'관리 요청을 처리하지 못했습니다.');
}
async function request(url,headers,method='GET',body,timeout=15000){
  const r=await fetch(url,{headers,method,cache:'no-store',body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});
  if(!r.ok)throw responseError(r);
  return r.json();
}
function apply(data,settings){
  // The voice endpoint reads the actual master switch from the shared database.
  if(typeof settings.master!=='boolean'||typeof settings.enabled!=='boolean'||typeof settings.providerReady!=='boolean'||typeof data.enabled!=='boolean'||settings.master!==data.enabled||!Number.isInteger(data.visitorDailyLimit))throw Error('설정 상태가 일치하지 않습니다. 다시 조회해 주세요.');
  saved={master:settings.master,voice:settings.enabled,providerReady:settings.providerReady,limit:data.visitorDailyLimit};
  master.checked=saved.master;voice.checked=saved.voice;limit.value=saved.limit;
  usage.replaceChildren();
  for(const [label,date,values,cap] of [['일간',data.day,data.daily,data.limits?.daily],['월간',data.month,data.monthly,data.limits?.monthly]]){
    if(!values||!Number.isFinite(cap))continue;
    const row=document.createElement('li');row.textContent=label+' '+date+' · '+values.calls+'회 · 입력 '+values.input+' / 출력 '+values.output+' 토큰 · 사용 '+usd(values.charged)+' · 예약 '+usd(values.held)+' · 한도 '+usd(cap);usage.append(row);
  }
}
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  const action=event.submitter?.value??'read';
  if(action==='save'&&(!saved||save.disabled))return;
  if(action==='limit'&&(!saved||saveLimit.disabled||!limit.reportValidity()))return;
  const draft={master:master.checked,voice:master.checked&&voice.checked,limit:limit.valueAsNumber};
  const token=localToken.value;localToken.value='';
  busy=true;render();status.textContent='처리 중…';
  let read=null;
  try{
    const {sessionKey}=await sessionConfig();
    const identity=sessionKey?await sessionAuthorization():{authorization:'Bearer '+token};
    const target=await gatewayTarget('admin'),headers={...target.headers,...identity,'content-type':'application/json'},voiceHeaders={...identity,'content-type':'application/json'};
    read=async()=>{const [data,settings]=await Promise.all([request(target.url,headers),request('/ai-search/voice/admin',voiceHeaders,'GET',undefined,25000)]);apply(data,settings);};
    if(action==='save'){
      if(draft.master!==saved.master)await request(target.url,headers,'PUT',{enabled:draft.master});
      if(draft.voice!==saved.voice)await request('/ai-search/voice/admin',voiceHeaders,'PUT',{enabled:draft.voice},25000);
    }else if(action==='limit')await request(target.url,headers,'PUT',{visitorDailyLimit:draft.limit});
    await read();
    if(action==='save'&&(saved.master!==draft.master||saved.voice!==draft.voice))throw Error('요청한 설정과 저장된 상태가 다릅니다. 다시 확인해 주세요.');
    if(action==='limit'&&saved.limit!==draft.limit)throw Error('요청한 한도와 저장된 한도가 다릅니다. 다시 확인해 주세요.');
    status.textContent=action==='read'?'현재 설정을 조회했습니다.':action==='save'?'설정 저장 완료.':'검색 한도 저장 완료.';
  }catch(error){
    saved=null;master.checked=false;voice.checked=false;limit.value='';usage.replaceChildren();
    if(action!=='read'&&read){try{await read();status.textContent='일부 변경이 저장되지 않았을 수 있습니다. 표시된 현재 상태를 확인해 주세요.';}catch{status.textContent='저장 결과를 확인하지 못했습니다. 설정을 다시 조회해 주세요.';}}
    else status.textContent=error instanceof Error?error.message:'관리 요청을 처리하지 못했습니다.';
  }finally{busy=false;render();}
});
render();
