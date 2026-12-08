const sessionKey='sb-ydrxuqmjzayejlnjzzew-auth-token';
export async function sessionConfig() { return {sessionKey}; }
export async function gatewayTarget(action) {
  if (action!=='admin') throw new Error('Unknown gateway route');
  return {url:'/ai-search/visitor/admin',headers:{}};
}
export async function sessionAuthorization() {
  try{
    const data=JSON.parse(localStorage.getItem(sessionKey));
    return typeof data?.access_token==='string'?{authorization:'Bearer '+data.access_token}:{};
  }catch{return {};}
}
