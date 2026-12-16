import {gatewayTarget,sessionConfig,sessionAuthorization} from './session.js';

const form = document.getElementById('admin');
const status = document.getElementById('status');
const usage = document.getElementById('usage');
const localToken=document.getElementById('token');
const master=document.getElementById('search-enabled'),voice=document.getElementById('voice-enabled'),save=document.getElementById('save-settings'),voiceInfo=document.getElementById('voice-info');
let loaded=false;
master.addEventListener('change',()=>{voice.disabled=!master.checked;});
sessionConfig().then(({sessionKey})=>{
  if (sessionKey) {
    localToken.hidden=true;
    document.getElementById('token-label').hidden=true;
  }
}).catch(()=>{});
const usd = value=>'$'+(value/1_000_000).toFixed(6);
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const action=event.submitter?.value ?? 'read';
  const limit=document.getElementById('visitor-limit');
  if (action==='limit' && (!limit.value || !limit.reportValidity())) return;
  const token=localToken.value;
  localToken.value='';
  usage.replaceChildren();
  for(const button of form.querySelectorAll('button')) button.disabled=true;
  status.textContent='처리 중…';
  try {
    const {sessionKey}=await sessionConfig();
    const identity=sessionKey ? await sessionAuthorization() : {authorization:'Bearer '+token};
    const target=await gatewayTarget('admin');
    const headers={...target.headers,...identity,'content-type':'application/json'};
    if(action==='save'&&!loaded)return;
    const response=await fetch(target.url,{headers,method:action==='read'?'GET':'PUT',
      body:action==='read'?undefined:JSON.stringify(action==='limit'?{visitorDailyLimit:limit.valueAsNumber}:{enabled:master.checked}),signal:AbortSignal.timeout(8000)});
    if (response.status===401) { status.textContent='기존 관리자 계정으로 로그인해 주세요.'; return; }
    if (response.status===403) { status.textContent='전체 관리자 권한이 필요합니다.'; return; }
    if (!response.ok) throw new Error();
    const data=await response.json();
    const vr=await fetch('/ai-search/voice/admin',{headers:identity,method:action==='save'?'PUT':'GET',...(action==='save'?{headers:{...identity,'content-type':'application/json'},body:JSON.stringify({enabled:voice.checked})}:{}),signal:AbortSignal.timeout(15000)});
    if(!vr.ok)throw new Error('voice config');
    const settings=await vr.json();
    master.checked=data.enabled===true;voice.checked=settings.enabled===true;loaded=true;master.disabled=false;voice.disabled=!master.checked||!settings.providerReady;save.disabled=false;
    voiceInfo.textContent=!settings.providerReady?'음성 API 키를 사용할 수 없습니다.':voice.checked&&master.checked?'문자 및 음성 검색 제공':'음성 검색 숨김 · 음성 API 차단';
    if (Number.isInteger(data.visitorDailyLimit)) limit.value=data.visitorDailyLimit;
    status.textContent=data.enabled?'AI 검색이 켜져 있습니다.':'AI 검색이 꺼져 있습니다.';
    for (const [label,date,values,limit] of [['일간',data.day,data.daily,data.limits.daily],['월간',data.month,data.monthly,data.limits.monthly]]) {
      const row=document.createElement('li');
      row.textContent=label+' '+date+' · '+values.calls+'회 · 입력 '+values.input+' / 출력 '+values.output+
        ' 토큰 · 사용 '+usd(values.charged)+' · 예약 '+usd(values.held)+' · 한도 '+usd(limit);
      usage.append(row);
    }
  } catch { status.textContent='관리 요청을 처리하지 못했습니다.'; }
  finally { for(const button of form.querySelectorAll('button')) button.disabled=false; save.disabled=!loaded; }
});

