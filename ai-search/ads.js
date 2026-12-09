import {gatewayTarget,sessionAuthorization} from './session.js';

const el=id=>document.getElementById(id);
const form=el('campaign'),select=el('campaigns'),business=el('business_id'),status=el('ad-status'),report=el('report');
let campaigns=[],businesses=[];
async function request(operation,payload={}) {
  const [target,auth]=await Promise.all([gatewayTarget('admin'),sessionAuthorization()]);
  if (!auth.authorization) throw new Error('관리자 로그인 후 다시 시도해 주세요.');
  const response=await fetch(target.url,{method:'PUT',headers:{...target.headers,...auth,'content-type':'application/json'},
    body:JSON.stringify({ads:{operation,payload}})});
  if (!response.ok) throw new Error(response.status===403?'광고 관리 권한 또는 업소 관할을 확인해 주세요.':
    response.status===400?'키워드, 금액, 기간 및 업소 정보를 확인해 주세요.':'광고 정보를 불러오지 못했습니다.');
  return response.json();
}
function scope() {
  const row=businesses.find(row=>row.id===business.value);
  el('business-scope').textContent=row?[row.region,row.category].join(' · '):'';
  return row;
}
function localDate(value) {
  if (!value) return '';
  const date=new Date(value);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function edit() {
  const item=campaigns.find(row=>row.id===select.value);
  form.reset();
  report.replaceChildren();
  for (const key of ['business_id','intent','priority']) if (item) el(key).value=item[key];
  for (const key of ['keywords_ko','keywords_en']) el(key).value=item?.[key].join(', ')??'';
  for (const key of ['starts_at','ends_at']) el(key).value=localDate(item?.[key]);
  el('contract').value=(item?.contract_cents??0)/100;
  el('enabled').checked=item?.enabled??false;
  for (const key of ['preview','stats']) el(key).disabled=!item;
  scope();
}
async function refresh(id='') {
  campaigns=await request('list');
  const state=row=>!row.enabled?'중지':Date.parse(row.ends_at)<=Date.now()?'종료':
    Date.parse(row.starts_at)>Date.now()?'예약':'기간 내';
  select.replaceChildren(new Option('새 광고',''),...campaigns.map(row=>new Option(
    [businesses.find(entry=>entry.id===row.business_id)?.name??row.business_id,row.intent,state(row)].join(' · '),row.id)));
  select.value=id;
  edit();
}
function error(err) { status.textContent=err.message; }
business.addEventListener('change',scope);
select.addEventListener('change',edit);
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const row=scope();
  if (!row) return;
  el('save').disabled=true;
  try {
    const payload={id:select.value,business_id:row.id,region:row.region,category:row.category,
      intent:el('intent').value,priority:Number(el('priority').value),
      contract_cents:Math.round(Number(el('contract').value)*100),enabled:el('enabled').checked};
    for (const key of ['keywords_ko','keywords_en']) payload[key]=el(key).value.split(',').map(value=>value.trim()).filter(Boolean);
    for (const key of ['starts_at','ends_at']) payload[key]=new Date(el(key).value).toISOString();
    const saved=await request('save',payload);
    await refresh(saved.id);
    status.textContent='저장했습니다.';
  } catch(err) { error(err); }
  finally { el('save').disabled=false; }
});
el('stats').addEventListener('click',async()=>{
  try {
    const data=await request('stats',{id:select.value,since:el('since').value,until:el('until').value});
    report.textContent='선택 기간(기본 최근 30일, UTC) · 노출 '+data.impressions+' · 클릭 '+data.clicks+' · 클릭률 '+data.ctr+'%';
  } catch(err) { error(err); }
});
el('preview').addEventListener('click',async()=>{
  try {
    const data=await request('preview',{id:select.value});
    const card=document.createElement('article');
    const badge=document.createElement('strong');
    badge.textContent='광고 / Sponsored';
    const title=document.createElement('p');
    title.textContent=[data.name,data.category,data.region].filter(Boolean).join(' · ');
    const state=document.createElement('p');
    state.textContent=data.eligible?'현재 노출 가능한 캠페인입니다. 실제 노출은 검색 조건과 광고 기능 활성화 여부에 따릅니다.':'현재 노출 가능 기간 또는 업소 조건에 해당하지 않습니다.';
    card.append(badge,title,state);
    report.replaceChildren(card);
  } catch(err) { error(err); }
});
try {
  businesses=await request('businesses');
  business.replaceChildren(new Option('업소 선택',''),...businesses.map(row=>new Option(row.name+' · '+row.region,row.id)));
  await refresh();
  form.hidden=false;
} catch(err) { error(err); }
