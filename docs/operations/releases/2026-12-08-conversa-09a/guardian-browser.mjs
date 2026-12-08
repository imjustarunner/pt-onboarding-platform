import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.cwd()+'/package.json')('playwright');
assert.equal(process.env.PERF_ISOLATION_MODE,'1');
const f=JSON.parse(fs.readFileSync(process.env.PACKAGE09A_FIXTURES));
const origin='http://127.0.0.1:41097',browser=await chromium.launch({channel:'chrome'});
const context=await browser.newContext({serviceWorkers:'block'});
await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
const page=await context.newPage();page.setDefaultTimeout(12000);
async function api(path,method='GET',body){
  return page.evaluate(async({path,method,body})=>{const r=await fetch('/api/'+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    if(path==='auth/login'||path==='auth/logout')return {status:r.status};
    const data=await r.json();return {status:r.status,data};},{path,method,body});
}
try{
  await page.goto(origin+'/api/health');assert.equal((await api('auth/login','POST',{email:f.emails[2],password:f.pass})).status,200);console.log('PASS normal synthetic guardian login');
  assert.equal((await api('chat/threads/'+f.threads[0]+'/draft?agencyId='+f.agencies[0]+'&expectedActorId='+f.users[2])).status,403);
  const threads=await api('guardian-portal/messages');assert.equal(threads.status,200);assert.ok(threads.data.threads?.some(t=>t.client_id===f.client),'current synthetic guardian service visible');console.log('PASS staff draft denied; guardian service authorized');
  await page.goto(origin+'/'+f.slug+'/guardian?panel=family_messages');const start=page.getByRole('button',{name:/New secure subject/}).first();
  try{await start.click();}catch{console.log('Portal route '+new URL(page.url()).pathname+' headings '+JSON.stringify(await page.locator('h1,h2,h3').allTextContents()).slice(0,320));throw Error('Guardian composer navigation');}
  const section=page.locator('form').filter({has:page.locator('textarea[placeholder*="everyone"]')});
  const editor=section.locator('textarea'),subject=section.locator('input');
  const title='QA synthetic subject '+Date.now();await subject.fill(title);await editor.fill('QA synthetic guardian text');
  const sent=[];page.on('request',r=>{if(r.method()==='POST'&&/\/api\/guardian-portal\/messages\/\d+$/.test(new URL(r.url()).pathname))sent.push(r);});
  await context.setOffline(true);await section.locator('button[type=submit]').click();await context.setOffline(false);await page.waitForTimeout(350);assert.equal(sent.length,0);console.log('PASS guardian offline and reconnect preserve text without dispatch');
  const received=page.waitForResponse(r=>r.request().method()==='POST'&&/\/api\/guardian-portal\/messages\/\d+$/.test(new URL(r.url()).pathname));
  await section.getByRole('button',{name:'Retry',exact:true}).click();
  const dialog=page.locator('.aw-family-sharing-dialog');
  const offered=await dialog.waitFor({timeout:2400}).then(()=>true,()=>false);
  if(offered){await dialog.locator('input[type=checkbox]').check();await dialog.locator('button').last().click();}
  const receipt=await received;assert.ok(receipt.ok(),'guardian send status '+receipt.status());const messageId=Number((await receipt.json()).id);assert.ok(messageId>0);assert.equal(sent.length,1);console.log('PASS explicit guardian retry yields one positive native receipt');
  await page.getByText(title,{exact:true}).first().waitFor();await editor.fill('private synthetic reply');
  await start.click();await page.locator('.subject-row').filter({hasText:title}).first().click();await page.waitForFunction(()=>[...document.querySelectorAll('textarea')].some(e=>e.value==='private synthetic reply'));assert.equal(sent.length,1);console.log('PASS original authorized secure subject restores its reply');

  await start.click();
  assert.equal(process.env.DB_HOST,'127.0.0.1');assert.equal(process.env.DB_NAME,'perf_09a_main');
  const {default:db}=await import('../../../../backend/src/config/database.js');
  try{
    const [removed]=await db.execute('UPDATE client_guardians SET access_enabled=0 WHERE client_id=? AND guardian_user_id=? AND access_enabled=1',[f.client,f.users[2]]);assert.equal(removed.affectedRows,1);
    const thread=new URL(receipt.url()).pathname.split('/').at(-1);
    const blocked=await api('guardian-portal/messages/'+thread+'?agencyId='+f.agencies[0]+'&serviceId='+f.service+'&messageId='+messageId);assert.equal(blocked.status,403);
    await page.locator('.subject-row').filter({hasText:title}).first().click();
    await page.waitForFunction(()=>document.body.innerText.includes('could not be opened') || document.body.innerText.includes('no longer available'));
    assert.equal(await page.locator('textarea[placeholder*="everyone"]').count(),0);assert.equal(sent.length,1);
    console.log('PASS revoked original guardian access denies the exact body and prevents draft rehydration');
  }finally{await db.execute('UPDATE client_guardians SET access_enabled=1 WHERE client_id=? AND guardian_user_id=?',[f.client,f.users[2]]);await db.end();}
}finally{await browser.close();}
