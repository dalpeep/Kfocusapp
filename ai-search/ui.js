import {attachVoiceSearch} from './voice.mjs?v=2';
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
    access:'회원가입 없이 무료로 이용하세요.',
    privacy:'연락처 등 개인정보는 입력하지 마세요.',submit:'검색',loading:'검색 중…',noResults:'공개 정보에서 일치하는 결과를 찾지 못했습니다.',
    eventsUnavailable:'현재 업소 이벤트 데이터에 연결할 수 없습니다.',communityEvent:'커뮤니티 행사',eventDetail:'행사 게시물',disclaimer:'표시된 정보 외의 조건은 확인되지 않았습니다.',unavailable:'AI 검색을 이용할 수 없습니다.',
    challenge:'자동화 방지 확인을 완료해 주세요.',general:'일반 검색',remaining:n=>'오늘 남은 AI 검색 '+n+'회',disabled:'현재 AI 검색이 꺼져 있습니다.',visitor_limit:'오늘의 검색 횟수를 모두 사용했습니다.',rate_limit:'연결 당 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.',budget:'AI 검색 예산 한도에 도달했습니다.',
    personal_data:'연락처와 링크를 지운 뒤 다시 검색해 주세요.',query:'검색어 길이와 입력을 확인해 주세요.',
    detail:'업소 상세',map:'지도',coupon:'쿠폰',event:'이벤트',business:'업소',ad:'광고',parking:'주차 가능',related:'관련 업소 · 요청하신 서비스 또는 조건은 확인이 필요합니다.',
    unverified:items=>'확인이 필요한 조건: '+items.join(' · '), conditions:{schedule:'영업시간',suitability:'가족·모임 적합 여부',price:'가격',facility:'시설',language:'이용 가능 언어',coverage:'보험 적용 여부'},
    region:'검색 지역',allRegions:'전체 서비스 지역',useLocation:'내 위치 사용',clearLocation:'위치 사용 끄기',locating:'위치를 확인하는 중…',locationReady:'가까운 순으로 검색합니다. 거리는 직선거리 근사값입니다.',locationDenied:'위치를 사용할 수 없어 선택한 지역으로 검색합니다.',
    distance:n=>'약 '+n.toFixed(1)+' mi · 직선거리',distanceUnknown:'거리 미확인',discountKind:'할인',promotion:'프로모션',period:'유효기간',unknownPeriod:'기간 미등록',emptyBenefit:'유효한 혜택을 찾지 못했습니다. 지역을 바꾸거나 일반 검색을 이용해 주세요.'},
  en:{heading:'Daltownmap AI Search',label:'Search businesses, coupons and events',example:'Example: Korean restaurants in Dallas with parking',
    access:'Free to use. No sign-up required.',
    privacy:'Keep contact details and other personal information out of searches.',submit:'Search',loading:'Searching…',noResults:'No matching public listings were found.',
    eventsUnavailable:'Business event data is currently unavailable.',communityEvent:'Community event',eventDetail:'Event post',disclaimer:'Conditions beyond the details shown are unverified.',unavailable:'AI search is currently unavailable.',
    challenge:'Complete the verification to search.',general:'Regular search',remaining:n=>n+' AI searches left today',disabled:'AI search is currently off.',visitor_limit:'You have reached today’s search limit.',rate_limit:'Too many requests from this connection. Try again later.',budget:'AI search has reached its budget limit.',
    personal_data:'Remove contact details and links, then try again.',query:'Check the length and characters of your query.',
    detail:'Business details',map:'Map',coupon:'Coupon',event:'Event',business:'Business',ad:'Sponsored',parking:'Parking available',related:'Related listing · Confirm the requested service or condition with the business.',
    unverified:items=>'Please confirm: '+items.join(' · '), conditions:{schedule:'opening hours',suitability:'suitability for families or groups',price:'prices',facility:'facilities',language:'language availability',coverage:'insurance acceptance'},
    region:'Search region',allRegions:'All service areas',useLocation:'Use my location',clearLocation:'Stop using location',locating:'Checking location…',locationReady:'Results are sorted by proximity. Distances are approximate straight-line distances.',locationDenied:'Location is unavailable. Searches use the selected region.',
    distance:n=>'About '+n.toFixed(1)+' mi straight line',distanceUnknown:'Distance unavailable',discountKind:'Discount',promotion:'Promotion',period:'Validity',unknownPeriod:'Dates not listed',emptyBenefit:'No current benefits found. Try another region or regular search.'}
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
const region=byId('search-region');
const useLocation=byId('use-location');
let point;
let locationState;
try{const selected=localStorage.getItem('region');if(['dallas','colorado'].includes(selected))region.value=selected;}catch{}

function validity(row,m){
  if(row.kind==='business')return '';
  const translateDate=value=>{
    if(!value||/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
    const date=new Date(value);
    return Number.isFinite(date.getTime())?new Intl.DateTimeFormat(lang.value,{timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'}).format(date):'';
  };
  const range=[translateDate(row.activeFrom),translateDate(row.activeUntil)].filter(Boolean).join(' – ');
  return [m.period+' · '+(range||m.unknownPeriod),row.dailyHours?.join('–')].filter(Boolean).join(' · ');
}
const reportedAds=new Set();
const adVisibility=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    reportAd(entry.target.dataset.adReceipt,'impression');
    adVisibility.unobserve(entry.target);
  }
},{threshold:0.5}):null;
function reportAd(ticket,action) {
  const key=action+':'+ticket;
  if(reportedAds.has(key)) return Promise.resolve();
  reportedAds.add(key);
  return fetch('/ai-search/visitor/visit',{method:'POST',credentials:'same-origin',keepalive:true,
    headers:{'content-type':'application/json'},body:JSON.stringify({ad:{ticket,action}})}).catch(()=>{});
}
function render() {
  const m = messages[lang.value];
  document.documentElement.lang=lang.value;
  for (const id of ['heading','access','privacy','submit']) byId(id).textContent=m[id];
  document.title=m.heading;
  byId('query-label').textContent=m.label;
  query.placeholder=m.example;
  byId('region-label').textContent=m.region;
  byId('region-all').textContent=m.allRegions;
  useLocation.textContent=point?m.clearLocation:m.useLocation;
  byId('location-status').textContent=m[locationState]??'';
  byId('general-search').textContent=m.general;
  byId('remaining').textContent=Number.isInteger(remaining)?m.remaining(remaining):'';
  const unverified=(data?.unverifiedConditions??[]).map(key=>m.conditions[key]).filter(Boolean);
  status.textContent=[data?.eventsUnavailable?m.eventsUnavailable:'',
    data?.results.length && unverified.length ? m.unverified(unverified) : '',
    data?.eventsUnavailable && !data?.communityEventsAvailable && state==='noResults' ? '' : m[state]].filter(Boolean).join(' ');
  results.replaceChildren();
  adVisibility?.disconnect();
  const ads=byId('sponsored-results');
  ads.replaceChildren();
  byId('sponsored').hidden=!data?.ads?.length;
  const sponsoredLabel=lang.value==='en'?'Sponsored':'광고';
  byId('sponsored-label').textContent=sponsoredLabel;
  for (const row of [...data?.ads??[],...data?.results??[]]) {
    const item=document.createElement('li');
    if(row.kind!=='communityEvent'){
      const photo=document.createElement('img');
      photo.className='ai-result-photo';
      photo.alt='';
      photo.loading='lazy';
      photo.referrerPolicy='no-referrer';
      photo.src=row.image||'/assets/kfocus-icon.png';
      if(!row.image) photo.classList.add('ai-placeholder');
      photo.addEventListener('error',()=>{photo.classList.add('ai-placeholder');photo.src='/assets/kfocus-icon.png';},{once:true});
      item.append(photo);
    }
    const card=document.createElement('article');
    const title=document.createElement('strong');
    title.textContent=(lang.value==='en'&&row.nameEn)||row.name;
    card.append(title);
    const details=document.createElement('p');
    details.textContent=[row.kind==='discount'?m.discountKind:m[row.kind],row.kind==='business'?'':row.businessName,row.address,row.benefitText||row.discount,
      data.locationUsed?(Number.isFinite(row.distanceMiles)?m.distance(row.distanceMiles):m.distanceUnknown):'',validity(row,m),row.adReceipt?sponsoredLabel:row.sponsored?m.ad:'',
      row.verifiedParking?m.parking:'',row.related?m.related:''].filter(Boolean).join(' · ');
    card.append(details);
    const links=document.createElement('div');
    links.className='ai-result-links';
    for (const [path,label] of [[row.detail,m.detail],[row.map,m.map],[row.offer,m.coupon],[row.eventDetail,m.eventDetail]]) {
      if (!path) continue;
      const link=document.createElement('a');
      link.href=new URL(path,data.site);
      link.textContent=label;
      if (row.adReceipt) link.addEventListener('click',()=>{
        void reportAd(row.adReceipt,'impression');
        void reportAd(row.adReceipt,'click');
      });
      links.append(link);
    }
    card.append(links);
    item.append(card);
    if (row.adReceipt) {
      ads.append(item);
      item.dataset.adReceipt=row.adReceipt;
      if (adVisibility) adVisibility.observe(item);
      else void reportAd(row.adReceipt,'impression');
    } else results.append(item);
  }
}
if (new URLSearchParams(location.search).get('lang')==='en') lang.value='en';
const voice=attachVoiceSearch({input:query,form:byId('search'),getLanguage:()=>lang.value});
lang.addEventListener('change',()=>{voice.syncLanguage();render();});
useLocation.addEventListener('click',()=>{
  if(point){point=undefined;locationState=undefined;render();return;}
  if(!navigator.geolocation){locationState='locationDenied';render();return;}
  useLocation.disabled=true;
  locationState='locating';render();
  navigator.geolocation.getCurrentPosition(({coords})=>{
    point={lat:Math.round(coords.latitude*100)/100,lng:Math.round(coords.longitude*100)/100};
    locationState='locationReady';useLocation.disabled=false;render();
  },()=>{locationState='locationDenied';useLocation.disabled=false;render();},{enableHighAccuracy:false,timeout:9000,maximumAge:300000});
});
byId('search').addEventListener('submit',async event=>{
  event.preventDefault();
  button.disabled=true;
  data=undefined;
  state='loading';
  render();
  try {
    const payload={query:query.value,request_id:crypto.randomUUID(),...(point?{location:point}:{}),...(region.value?{region:region.value}:{})};
    async function search() {
      const response=await visitorRequest('search',payload);
      const result=await response.json();
      if (response.ok) {
        data=result;
        remaining=result.remaining;
        state=data.results.length?'disclaimer':data.benefitSearch?'emptyBenefit':'noResults';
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

const handoffKey='daltownmap.ai-search.handoff.v1';
const fragment=new URLSearchParams(location.hash.slice(1));
let incoming=fragment.get('ask');
let fromHomepage=false;
if(incoming!==null) history.replaceState(history.state,'',location.pathname+location.search);
try {
  const handoff=JSON.parse(sessionStorage.getItem(handoffKey));
  sessionStorage.removeItem(handoffKey);
  const age=Date.now()-handoff?.timestamp;
  if(typeof handoff?.query==='string' && age>=0 && age<120000){
    incoming=handoff.query;
    fromHomepage=true;
  }
} catch { /* An unavailable session store does not prevent manually entering a query. */ }
if(incoming && incoming.length<=256){
  query.value=incoming;
  if(fromHomepage) byId('search').requestSubmit();
}
