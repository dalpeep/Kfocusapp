const fs=require('node:fs');
const path=require('node:path');
const {assertTestPreview}=require('../netlify/functions/lib/test-preview-guard');
if(!assertTestPreview(require('./preview-build-env.cjs')(process.env),{requireService:false}))throw new Error('TEST_PREVIEW_MODE=true is required.');

const root=path.resolve(__dirname,'..');
const out=path.join(root,'test-dist');
const appUrl=process.env.APP_PUBLIC_URL.replace(/\/$/,'');
const rootFiles=['index.html','privacy.html','manifest.json','robots.txt','_headers','_redirects'];
const rootPattern=/^(?:app(?:-v\d+)?|admin|config|main-banners|styles|v\d+-home-section-controls)\.(?:js|css)$/;
const dirs=['admin','assets','icons','owner'];
if(fs.existsSync(out))throw new Error('test-dist already exists; refusing to overwrite it.');
fs.mkdirSync(out,{recursive:true});
for(const entry of fs.readdirSync(root,{withFileTypes:true})){
  if(entry.isFile()&&(rootFiles.includes(entry.name)||rootPattern.test(entry.name)))
    fs.copyFileSync(path.join(root,entry.name),path.join(out,entry.name));
}
for(const dir of dirs)fs.cpSync(path.join(root,dir),path.join(out,dir),{recursive:true});

function rewrite(folder){
  for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
    const file=path.join(folder,entry.name);
    if(entry.isDirectory()){rewrite(file);continue}
    if(!/\.(?:html|js|css|json|xml|txt)$/.test(entry.name))continue;
    const source=fs.readFileSync(file,'utf8');
    let changed=source.replace(/https:\/\/(?:www\.)?daltownmap\.com/gi,appUrl);
    if(entry.name==='index.html'){
      changed=changed.replace(/<script async src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=[^"]+"><\/script>\s*<script>[\s\S]*?gtag\('config',[\s\S]*?<\/script>/,'');
      changed=changed.replace(/<script src="https:\/\/cdn\.onesignal\.com\/sdks\/web\/v16\/OneSignalSDK\.page\.js" defer><\/script>/,'');
      changed=changed.replace(/content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"/,'content="noindex,nofollow"');
    }
    if(/ydrxuqmjzayejlnjzzew|https:\/\/[^\s"']+\.supabase\.co/i.test(changed))
      throw new Error(`Unexpected Supabase reference in Test static bundle: ${path.relative(out,file)}`);
    for(const match of changed.matchAll(/[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
      let claims;
      try { claims=JSON.parse(Buffer.from(match[1],'base64url').toString()); } catch { continue; }
      if(claims.role==='service_role')throw new Error('Server JWT appeared in Test static bundle.');
    }
    if(changed!==source)fs.writeFileSync(file,changed);
  }
}
const aiPublic=['index.html','ui.js','ui.css','manage.html','manage.js','session.js','ads.html','ads.js','cards.css'];
const aiOutput=path.join(out,'ai-search');
fs.mkdirSync(aiOutput);
for(const name of aiPublic)fs.copyFileSync(path.join(root,'ai-gateway',name),path.join(aiOutput,name));
const functions=fs.readdirSync(path.join(root,'netlify','test-functions'))
  .filter(name=>/\.[cm]?js$/.test(name)).map(name=>name.replace(/\.[cm]?js$/,'')).sort();
const expected='ai-visitor-relay community-admin community-comment-create community-comment-delete community-comment-update community-edit-status community-post-create community-post-delete community-post-extend community-post-owner community-post-sold community-post-update community-upload-authorize config coupon-campaign-admin coupon-campaign-enter coupon-redemptions-admin coupon-used-notify event-winner-admin owner-portal owner-test-ai-search raffle-auto-draw'.split(' ');
if(JSON.stringify(functions)!==JSON.stringify(expected))throw new Error('Owner-test function inventory mismatch');
rewrite(out);
fs.writeFileSync(path.join(out,'robots.txt'),'User-agent: *\nDisallow: /\n');
const bridgeSecret=process.env.AI_GATEWAY_BRIDGE_KEY;
if(bridgeSecret){
  if(Buffer.byteLength(bridgeSecret)<32)throw new Error('Invalid owner-test bridge secret length');
  const needle=Buffer.from(bridgeSecret);
  function inspect(folder){
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
      const file=path.join(folder,entry.name);
      if(entry.isDirectory())inspect(file);
      else if(fs.readFileSync(file).includes(needle))throw new Error('Owner-test bridge secret detected in publish output');
    }
  }
  inspect(out);
  console.log('Owner-test publish output passed the bridge secret check');
}
console.log('Test Preview static bundle: prepared from allowlisted files');
