import {Rejected} from './ledger-errors.mjs';
import activeState from '../assets/active-state.js';
import dallasTime from '../assets/dallas-time.js';

const terms = {
  restaurant:/restaurants?|food|dining|맛집|식당|레스토랑/i,
  korean:/korean|한식|한국\s*음식/i,
  bbq:/kbbq|bbq|barbecue|고깃집|바비큐|바베큐/i,
  cafe:/caf[eé]s?|coffee|카페|커피/i,
  dental:/dentists?|dental|치과/i,
  parking:/parking|주차/i,
  coupon:/coupons?|deals?|discounts?|쿠폰|할인/i,
  event:/events?|행사|이벤트/i
};
const cities = [/\bplano\b|플래이노|플레이노/i,/\bcarrollton\b|캐롤튼|캐롤턴/i,
  /\bfrisco\b|프리스코/i,/\birving\b|어빙/i,/\brichardson\b|리처드슨/i];
const outsideDallas = /\b(?:in|near|around)\s+(?:houston|austin|san\s+antonio|el\s+paso|san\s+diego|los\s+angeles|new\s+york)\b|^(?:houston|austin|san\s+antonio|el\s+paso|san\s+diego|los\s+angeles|new\s+york)\b|(?:휴스턴|오스틴|샌안토니오|엘파소|샌디에이고|로스앤젤레스|뉴욕)/i;
const stop = /^(find|show|me|a|the|in|with|near|and|please|및|또는|dallas|달라스|댈러스|가능한|가능|되는|곳|맛있는|recommend|for|some|is|there|있는|추천|추천해|찾아줘|찾아|근처|부탁해|중에서|좋은|알려줘|업체|best|good|local|place|places|business|businesses)$/i;
const words = value => String(value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const affirmative = value => /^(true|yes|available|가능|있음|제공)$/i.test(String(value ?? '').trim());
export const maxQueryBytes = 768;

export function validateQuery(query) {
  if (typeof query !== 'string') throw new Rejected(400,'query');
  const value = query.normalize('NFKC').trim();
  if (!value || Buffer.byteLength(value)>maxQueryBytes || /[\p{Cc}\p{Cf}]/u.test(value)) throw new Rejected(400,'query');
  if (/@|(?:\d[ .()+-]*){7,}|https?:\/\//i.test(value)) throw new Rejected(400,'personal_data');
  return value;
}
const validId = value => (typeof value==='string' || (Number.isSafeInteger(value)&&value>0)) && /^[a-z0-9_-]{1,80}$/i.test(String(value));


export function search({query, records, region, now, intent}) {
  if (region==='dallas' && outsideDallas.test(query)) return [];
  const businesses = records.businesses.filter(row=>row.region===region && row.is_active===true &&
    (row.list_visible===true || row.list_visible===null) && validId(row.id) && (row.name || row.name_en));
  const byId = new Map(businesses.map(row=>[String(row.id),row]));
  const includeCoupons = intent?.coupon ?? terms.coupon.test(query);
  const includeEvents = intent?.event ?? terms.event.test(query);
  const parking = terms.parking.test(query);
  const requireParking = parking && !/no parking|주차\s*(없|불가)/i.test(query);
  const requestedCities = cities.filter(city=>city.test(query));
  const keywords = [...new Set(words(query.replace(/한국\s*음식/g,'한식')).filter(word=>!stop.test(word) &&
    !cities.some(city=>city.test(word)) && !terms.coupon.test(word) && !terms.event.test(word) && !terms.parking.test(word)))];
  const aliases = Object.entries(terms).slice(0,5).filter(([,pattern])=>pattern.test(query)).map(([key])=>key);
  const rows = businesses.map(business=>({kind:'business', item:business, business}));
  for (const [kind,items] of [['coupon',records.coupons],['event',records.events]]) {
    if ((kind==='coupon'&&!includeCoupons)||(kind==='event'&&!includeEvents)) continue;
    for (const item of items) {
      if (!validId(item.id) || !(item.title || item.title_en) || !(item.is_active===true && activeState.isActive(item,kind,now)) || (kind==='event' && item.region!==region)) continue;
      const ids = new Set([item.business_id,...(Array.isArray(item.business_ids)?item.business_ids:[])]);
      for (const id of ids) if (byId.has(String(id))) rows.push({kind,item,business:byId.get(String(id))});
    }
  }
  const matches = rows.flatMap(({kind,item,business:b})=>{
    if ((kind==='business' && (includeCoupons||includeEvents)) || (requireParking && !affirmative(b.parking))) return [];
    if (requestedCities.length && !requestedCities.some(city=>city.test(b.address??''))) return [];
    const identity = [b.name,b.name_en,b.category,b.category_ko,b.map_category,b.subcategory,b.category_main,b.category_sub,b.address,item.title,item.title_en].join(' ').toLowerCase();
    const matched = keywords.filter(word=>identity.includes(word) ||
      aliases.some(key=>terms[key].test(word)&&terms[key].test(identity)));
    if (matched.length!==keywords.length) return [];
    if (aliases.some(key=>!terms[key].test(identity))) return [];
    if (!keywords.length && !requireParking && !requestedCities.length && kind==='business') return [];
    const sponsored = b.paid_active===true && (!b.paid_start_at || Date.parse(b.paid_start_at)<=now) &&
      (!b.paid_end_at || now<Date.parse(b.paid_end_at));
    const detail = '/business/'+encodeURIComponent(b.id);
    return [{id:item.id, kind, name:item.title||item.name||item.title_en||item.name_en, nameEn:item.title_en||item.name_en||null,
      businessName:b.name||b.name_en, address:b.address||null, sponsored, detail, map:'/#map',
      offer:kind==='coupon'?'/coupon/'+encodeURIComponent(item.id):null, activeUntil:kind==='business'?null:(activeState.bounds(item,kind).end||null),
      verifiedParking:affirmative(b.parking), discount:kind==='coupon'?item.discount_label||null:null, score:matched.length}];
  });
  // Community notices have their own public route and no inferred business association.
  if (includeEvents && !parking && !requestedCities.length && !aliases.length) {
    const today=dallasTime.dateKey(now);
    for (const event of records.communityEvents??[]) {
      if (!validId(event.id) || !event.title) continue;
      if (event.eventDate && (!dallasTime.validDateOnly(event.eventDate) || event.eventDate<today)) continue;
      const title=String(event.title).normalize('NFKC').toLowerCase();
      const score=keywords.filter(word=>title.includes(word)).length;
      if (score!==keywords.length) continue;
      matches.push({id:event.id,kind:'communityEvent',name:event.title,
        eventDetail:'/#community/post/'+encodeURIComponent(event.id),score});
    }
  }
  return matches.sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name))
    .slice(0,20).map(({score,...row})=>row);
}

export function createGateway({ledger, load, provider, clock=Date.now}) {
  return async function run({query, identity}) {
    const safeQuery = validateQuery(query);
    const held = await ledger.reserve(identity,provider?.ceiling ?? 0);
    const reservation = held?.id ?? held;
    const region = 'dallas';
    let records;
    try { records = await load(region); }
    catch (error) { await ledger.settle(reservation,{charged:0,input:0,output:0}); throw error; }
    let intent;
    if (provider) {
      if (!(await ledger.enabled())) {
        await ledger.settle(reservation,{charged:0,input:0,output:0});
        throw new Rejected(503,'disabled');
      }
      const result = await provider.classify(safeQuery);
      await ledger.settle(reservation,result.usage);
      intent = result.intent;
    } else await ledger.settle(reservation,{charged:0,input:0,output:0});
    if (!(await ledger.enabled())) throw new Rejected(503,'disabled');
    return {region, results:search({query:safeQuery,records,region,now:clock(),intent}),
      eventsUnavailable:records.eventsUnavailable===true && (intent?.event ?? terms.event.test(safeQuery)),
      communityEventsAvailable:Array.isArray(records.communityEvents),
      otherConditionsUnverified:true,...(Number.isInteger(held?.remaining)?{remaining:held.remaining}:{})};
  };
}
