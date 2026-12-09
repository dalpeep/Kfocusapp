const recipes={
  rain:[['비 오는 날 들를 카페','Coffee shops for a rainy day'],['비 오는 날 가볼 만한 실내 활동','Indoor activities for a rainy day'],['비 오는 날 따뜻한 커피 마실 곳','Where to get a warm coffee on a rainy day']],
  weekend:[['주말에 가족끼리 갈 만한 식당','Where can I take my family for dinner this weekend?'],['주말에 부모님 모시고 식사할 곳','Places to eat with my parents this weekend'],['주말 가족 외식할 곳 추천','Recommend restaurants for a family outing this weekend']],
  lunch:[['오늘 점심에 식사할 곳','Where can I eat lunch today?'],['점심에 갈 만한 한식당','Korean restaurants for lunch'],['동료들과 점심 식사할 곳','Where to have lunch with coworkers']],
  morning:[['아침에 들를 카페를 찾아줘','Find a coffee shop for the morning'],['오늘 아침 식사할 곳','Where can I get breakfast today?']],
  evening:[['저녁에 친구들과 모일 식당','Restaurants for dinner with friends'],['오늘 저녁에 갈 식당 추천','Recommend a place for dinner tonight']],
  weekday:[['평일에 동료와 식사할 곳','Find a restaurant for a weekday meal'],['퇴근하고 들를 카페','Coffee shops for after work']],
  spring:[['봄에 산책하고 들를 카페','Coffee shops to visit after a spring walk'],['봄나들이 다음에 갈 식당','Restaurants to visit after a spring outing']],
  summer:[['더운 날 시원하게 쉬어 갈 카페','Cafes for a break on a hot day'],['여름에 갈 만한 실내 활동','Find indoor activities for summer']],
  fall:[['가을에 친구들과 만날 카페','Cafes to meet friends this fall'],['가을 나들이 마치고 갈 식당','Restaurants after a fall outing']],
  winter:[['추운 날 따뜻한 음식 먹을 식당','Restaurants for a warm meal on a cold day'],['겨울에 따뜻한 커피 마실 곳','Where can I get a warm coffee this winter?']],
  event:[['현재 진행 중인 이벤트','Events happening now'],['이번 주말 행사','Events this weekend'],['내 주변 행사','Events near me']],
  coupon:[['오늘 사용 가능한 쿠폰','Coupons I can use today'],['내 주변 쿠폰','Coupons near me'],['쿠폰이 있는 식당','Restaurants with coupons']]
};

const topics={
  dining:[['한식당','Korean restaurants'],['식당','Restaurants']],
  cafe:[['카페','Coffee'],['베이커리','Bakery']],
  shopping:[['마트','H Mart'],['아트박스','ARTBOX']],
  medicine:[['내과 찾아줘','Find an internal medicine clinic'],['안과 찾아줘','Find an eye doctor']],
  realEstate:[['부동산 중개업체 추천','Find a real estate agent'],['모기지 상담할 곳','Find a mortgage lender']],
  legal:[['이민 변호사 찾아줘','Find an immigration lawyer'],['법률 상담할 변호사 찾아줘','Find a lawyer']],
  insurance:[['보험 상담할 업체','Find an insurance agency'],['보험 업체 추천','Recommend an insurance agency']],
  construction:[['지붕 수리 업체 추천','Find roof repair services'],['건축 업체 찾아줘','Find a general contractor']],
  beauty:[['미용실 찾아줘','Find a hair salon'],['머리 자를 곳 추천','Find a place for a haircut']],
  health:[['치과','Dentist'],['치아 교정','Orthodontics']],
  services:[['청소','Cleaning'],['집 에어컨이 고장 났어','Who can fix my home air conditioner?']],
  automotive:[['자동차정비','Auto Repair'],['차량 수리 업체','Car mechanic']],
  education:[['교육 학원','C2 Education'],['학원','Education']],
  business:[['회계사','CPA'],['저렴하게 명함을 만들고 싶어','I want affordable business cards']],
  event:recipes.event,
  coupon:recipes.coupon,
  discount:[['현재 할인 중인 업소','Current discounts nearby'],['내 주변 할인','Discounts near me']],
  promotion:[['내 주변 프로모션','Promotions near me'],['현재 진행 중인 프로모션','Current promotions']]
};
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',month:'numeric',day:'numeric',hour:'numeric',hourCycle:'h23'});
export function chicagoContext(now) {
  const parts=Object.fromEntries(clock.formatToParts(now).map(({type,value})=>[type,value]));
  const month=Number(parts.month);
  const hour=Number(parts.hour);
  return {
    day:Number(parts.day),month,hour,weekend:['Sat','Sun'].includes(parts.weekday),
    time:hour<11?'morning':hour<15?'lunch':hour>=17?'evening':'weekday',
    season:month<3||month===12?'winter':month<6?'spring':month<9?'summer':'fall'
  };
}

export function rainyWeather(item) {
  if(item?.category!=='weather'||item.server_core!==true)return false;
  try{
    const url=new URL(item.source_url);
    if(url.protocol!=='https:'||!/(^|\.)weather\.gov$/.test(url.hostname))return false;
  }catch{return false;}
  const current=[item.title,item.summary].filter(Boolean).join(' ');
  return /\b(?:rain|showers?|thunderstorms?|drizzle)\b|비가\s*(?:내리|오)|강우|소나기|뇌우|비\s*(?:가능성|예보)/i.test(current) &&
    !/\b(?:no|without) (?:rain|showers)\b|(?:강우|비)\s*(?:없|가능성\s*없)/i.test(current);
}

export function searchExamples({now,language='ko',rain=false,event=false,coupon=false,discount=false,promotion=false,rotation=0,previous=[]}) {
  const {day,month,hour,weekend,time,season}=chicagoContext(now);
  const index=language==='en'?1:0;
  const seed=month*31+day+Math.floor(hour/3);
  const context=rain?'rain':weekend?'weekend':time;
  const seasonalTopic=season==='winter'?'dining':'cafe';
  const contextTopics={rain:'cafe',weekend:'dining',morning:'cafe',lunch:'dining',evening:'dining',weekday:'dining'};
  const contextPool=recipes[context].map((phrase,i)=>({phrase,topic:context==='rain'&&i===1?'activity':contextTopics[context]}));
  if(context==='weekday')contextPool.push({phrase:recipes[season][(seed+rotation)%recipes[season].length],topic:seasonalTopic});
  const fresh=variants=>variants.find(entry=>!previous.includes(entry.phrase[index]))??variants[0];
  const offset=(seed+rotation)%contextPool.length;
  const current=fresh([...contextPool.slice(offset),...contextPool.slice(0,offset)]);
  const available={event,coupon,discount,promotion};
  const keys=Object.keys(topics).filter(key=>key!==current.topic && available[key]!==false);
  const start=(seed+rotation*2)%keys.length;
  const ordered=[...keys.slice(start),...keys.slice(0,start)];
  const varied=ordered.map(key=>{
    const pool=topics[key].map(phrase=>({phrase,topic:key}));
    const position=(seed+rotation)%pool.length;
    return fresh([...pool.slice(position),...pool.slice(0,position)]);
  });
  const unseen=varied.filter(entry=>!previous.includes(entry.phrase[index])&&entry.phrase[index]!==current.phrase[index]);
  const diverse=[...unseen,...varied.filter(entry=>!unseen.includes(entry))].slice(0,2);
  return [current,...diverse].map(entry=>entry.phrase[index]);
}
