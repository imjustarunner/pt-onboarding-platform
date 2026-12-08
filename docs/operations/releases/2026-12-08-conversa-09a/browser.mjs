import fs from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(process.cwd()+'/package.json')('playwright');
assert.equal(process.env.PERF_ISOLATION_MODE,'1');
const origin='http://127.0.0.1:41097';
const f=JSON.parse(fs.readFileSync(process.env.PACKAGE09A_FIXTURES));
const browser=await chromium.launch({channel:'chrome',headless:true});
const pass=s=>console.log('PASS '+s);
const ctx=await browser.newContext({serviceWorkers:'block'});
await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
const page=await ctx.newPage();
const args={user:f.users[0],agency:f.agencies[0],thread:f.threads[0]};
async function login(p,i){
  await p.goto(origin+'/api/health');const res=await p.evaluate(async({email,password})=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});return {status:r.status,code:!r.ok?(await r.json()).error?.code:null};},{email:f.emails[i],password:f.pass});
  assert.equal(res.status,200,'local normal login: '+JSON.stringify(res));pass('normal synthetic '+['provider','staff','guardian'][i]+' login');
}
function ops(p,args,method='GET',body){return p.evaluate(async({args,method,body})=>{const r=await fetch('/api/chat/threads/'+args.thread+'/draft?'+new URLSearchParams({agencyId:args.agency,expectedActorId:args.user}),{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();return {status:r.status,body:d.body,revision:d.revision,reviewRequired:d.reviewRequired,cache:r.headers.get('cache-control'),code:d.error?.code};},{args,method,body});}
try{
await page.goto(origin+'/api/health');assert.equal((await ops(page,args)).status,401);pass('draft route rejects unauthenticated request');
await login(page,0);let result=await ops(page,args);assert.equal(result.status,200,'staff draft read '+JSON.stringify(result));assert.match(result.cache,/no-store/);
assert.equal((await ops(page,{...args,agency:f.agencies[1]})).status,403);
assert.equal((await ops(page,{...args,user:f.users[1]})).status,403);pass('authorized draft read, actor/agency denials and no-store over HTTP');
const hdr=await page.evaluate(async t=>{const r=await fetch('/api/chat/threads/'+t+'/messages');return [r.status,r.headers.get('x-message-channel'),r.headers.get('x-conversa-native-drafts')];},args.thread);assert.deepEqual(hdr,[200,'internal','1']);pass('authorized message reader advertises paired capability');
const another=await ctx.newPage();await another.goto(origin+'/api/health');
const body={revision:result.revision,body:'synthetic 09A tabs',reviewRequired:false};const writes=await Promise.all([ops(page,args,'PUT',body),ops(another,args,'PUT',body)]);assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);pass('two signed-in tabs conflict without overwriting');await another.close();
result=await ops(page,args);await ops(page,args,'PUT',{revision:result.revision,body:'',reviewRequired:false});
const path='/'+f.slug+'/messages?view=workspace&tab=dms&threadId='+args.thread+'&agencyId='+args.agency;
const editor=page.locator('.chat-composer textarea:visible, .composer-wrap textarea:visible').first();
page.on('response',async r=>{const path=new URL(r.url()).pathname;if(/^\/api\/chat\/threads\/\d+\/(messages|draft)$/.test(path)) console.log('workspace HTTP',r.request().method(),path,r.status(),(await r.allHeaders())['x-conversa-native-drafts']||'');});
const ready = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/chat/threads/'+args.thread+'/draft' && r.request().method()==='GET');
await page.goto(origin+path);await ready;try{await editor.waitFor({timeout:35000});}catch{console.log('Workspace unavailable at '+new URL(page.url()).pathname+'; titles '+JSON.stringify(await page.locator('h1,h2').allTextContents()).slice(0,180));throw Error('Staff workspace opening');}
const text='Synthetic 09A browser root '+Date.now();await editor.fill(text);try{await page.getByText('Draft saved privately',{exact:true}).first().waitFor({timeout:15000});}catch{console.log('Composer status',await page.locator('.composer-destination').allTextContents());throw Error('Private save acknowledgement missing');}
await page.reload();if(new URL(page.url()).searchParams.get('threadId')!==String(args.thread))await page.goto(origin+path);await page.waitForFunction(t=>[...document.querySelectorAll('textarea')].some(e=>e.value===t),text);pass('after hard reload, reopening the selected thread restores its saved draft');
const stored=await page.evaluate(t=>[localStorage,sessionStorage].some(store=>Object.keys(store).some(k=>store.getItem(k)?.includes(t))),text);assert.equal(stored,false);
const second=await browser.newContext({serviceWorkers:'block'});await second.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());const peer=await second.newPage();await login(peer,1);
assert.equal((await ops(peer,{...args,user:f.users[1]})).body,'');await second.close();
assert.equal((await ops(page,{...args,agency:f.agencies[1],thread:f.threads[2]})).body,'');console.log('PASS separate actor and company drafts, no plaintext in browser storage');
const logout=await page.evaluate(async()=> (await fetch('/api/auth/logout',{method:'POST'})).status);assert.equal(logout,200);assert.equal((await ops(page,args)).status,401);await login(page,0);
await page.goto(origin+path);await page.waitForFunction(t=>[...document.querySelectorAll('textarea')].some(e=>e.value===t),text);console.log('PASS logout denial and same-actor recovery after fresh sign-in');
let posts=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/chat/threads/'+args.thread+'/messages')posts++;});const send=page.locator('.chat-composer button,.composer-wrap button').filter({hasText:/^Send$/}).first();
await ctx.setOffline(true);await send.click({timeout:5000});assert.equal(posts,0);await ctx.setOffline(false);await page.waitForTimeout(500);assert.equal(posts,0);pass('offline and reconnection send nothing');
let done,failed;const lost=new Promise((resolve,reject)=>{done=resolve;failed=reject;});const target='**/api/chat/threads/'+args.thread+'/messages';await page.route(target,async route=>{if(route.request().method()!=='POST')return route.continue();try{const accepted=await route.fetch();assert.ok(accepted.ok(),'synthetic native send accepted, status '+accepted.status());await route.abort('failed');done();}catch(error){failed(error);}});
await page.getByRole('button',{name:'Retry',exact:true}).first().click();
await lost;await page.getByText(/Send not confirmed/).first().waitFor();await page.unroute(target);
await page.reload();if(new URL(page.url()).searchParams.get('threadId')!==String(args.thread))await page.goto(origin+path);await page.getByText(/A previous send requires review/).first().waitFor();assert.equal(posts,1);pass('lost response after real commit leaves persistent review and no automatic resend');
page.once('dialog',d=>d.accept());await page.getByRole('button',{name:/I checked — discard draft/}).click();await page.waitForFunction(()=>[...document.querySelectorAll('textarea')].some(e=>e.value===''));assert.equal(posts,1);pass('explicit reviewed discard makes no new send');
await editor.fill('Synthetic 09A confirmed');await send.click();await page.waitForFunction(()=>[...document.querySelectorAll('textarea')].some(e=>e.value===''));assert.equal(posts,2);pass('explicit native send returns a positive receipt and clears composer');

await page.waitForFunction(()=>!document.querySelector('.chat-composer button[type=submit]:disabled') || !document.body.innerText.includes('Sending — waiting for confirmation'));
const readyUpload=page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/api/chat/threads/'+args.thread+'/attachments');
await page.locator('.chat-composer input[type=file]').last().setInputFiles({name:'09a-synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==','base64')});
assert.equal((await readyUpload).status(),201);await page.locator('.attach-chip').first().waitFor();
const attachSend=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/chat/threads/'+args.thread+'/messages');await send.click();
const attachmentResponse=await attachSend;assert.ok(attachmentResponse.ok());assert.ok(Number((await attachmentResponse.json()).id)>0);assert.equal(posts,3);console.log('PASS attachment-only native send with local private upload and positive receipt');
}finally{await browser.close();}
