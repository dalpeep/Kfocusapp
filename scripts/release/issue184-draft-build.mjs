import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {verify} from './verify-preservation.mjs';

// Build-only harness. Never invoke deployed Functions or run migrations.
const baseline=JSON.parse(fs.readFileSync('release-baseline/draft-build.json'));
const sha=(file,algorithm='sha256')=>createHash(algorithm).update(fs.readFileSync(file)).digest('hex');
const approvedCouponFiles = new Map(Object.entries({"app-v99.js":"3e40be6a76fa88cd413ea4d3c69563ec007011972876ce5c05c244fcad1897fe","index.html":"c0552f58c7e9d739beab7218594b5cabbbf1f02daebe7a711ed056cabbae24c8","netlify/functions/coupon-used-notify.mjs":"33bce53212cc941cb2e266c9fcdc62a08dcad87c1fff050fa433ebf5071a16d7","admin/index.html":"fd6b83667b07f98817e5a8fe6b5c6e52b34cd86da88bee784d29440706ab0ad5","admin/assets/admin.js":"6eccb9e90ee34d66a786336b4abc426b27c611c0aabe856c877a14061ec66437"}));
for (const [name, hash] of Object.entries({"coupon-campaign-admin.js":"c1be27f3b9d1673735262019ed836d261a4dfa5ab0c200f19e055a45002ebcaa","coupon-redemptions-admin.js":"6710373f018437ee3448e39174baffaa1f258859a0f39b4e4ccc9e52e6b286a7"})) {
  approvedCouponFiles.set('netlify/legacy-functions/'+name,hash);
  approvedCouponFiles.set('netlify/functions/'+name,hash);
}
approvedCouponFiles.set('release-baseline/community-security-patches.json','6227dc5d842607d73023e1e91fa2de7deb0b2a2e1e1e2a6f6f7a6680c7dc9990');
const aiMenuFiles = new Map(Object.entries({"ai-search/ads.js":"452e8f5663bdeb5e54977df7b3d662ac59eac20cdfa3295e4879f9afa9902ef8","ai-search/ads.html":"29d48e1f04767276038f2c491aa7a813c6453becf619a451171c580e989650bf","ai-search/index.html":"36fe6eedccc9eb869168cd1175754728cd526727accfd9937fc3a0d7b44970e9","ai-search/manage.html":"8f1e64a0a1c6aa704363f10c62584658b0e0ec63fcf84359af5572b38f9337c8","ai-search/manage.js":"4086816fa5750530ccaad656e71700ea302c733e226c225c51b8a2050c9b317a","ai-search/off.css":"e40fa7fc340195052bfe97a51d6b92dc7af85674f317904d3532b45f6b8a8958","ai-search/session.js":"d514af3eb3074737fca3b7470e4e98ffcba9d9082ed9bf3a6f6231aca732e8fb","ai-search/ui.css":"a29bdff82191890436bce406757bdbe6c7570d796dda7d21322031da201a6307","ai-search/ui.js":"7be6fd6b5983fda49373a5b96a48ecb3d057383c6dfc73e68137753e3964cf18","ai-search/home.js":"9ca5cd51766ab4f2a6920b19b62594ce882907ce470772fbc8549e2281bd9a5f","ai-search/home.css":"f1e4422a6a483c07a9bce99187bdea97ece4d5c825bb86cfa7df59ca5e483126","ai-search/cards.css":"1b63e0bac44058f7ba541c99b164f788c510e50ea62e73dcc2ebec370cb473a7","ai-search/suggestions.mjs":"89d3c9d26b3b07bee8e8337e630bc941fa2387b5fba823038875a89a3e80cbbb","ai-search/voice.mjs":"9db820628f2b912845c60e0379fe8fc4ae1c888abe44f6a3a5b435c7e91eb9dd"}));
const couponDraft = process.env.CONTEXT === 'production' && process.env.BRANCH === 'main';
const couponSourceParent = '556509091812e3214ea0372eed1d8cb11386bd6d';
const couponTree = 'ba91ed8481444cad58fdc3b8ec01a3e7278362931293f3e036e8c80102198f9d';
let stage='context';
try {
  if(!couponDraft||process.env.SITE_ID!==baseline.siteId)throw Error();
  stage='approved-source';
  const git = args => execFileSync('git',args,{encoding:'utf8'});
  if(git(['rev-parse','HEAD']).trim()!==process.env.COMMIT_REF)throw Error();
  const parents=git(['cat-file','-p','HEAD']).split('\n').filter(line=>line.startsWith('parent '));
  if(parents.length!==1||parents[0]!=='parent '+couponSourceParent)throw Error();
  const tracked=git(['ls-tree','-r','HEAD']).split('\n')
    .filter(line=>line && !line.endsWith('\tnetlify.toml') && !line.endsWith('\tscripts/release/issue184-draft-build.mjs'));
  if(createHash('sha256').update(tracked.join('\n')).digest('hex')!==couponTree)throw Error();
  for(const f of baseline.fingerprint)if(sha(f.path)!==((couponDraft && approvedCouponFiles.get(f.path)) || f.sha256))throw Error();
  const ownerFiles=JSON.parse(fs.readFileSync('release-baseline/owner-phase1-public.json'));
  if(new Set(ownerFiles.map(f=>f.path)).size!==ownerFiles.length||
     ownerFiles.some(f=>!/^owner-uuid\/[a-z-]+\.(?:html|css|js)$/.test(f.path)||sha(f.path,'sha256')!==f.sha256))throw Error();
  const preservation=verify();
  console.log(JSON.stringify({stage:'preservation',...preservation}));
  for(const [file,expected] of aiMenuFiles)if(sha(file)!==expected)throw Error();
  if(process.argv.includes('--verify-only'))process.exit(0);
  stage='public-output';
  const out='.public-build';
  if(fs.existsSync(out))throw Error();
  fs.mkdirSync(out);
  const copy=(source,target)=>{
    if(target.startsWith('/')||target.split('/').includes('..')||target.includes('\\'))throw Error();
    const destination=path.join(out,target);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(source,destination);
  };
  // Preserve existing public paths, including legacy source paths already public.
  // Do not publish the new runtime wrappers, diagnostics, tests or migrations.
  for(const f of baseline.files)copy(f.target==='netlify.toml' ? 'release-baseline/issue184-public-netlify.toml' : f.source,f.target);
  for(const f of ownerFiles)copy(f.path,f.path);
  for(const file of aiMenuFiles.keys())copy(file,file);
  stage='restore-reviewed-seo';
  const snapshot=JSON.parse(gunzipSync(fs.readFileSync('release-baseline/dallas-life-seo.json.gz')));
  for(const [file,bytes] of Object.entries(snapshot.seo)){
    if(!/^(?:(?:business|category)\/[a-z0-9-]+\.html|seo\.html|sitemap\.xml|business-index\.json|seo-index\.json|robots\.txt|llms\.txt)$/.test(file))throw Error();
    const destination=path.join(out,file);
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.writeFileSync(destination,Buffer.from(bytes,'base64'));
  }
  // Keep the legacy public test bytes while GitHub QA runs the current tests.
  for(const [file,bytes] of Object.entries(snapshot.publicTestFiles||{})){
    if(!/^tests\/(?:active-state-contract|discount-business-authority|event-count-authority|home-selection|map-status)\.test\.cjs$/.test(file))throw Error();
    fs.writeFileSync(path.join(out,file),Buffer.from(bytes,'base64'));
  }
  stage='seo-output-audit';
  const seoIndex=JSON.parse(fs.readFileSync(path.join(out,'seo-index.json')));
  const businesses=JSON.parse(fs.readFileSync(path.join(out,'business-index.json')));
  const sitemap=fs.readFileSync(path.join(out,'sitemap.xml'),'utf8');
  const urls=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1].replaceAll('&amp;','&'));
  if(new Set(urls).size!==urls.length||businesses.length!==seoIndex.business_count||!businesses.length)throw Error();
  if(new Set(seoIndex.categories.map(row=>row.url)).size!==seoIndex.categories.length)throw Error();
  let checkedLinks=0;
  for(const row of [...businesses,...seoIndex.categories]){
    const url=new URL(row.url);
    if(url.origin!==baseline.seoOrigin||!urls.includes(row.url))throw Error();
    const file=url.pathname.slice(1);
    if(!/^(business|category)\/[a-z0-9-]+\.html$/.test(file))throw Error();
    const html=fs.readFileSync(path.join(out,file),'utf8');
    if(!html.includes('<link rel="canonical" href="'+row.url+'">'))throw Error();
    for(const link of html.matchAll(/href="[^"#]*\/(business|category)\/([^"/]+\.html)"/g)){
      if(!fs.existsSync(path.join(out,link[1],link[2])))throw Error();
      checkedLinks++;
    }
  }
  console.log(JSON.stringify({stage,businesses:seoIndex.business_count,categories:seoIndex.categories.length,coupons:seoIndex.coupon_count,posts:seoIndex.post_count,sitemapUrls:urls.length,duplicateUrls:0,checkedLinks,missingLinks:0}));
  const files=[];
  const walk=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file);else files.push(file);}};
  walk(out);
  stage='published-file-inventory';
  const ownerPaths=new Map(ownerFiles.map(f=>[f.path,f.sha256]));
  if(files.length!==Object.keys(snapshot.sha1).length+ownerPaths.size+aiMenuFiles.size)throw Error();
  for(const file of files){
    const relative=path.relative(out,file).split(path.sep).join('/');
    if(ownerPaths.has(relative)){
      if(Object.hasOwn(snapshot.sha1,relative)||sha(file,'sha256')!==ownerPaths.get(relative))throw Error();
    }else if(aiMenuFiles.has(relative)){
      if(Object.hasOwn(snapshot.sha1,relative)||sha(file)!==aiMenuFiles.get(relative))throw Error();
    }else if(couponDraft && approvedCouponFiles.has(relative)){
      if(!Object.hasOwn(snapshot.sha1,relative)||sha(file)!==approvedCouponFiles.get(relative))throw Error();
    }else if(sha(file,'sha1')!==snapshot.sha1[relative])throw Error();
  }
  stage='public-output';

  const runtimeSecrets=['SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SERVICE_KEY','RESEND_API_KEY','COUPON_NOTIFY_INTERNAL_SECRET','AI_GATEWAY_BRIDGE_KEY','AI_GATEWAY_OPENAI_API_KEY']
    .map(name=>process.env[name]).filter(value=>typeof value==='string'&&value.length>=16).map(value=>Buffer.from(value));
  for(const file of files){
    const content=fs.readFileSync(file);
    if(runtimeSecrets.some(secret=>content.includes(secret)))throw Error();
  }
  const secretPatterns=[/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,/sb_secret_[A-Za-z0-9_-]{20,}/,/postgres(?:ql)?:\/\/[^\s/]+:[^\s@]+@/];
  for(const file of files)if(/\.(?:js|mjs|json|html|txt|toml|ya?ml|sql)$/.test(file)){
    const text=fs.readFileSync(file,'utf8');
    if(secretPatterns.some(pattern=>pattern.test(text)))throw Error();
    for(const match of text.matchAll(/\beyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)){
      let payload;try{payload=JSON.parse(Buffer.from(match[1],'base64url'));}catch{throw Error();}
      if(payload.role!=='anon')throw Error();
    }
  }
  const changed=baseline.files.filter(f=>sha(path.join(out,f.target),'sha1')!==f.publishedSha1).map(f=>f.target);
  const approved=new Set(['app-v99.js','assets/community.js','index.html','styles.css','netlify.toml','package.json','scripts/generate-seo.js','robots.txt','seo-index.json','seo.html','sitemap.xml','business-index.json','llms.txt',...files.map(p=>p.replaceAll('\\','/').replace(out+'/','')).filter(p=>/^(?:business|category)\/[^/]+\.html$/.test(p))]);
  // These source paths were already public in the legacy site. Preserve their
  // paths while publishing the same reviewed authorization fixes as the runtime.
  approved.add('assets/home-selection.js');
  approved.add('netlify/functions/coupon-campaign-admin.js');
  approved.add('netlify/functions/coupon-redemptions-admin.js');
  approved.add('admin/index.html');
  approved.add('admin/assets/admin.js');
  approved.add('admin/assets/community-admin.js');
  approved.add('admin/assets/admin.css');
  approved.add('admin/assets/mail-settings.js');
  approved.add('admin/assets/mail-confirm.js');
  approved.add('admin/mail-confirm.html');
  approved.add('business-mail/index.html');
  approved.add('business-mail/confirm.js');
  approved.add('netlify/functions/community-admin.js');
  approved.add('netlify/functions/community-post-owner.js');
  approved.add('netlify/functions/lib/community-security.js');
  if(changed.some(file=>!approved.has(file)))throw Error();
  fs.mkdirSync('.release-artifacts',{recursive:true});
  fs.writeFileSync('.release-artifacts/hosted-public-audit.json',JSON.stringify({existingPaths:baseline.files.length,files:files.length,changed,secretScan:'PASS',newPrivatePaths:false},null,2));
  console.log(JSON.stringify({stage:'public-output',existingPaths:baseline.files.length,files:files.length,secretScan:'PASS'}));
}catch(error){
  const code=/^SEO_[A-Z0-9_]+$/.test(error?.code||'')?error.code:undefined;
  console.error(JSON.stringify({error:'LOCKED_DRAFT_BUILD_STOPPED',stage,code,detailsSuppressed:true}));
  process.exitCode=1;
}
