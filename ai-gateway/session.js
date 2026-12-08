let configuration;

export function sessionConfig() {
  configuration ??= fetch('/ai-search/session',{cache:'no-store'}).then(response=>{
    if (!response.ok) throw new Error('Owner-test session configuration unavailable');
    return response.json();
  }).catch(error=>{configuration=undefined;throw error;});
  return configuration;
}

export async function gatewayTarget(action) {
  if (action!=='admin') throw new Error('Unknown owner-test Gateway route');
  return {url:'/ai-search/visitor/admin',headers:{}};
}

export async function sessionAuthorization() {
  const {sessionKey}=await sessionConfig();
  if (!sessionKey) return {};
  try {
    const value=JSON.parse(localStorage.getItem(sessionKey));
    return typeof value?.access_token==='string' ? {authorization:'Bearer '+value.access_token} : {};
  } catch { return {}; }
}
