const recipes={
  rain:[['비 오는 날 들를 카페','Coffee shops for a rainy day'],['비 오는 날 가볼 만한 실내 활동','Indoor activities for a rainy day'],['비 오는 날 따뜻한 커피 마실 곳','Where to get a warm coffee on a rainy day']],
  weekend:[['주말에 가족끼리 갈 만한 식당','Where can I take my family for dinner this weekend?'],['주말에 부모님 모시고 식사할 곳','Places to eat with my parents this weekend'],['주말 가족 외식할 곳 추천','Recommend restaurants for a family outing this weekend']],
  lunch:[['오늘 점심 먹을 식당 추천','Where should I go for lunch today?'],['점심에 갈 만한 한식당','Korean restaurants for lunch'],['동료들과 점심 먹을 곳','Places to have lunch with coworkers']],
  morning:[['아침에 들를 카페를 찾아줘','Find a coffee shop for the morning'],['오늘 아침 식사할 곳','Where can I get breakfast today?']],
  evening:[['저녁에 친구들과 모일 식당','Restaurants for dinner with friends'],['오늘 저녁에 갈 식당 추천','Recommend a place for dinner tonight']],
  weekday:[['평일에 동료와 식사할 곳','Find a restaurant for a weekday meal'],['퇴근하고 들를 카페','Coffee shops for after work']],
  spring:[['봄에 산책하고 들를 카페','Coffee shops to visit after a spring walk'],['봄나들이 다음에 갈 식당','Restaurants to visit after a spring outing']],
  summer:[['더운 날 시원하게 쉬어 갈 카페','Cafes for a break on a hot day'],['여름에 갈 만한 실내 활동','Find indoor activities for summer']],
  fall:[['가을에 친구들과 만날 카페','Cafes to meet friends this fall'],['가을 나들이 마치고 갈 식당','Restaurants after a fall outing']],
  winter:[['추운 날 따뜻한 음식 먹을 식당','Restaurants for a warm meal on a cold day'],['겨울에 따뜻한 커피 마실 곳','Where can I get a warm coffee this winter?']],
  event:[['이번 주말에 가볼 만한 행사 찾아줘','Find events to explore this weekend'],['달라스에서 가볼 만한 행사 찾아줘','Find events to explore in Dallas']],
  coupon:[['지금 쓸 수 있는 쿠폰 찾아줘','Find coupons I can use now'],['달라스에서 사용할 쿠폰 찾아줘','Find coupons in Dallas']]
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

export function searchExamples({now,language='ko',rain=false,event=false,coupon=false,rotation=0}) {
  const {day,month,hour,weekend,time,season}=chicagoContext(now);
  const contextual=[rain&&'rain',weekend&&'weekend',time].filter(Boolean);
  const available=[event&&'event',coupon&&'coupon',season].filter(Boolean);
  const key=month*31+day+Math.floor(hour/3);
  const groups=[...new Set([contextual[0],contextual[1]||season,
    ...(contextual.length>2?contextual.slice(2):[]),...available,time,season,'weekday'])].filter(Boolean);
  const first=groups.slice(0,2);
  const rest=groups.slice(2);
  const start=rest.length?(key+rotation)%rest.length:0;
  const chosen=[...first,...rest.slice(start),...rest.slice(0,start)].slice(0,3);
  const index=language==='en'?1:0;
  return chosen.map(group=>{
    const variants=recipes[group];
    const seed=group==='event'&&weekend?rotation:key+rotation;
    return variants[seed%variants.length][index];
  });
}
