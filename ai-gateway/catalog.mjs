const bizFields = 'id,name,name_ko,name_en,category,category_ko,map_category,subcategory,address,region,is_active,list_visible,paid_active,paid_start_at,paid_end_at,parking,languages';
const benefitFields = 'id,business_id,title,start_at,end_at,is_active';
export function publicCatalog({url,key,fetcher=fetch}) {
  const base = new URL(url);
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('Invalid public data URL');
  if (!key?.startsWith('sb_publishable_')) {
    let role;
    try { role = JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role; } catch {}
    if (role !== 'anon') throw new Error('Public data requires a publishable or anon key');
  }
  const headers = {apikey:key};
  if (!key.startsWith('sb_publishable_')) headers.Authorization = 'Bearer '+key;
  const request = endpoint=>fetcher(endpoint,{headers,redirect:'error',signal:AbortSignal.timeout(5000)});

  async function communityEvents(region) {
    const events=[];
    const pageSize=100;
    for (let offset=0; offset<10000; offset+=pageSize) {
      const endpoint=new URL('/rest/v1/rpc/community_list_public_v5',base);
      endpoint.search=new URLSearchParams({p_region:region,p_category:'neighborhood',p_offset:String(offset),
        p_limit:String(pageSize),select:'id,title,region,category,status,news_type:details->>news_type,event_date:details->>event_date'});
      const response=await request(endpoint);
      if (!response.ok) throw new Error('Public Community event catalog unavailable');
      const page=await response.json();
      if (!Array.isArray(page) || page.length>pageSize) throw new Error('Invalid Community event response');
      events.push(...page.filter(row=>row.region===region && row.category==='neighborhood' &&
        row.status==='approved' && row.news_type==='event').map(({id,title,event_date})=>({id,title,eventDate:event_date})));
      if (page.length<pageSize) return events;
    }
    throw new Error('Community event catalog exceeds search capacity');
  }

  async function read(table, filters) {
    const rows = [];
    for (let offset=0; offset<10000; offset+=200) {
      const endpoint = new URL('/rest/v1/'+table,base);
      endpoint.search = new URLSearchParams({...filters, order:'id.asc', limit:'200', offset:String(offset)});
      const response = await request(endpoint);
      if (table==='events' && offset===0 && response.status===404) {
        const detail=await response.json();
        if (detail?.code==='PGRST205') return null;
      }
      if (!response.ok) throw new Error('Public catalog unavailable');
      const page = await response.json();
      if (!Array.isArray(page) || page.length>200) throw new Error('Invalid catalog response');
      rows.push(...page);
      if (page.length<200) return rows;
    }
    throw new Error('Public catalog exceeds search capacity');
  }
  return async function load(region) {
    const [businesses,coupons,events] = await Promise.all([
      read('businesses',{select:bizFields,region:'eq.'+region,is_active:'eq.true',or:'(list_visible.is.null,list_visible.eq.true)'}),
      read('coupons',{select:benefitFields+',business_ids,discount_label,delivery_mode,raffle_end_at',is_active:'eq.true'}),
      read('events',{select:benefitFields+',title_en,region',region:'eq.'+region,is_active:'eq.true'})
    ]);
    const listings=businesses.map(({name_ko,...row})=>({...row,name:row.name||name_ko||row.name_en}));
    if (events!==null) return {businesses:listings,coupons,events};
    try {
      return {businesses:listings,coupons,events:[],communityEvents:await communityEvents(region),eventsUnavailable:true};
    } catch {
      return {businesses:listings,coupons,events:[],eventsUnavailable:true};
    }
  };
}
