const model = 'gpt-6-luna';
export const maxInput = 2048;
export const maxOutput = 128;
const cost = (input,output) => Math.ceil(input*0.10+output*0.50);
// Only an allowlisted search vocabulary can cross the provider boundary.
const vocabulary = new Set('find show near with without no parking restaurant restaurants food korean bbq cafe coffee dental dentist coupon coupons discount deal deals event events or and only not 주차 맛집 식당 한식 고깃집 카페 커피 치과 쿠폰 할인 행사 이벤트 없이 제외 또는 그리고 추천'.split(' '));
export function openAiProvider(key, fetcher=fetch) {
  if (!key) throw new Error('Missing server-side provider key');
  return {
    ceiling:Math.ceil(maxInput*0.125+maxOutput*0.50),
    async classify(query) {
      const input = (query.toLowerCase().match(/[\p{L}]+/gu) ?? []).filter(word=>vocabulary.has(word)).join(' ');
      if (!input) return {intent:{},usage:{charged:0,input:0,output:0}};
      const body = {model,input,store:false,service_tier:'default',reasoning:{effort:'none'},max_output_tokens:maxOutput,
        instructions:'Classify this search vocabulary. Mark coupon and event true only when explicitly requested, respecting negation. Do not produce facts.',
        text:{format:{type:'json_schema',name:'search_intent',strict:true,schema:{type:'object',
          properties:{coupon:{type:'boolean'},event:{type:'boolean'}},required:['coupon','event'],additionalProperties:false}}}};
      if (Buffer.byteLength(JSON.stringify(body))>1536) throw new Error('Provider input exceeds limit');
      const response = await fetcher('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',
        headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(body),
        signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('Provider unavailable');
      const data = await response.json();
      const {input_tokens:inputTokens,output_tokens:outputTokens} = data.usage ?? {};
      if (![inputTokens,outputTokens].every(v=>Number.isSafeInteger(v)&&v>=0)) throw new Error('Missing provider usage');
      const usage = {charged:cost(inputTokens,outputTokens),input:inputTokens,output:outputTokens};
      const message = data.output?.find(item=>item.type==='message')?.content?.find(item=>item.type==='output_text');
      let intent;
      try {
        const parsed = JSON.parse(message?.text);
        if (typeof parsed.coupon==='boolean' && typeof parsed.event==='boolean') intent={coupon:parsed.coupon,event:parsed.event};
      } catch {}
      return {intent,usage};
    }
  };
}
