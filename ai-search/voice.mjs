// Browser-provided speech recognition; no audio upload or AI call from this module.
const COPY={
  ko:{start:'음성 검색',stop:'음성 입력 종료',listening:'듣고 있습니다. 검색할 내용을 말씀해 주세요.',processing:'음성을 확인하고 있습니다.',ready:'음성 입력 완료. 내용을 확인한 후 검색을 누르세요.',denied:'마이크 권한을 허용하거나 직접 입력해 주세요.',error:'음성을 인식하지 못했습니다. 다시 시도하거나 직접 입력해 주세요.',empty:'인식된 음성이 없습니다. 다시 시도해 주세요.',notice:'음성 AI 검색: 마이크를 눌러 원하는 곳을 말해 보세요. 예: 오늘 쿠폰이 있는 곳. 음성 인식은 브라우저 서비스에서 처리될 수 있습니다.',keyboard:'음성 AI 검색: 아이폰·아이패드는 검색창을 누른 후 키보드의 마이크를 이용하세요.',keyboardActive:'키보드의 마이크를 눌러 말씀하신 후 검색을 누르세요. 마이크가 없다면 설정 → 일반 → 키보드 → 받아쓰기 활성화를 확인하세요.',unsupported:'이 브라우저에서는 음성 검색을 지원하지 않습니다. 키보드 음성 입력을 이용해 주세요.'},
  en:{start:'Voice search',stop:'Finish voice input',listening:'Listening. Speak your search query.',processing:'Processing speech…',ready:'Voice input ready. Review it, then press Search.',denied:'Allow microphone access or type your search.',error:'Speech recognition failed. Try again or type your search.',empty:'No speech recognized. Try again.',notice:'AI voice search: Tap the microphone and say what you’re looking for, such as places with coupons today. Speech may be processed by your browser’s recognition service.',keyboard:'AI voice search: On iPhone or iPad, tap the search field and use the keyboard microphone.',keyboardActive:'Tap the keyboard microphone, speak, then press Search. If missing, enable Dictation in Settings → General → Keyboard.',unsupported:'Voice search is not supported here. Use keyboard dictation or type.'}
};

export function attachVoiceSearch({input,form,getLanguage,host=window,doc=document}){
  // On iOS/iPadOS use the OS keyboard dictation rather than starting a WebKit speech session.
  const nav=host.navigator||{};
  const appleMobile=/iPhone|iPad|iPod/i.test(nav.userAgent||'')||(/Mac/i.test(nav.platform||nav.userAgent||'')&&(nav.maxTouchPoints||0)>1);
  const recognitionType=appleMobile?null:(host.SpeechRecognition||host.webkitSpeechRecognition);
  const mic=doc.createElement('button');
  mic.type='button';mic.className='dtm-voice-button';mic.hidden=true;
  mic.innerHTML='<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"></rect><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"></path></svg>';
  const status=doc.createElement('p');
  status.className='dtm-voice-status';status.setAttribute('role','status');status.hidden=true;
  input.after(mic);form.after(status);
  let session=null,timer=null,message='notice',locale=getLanguage()==='en'?'en':'ko';
  const words=()=>COPY[locale];
  const refresh=()=>{
    mic.hidden=false;
    mic.disabled=!recognitionType&&!appleMobile;
    mic.setAttribute('aria-label',words()[session?'stop':'start']);
    mic.setAttribute('aria-pressed',String(!!session));
    mic.title=words()[appleMobile?'keyboard':!recognitionType?'unsupported':session?'stop':'start'];
    status.hidden=false;
    status.textContent=words()[appleMobile?(message==='keyboardActive'?'keyboardActive':'keyboard'):recognitionType?message:'unsupported'];
  };
  const clearTimer=()=>{if(timer!==null){host.clearTimeout(timer);timer=null;}};
  function cancel(){
    const old=session;session=null;clearTimer();
    if(old){try{old.abort();}catch{}}
    message='notice';refresh();
  }
  function finish(current,key){
    if(session!==current)return;
    session=null;clearTimer();message=key;refresh();
  }
  function stop(current){
    if(session!==current)return;
    message='processing';refresh();clearTimer();
    timer=host.setTimeout(()=>{if(session===current){finish(current,'error');try{current.abort();}catch{}}},4000);
    try{current.stop();}catch{finish(current,'error');try{current.abort();}catch{}}
  }
  mic.addEventListener('click',()=>{
    if(appleMobile){
      message='keyboardActive';refresh();
      input.focus(); // Synchronous user gesture opens the native keyboard.
      return;
    }
    if(!recognitionType)return;
    if(session){stop(session);return;}
    try{
      const current=new recognitionType();
      session=current;current.lang=locale==='en'?'en-US':'ko-KR';current.continuous=false;current.interimResults=false;current.maxAlternatives=1;
      let gotResult=false;
      current.onresult=event=>{
        if(session!==current)return;
        const transcript=Array.from(event.results).filter(result=>result.isFinal).map(result=>result[0]?.transcript||'').join(' ').trim();
        if(!transcript)return;
        gotResult=true;
        const limit=input.maxLength>0?input.maxLength:256;
        input.value=transcript.slice(0,limit);
        // Keep recognition separate from submission: the user reviews the text first.
        finish(current,'ready');
      };
      current.onerror=event=>finish(current,['not-allowed','service-not-allowed','audio-capture'].includes(event.error)?'denied':event.error==='no-speech'?'empty':'error');
      current.onend=()=>{if(!gotResult)finish(current,'empty');};
      message='listening';refresh();
      timer=host.setTimeout(()=>stop(current),15000);
      current.start();
    }catch{if(session){const current=session;finish(current,'error');try{current.abort();}catch{}}else{message='error';refresh();}}
  });
  input.addEventListener('input',()=>{if(session)cancel();});
  form.addEventListener('submit',()=>{if(session)cancel();},true);
  host.addEventListener('pagehide',()=>{if(session)cancel();});
  refresh();
  return {syncLanguage(){const next=getLanguage()==='en'?'en':'ko';if(next!==locale){cancel();locale=next;refresh();}},cancel};
}
