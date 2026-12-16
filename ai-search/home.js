import {attachVoiceSearch} from './voice.mjs?v=1';
import {rainyWeather,searchExamples} from './suggestions.mjs?v=186-location';

const handoffKey='daltownmap.ai-search.handoff.v1';
const form=document.querySelector('#dtm-ai-home-form');
const input=document.querySelector('#dtm-ai-home-query');
const toggle=document.querySelector('#dtm-ai-language');
const examples=document.querySelector('#dtm-ai-examples');
const refresh=document.querySelector('#dtm-ai-refresh');
const copy={
  ko:{title:'AI 검색',access:'회원가입 없이 무료로 이용하세요.',submit:'AI 검색',label:'AI 검색어',toggle:'English',toggleLabel:'Switch search to English',refresh:'바꾸기',refreshLabel:'추천 검색어 바꾸기',placeholder:'찾고 싶은 업소나 행사를 입력하세요'},
  en:{title:'AI Search',access:'Free to use. No sign-up required.',submit:'AI Search',label:'Ask AI Search',toggle:'한국어',toggleLabel:'검색 언어를 한국어로 변경',refresh:'Refresh',refreshLabel:'Refresh suggested searches',placeholder:'Search for a business or event'}
};
let language=new URLSearchParams(location.search).get('lang')==='en'?'en':'ko';
const voice=attachVoiceSearch({input,form,getLanguage:()=>language});
const destination=()=>'/ai-search/'+(language==='en'?'?lang=en':'');

function openSearch(value) {
  if (!value.trim()) return;
  let target=destination();
  try { sessionStorage.setItem(handoffKey,JSON.stringify({query:value,timestamp:Date.now()})); }
  catch { target+='#ask='+encodeURIComponent(value); }
  location.assign(target);
}

let rotation=0;
let previous=[];
function suggestions() {
  // Reuse the server-cached Dallas forecast already loaded for the home ticker.
  const weather=typeof p123ServerCoreItems==='undefined'?[]:p123ServerCoreItems;
  const dallas=typeof currentRegion==='undefined'||currentRegion==='dallas';
  const now=Date.now();
  const hasPromotion=items=>items.some(row=>row.promo_enabled===true && !!row.promo_text && window.DtmDallasTime?.periodActive(row.promo_start_at,row.promo_end_at,now));
  return searchExamples({now:new Date(),language,rotation,previous,rain:dallas&&weather.some(rainyWeather),
    event:dallas&&typeof v245EventPostCount==='function'&&v245EventPostCount()>0,
    coupon:dallas&&typeof v245RegularCoupons==='function'&&v245RegularCoupons().length>0,
    discount:dallas&&typeof activeDiscountBusinessIds==='function'&&activeDiscountBusinessIds(now).size>0,
    promotion:dallas&&((typeof businesses!=='undefined'&&hasPromotion(businesses.map(b=>b.map_promotion?{promo_enabled:b.map_promotion.enabled,promo_text:b.map_promotion.text,promo_start_at:b.map_promotion.start_at,promo_end_at:b.map_promotion.end_at}:b)))||(typeof slideRows!=='undefined'&&hasPromotion(slideRows)))});
}
function render(){
  voice.syncLanguage();
  const text=copy[language];
  document.querySelector('.dtm-ai-home').lang=language;
  for(const item of document.querySelectorAll('[data-ai-text]'))item.textContent=text[item.dataset.aiText];
  for(const link of document.querySelectorAll('[data-ai-link]')){
    link.href=destination();
    link.setAttribute('aria-label',text.title);
  }
  input.placeholder=text.placeholder;
  refresh.setAttribute('aria-label',text.refreshLabel);
  input.setAttribute('aria-label',text.label);
  toggle.textContent=text.toggle;
  toggle.setAttribute('aria-label',text.toggleLabel);
  const next=suggestions();
  if(next.every((phrase,index)=>examples.children[index]?.textContent===phrase))return;
  examples.replaceChildren(...next.map(example=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=example;
    button.addEventListener('click',()=>openSearch(example));
    return button;
  }));
}

toggle.addEventListener('click',()=>{language=language==='ko'?'en':'ko';render();});
refresh.addEventListener('click',()=>{
  previous=[...examples.children].map(item=>item.textContent);
  rotation++;
  render();
});
form.addEventListener('submit',event=>{event.preventDefault();openSearch(input.value);});
render();
for(const delay of [1200,4000,10000])setTimeout(render,delay);
setInterval(()=>{if(!document.hidden)render();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)render();});
