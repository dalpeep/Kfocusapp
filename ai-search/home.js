const handoffKey='daltownmap.ai-search.handoff.v1';
const form=document.querySelector('#dtm-ai-home-form');
const input=document.querySelector('#dtm-ai-home-query');
const toggle=document.querySelector('#dtm-ai-language');
const examples=document.querySelector('#dtm-ai-examples');
const copy={
  ko:{title:'AI 검색',access:'회원가입 없이 무료로 이용하세요.',submit:'AI 검색',label:'AI 검색어',toggle:'English',toggleLabel:'Switch search to English',
    examples:['주말에 가족끼리 갈 만한 식당','부모님 모시고 식사할 곳','집 에어컨이 고장 났어']},
  en:{title:'AI Search',access:'Free to use. No sign-up required.',submit:'AI Search',label:'Ask AI Search',toggle:'한국어',toggleLabel:'검색 언어를 한국어로 변경',
    examples:['Where can I take my family for dinner?', 'Places to eat with my parents','Who can fix my home air conditioner?']}
};
let language=new URLSearchParams(location.search).get('lang')==='en'?'en':'ko';
const destination=()=>'/ai-search/'+(language==='en'?'?lang=en':'');

function openSearch(value) {
  if (!value.trim()) return;
  let target=destination();
  try { sessionStorage.setItem(handoffKey,JSON.stringify({query:value,timestamp:Date.now()})); }
  catch { target+='#ask='+encodeURIComponent(value); }
  location.assign(target);
}

function render(){
  const text=copy[language];
  document.querySelector('.dtm-ai-home').lang=language;
  for(const item of document.querySelectorAll('[data-ai-text]'))item.textContent=text[item.dataset.aiText];
  for(const link of document.querySelectorAll('[data-ai-link]')){
    link.href=destination();
    link.setAttribute('aria-label',text.title);
  }
  input.placeholder=text.examples[0];
  input.setAttribute('aria-label',text.label);
  toggle.textContent=text.toggle;
  toggle.setAttribute('aria-label',text.toggleLabel);
  examples.replaceChildren(...text.examples.map(example=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=example;
    button.addEventListener('click',()=>openSearch(example));
    return button;
  }));
}

toggle.addEventListener('click',()=>{language=language==='ko'?'en':'ko';render();});
form.addEventListener('submit',event=>{event.preventDefault();openSearch(input.value);});
render();
