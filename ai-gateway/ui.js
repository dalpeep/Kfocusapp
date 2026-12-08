let challengeScript;
let widget;

async function showChallenge(language,onVerified,onError) {
  const response=await fetch('/ai-search/visitor-config.json',{cache:'no-store'});
  if (!response.ok) throw new Error('Unavailable');
  const {siteKey}=await response.json();
  if (typeof siteKey!=='string' || !/^[a-zA-Z0-9_-]{10,100}$/.test(siteKey)) throw new Error('Unavailable');
  challengeScript ??= new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload=resolve;
    script.onerror=reject;
    document.head.append(script);
  }).catch(error=>{challengeScript=undefined;throw error;});
  await challengeScript;
  if (widget!==undefined) window.turnstile.remove(widget);
  widget=window.turnstile.render('#visitor-challenge',{
    sitekey:siteKey,action:'ai_search_visitor',language,appearance:'interaction-only',callback:onVerified,
    'error-callback':onError,'timeout-callback':onError
  });
}

function visitorRequest(route,value) {
  return fetch('/ai-search/visitor/'+route,{method:'POST',credentials:'same-origin',
    headers:{'content-type':'application/json'},body:JSON.stringify(value),signal:AbortSignal.timeout(17000)});
}

const messages = {
  ko:{heading:'달타운맵 AI 검색',label:'업소, 쿠폰, 이벤트 검색',example:'예: 달라스 한식당 주차 가능한 곳',
    privacy:'연락처 등 개인정보는 입력하지 마세요.',submit:'검색',loading:'검색 중…',noResults:'공개 정보에서 일치하는 결과를 찾지 못했습니다.',
    eventsUnavailable:'현재 업소 이벤트 데이터에 연결할 수 없습니다.',communityEvent:'커뮤니티 행사',eventDetail:'행사 게시물',disclaimer:'표시된 정보 외의 조건은 확인되지 않았습니다.',unavailable:'AI 검색을 이용할 수 없습니다.',
    challenge:'자동화 방지 확인을 완료해 주세요.',general:'일반 검색',remaining:n=>'오늘 남은 AI 검색 '+n+'회',disabled:'현재 AI 검색이 꺼져 있습니다.',visitor_limit:'오늘의 검색 횟수를 모두 사용했습니다.',rate_limit:'연결 당 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.',budget:'AI 검색 예산 한도에 도달했습니다.',
    personal_data:'연락처와 링크를 지운 뒤 다시 검색해 주세요.',query:'검색어 길이와 입력을 확인해 주세요.',
    detail:'업소 상세',map:'지도',coupon:'쿠폰',event:'이벤트',business:'업소',ad:'광고',parking:'주차 가능'},
  en:{heading:'Daltownmap AI Search',label:'Search businesses, coupons and events',example:'Example: Korean restaurants in Dallas with parking',
    privacy:'Keep contact details and other personal information out of searches.',submit:'Search',loading:'Searching…',noResults:'No matching public listings were found.',
    eventsUnavailable:'Business event data is currently unavailable.',communityEvent:'Community event',eventDetail:'Event post',disclaimer:'Conditions beyond the details shown are unverified.',unavailable:'AI search is currently unavailable.',
    challenge:'Complete the verification to search.',general:'Regular search',remaining:n=>n+' AI searches left today',disabled:'AI search is currently off.',visitor_limit:'You have reached today’s search limit.',rate_limit:'Too many requests from this connection. Try again later.',budget:'AI search has reached its budget limit.',
    personal_data:'Remove contact details and links, then try again.',query:'Check the length and characters of your query.',
    detail:'Business details',map:'Map',coupon:'Coupon',event:'Event',business:'Business',ad:'Sponsored',parking:'Parking available'}
};
const byId = id=>document.getElementById(id);
const lang = byId('language');
const query = byId('query');
const results = byId('results');
const button = byId('submit');
const status = byId('status');
let state;
let data;
let remaining;
const dailyLimitCode='visitor_limit';
function render() {
  const m = messages[lang.value];
  document.documentElement.lang=lang.value;
  for (const id of ['heading','privacy','submit']) byId(id).textContent=m[id];
  byId('query-label').textContent=m.label;
  query.placeholder=m.example;
  byId('general-search').textContent=m.general;
  byId('remaining').textContent=Number.isInteger(remaining)?m.remaining(remaining):'';
  status.textContent=[data?.eventsUnavailable?m.eventsUnavailable:'',
    data?.eventsUnavailable && !data?.communityEventsAvailable && state==='noResults' ? '' : m[state]].filter(Boolean).join(' ');
  results.replaceChildren();
  for (const row of data?.results??[]) {
    const item=document.createElement('li');
    const title=document.createElement('strong');
    title.textContent=(lang.value==='en'&&row.nameEn)||row.name;
    item.append(title);
    const details=document.createElement('p');
    details.textContent=[m[row.kind],row.kind==='business'?'':row.businessName,row.address,row.discount,row.sponsored?m.ad:'',
      row.verifiedParking?m.parking:''].filter(Boolean).join(' · ');
    item.append(details);
    for (const [path,label] of [[row.detail,m.detail],[row.map,m.map],[row.offer,m.coupon],[row.eventDetail,m.eventDetail]]) {
      if (!path) continue;
      const link=document.createElement('a');
      link.href=new URL(path,data.site);
      link.textContent=label;
      item.append(link);
    }
    results.append(item);
  }
}
if (new URLSearchParams(location.search).get('lang')==='en') lang.value='en';
lang.addEventListener('change',render);
byId('search').addEventListener('submit',async event=>{
  event.preventDefault();
  button.disabled=true;
  data=undefined;
  state='loading';
  render();
  try {
    const payload={query:query.value,request_id:crypto.randomUUID()};
    async function search() {
      const response=await visitorRequest('search',payload);
      const result=await response.json();
      if (response.ok) {
        data=result;
        remaining=result.remaining;
        state=data.results.length?'disclaimer':'noResults';
      } else if (result.error===dailyLimitCode) {
        remaining=0;
        state='visitor_limit';
      } else if (result.error!=='visitor_required') {
        state=Object.hasOwn(messages.en,result.error)?result.error:'unavailable';
      }
      return result.error;
    }
    if (await search()==='visitor_required') {
      state='challenge';
      await showChallenge(lang.value,async token=>{
        button.disabled=true;
        try {
          const issued=await visitorRequest('visit',{challenge:token});
          if (!issued.ok || await search()==='visitor_required') state='unavailable';
          if (widget!==undefined) window.turnstile.remove(widget);
          widget=undefined;
        } catch { state='unavailable'; }
        finally { button.disabled=false; render(); }
      },()=>{state='challenge';render();});
    }
  } catch { state='unavailable'; }
  finally { button.disabled=false; render(); }
});
render();
