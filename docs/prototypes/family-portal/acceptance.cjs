// Run with Playwright and its WebKit build installed. The test server binds only to loopback.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { webkit, devices } = require('playwright');
const source = fs.readFileSync(path.join(__dirname,'index.html'));
const phone = fs.readFileSync(path.join(__dirname,'mobile.html'));
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const cases = [], profiles = [], errors = [];
let browser, server;
async function check(name,fn){ await fn(); cases.push(name); }
async function pace(request,response){
 const url = new URL(request.url,'http://localhost');
 if(!['/','/mobile'].includes(url.pathname)){response.writeHead(404).end();return;}
 const content=url.pathname==='/mobile'?phone:source;
 const slow=url.searchParams.has('slow'),lag=slow?300:150,kbps=slow?400:1600;
 await sleep(lag);
 response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 for(let pos=0;pos<content.length;pos+=4096){ await sleep(4096*8/kbps);response.write(content.subarray(pos,pos+4096)); }
 response.end();
}
async function main(){
 server=http.createServer((req,res)=>pace(req,res).catch(()=>res.destroy()));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 browser=await webkit.launch({headless:true});
 const context=await browser.newContext({...devices['iPhone 13'],timezoneId:'America/Denver',locale:'en-US'});
 const p=await context.newPage();
 p.on('pageerror',e=>errors.push(e.message));
 const external=[];
 p.on('request',r=>{if(!r.url().startsWith(url))external.push(r.url());});
 const action=(a,k)=>p.locator('button[data-action="'+a+'"]'+(k===undefined?'':'[data-key="'+k+'"]')).filter({visible:true}).first();
 const act=async(a,k)=>action(a,k).click({timeout:4000});
 const content=()=>p.locator('#content').innerText();
 const has=async str=>assert.ok((await content()).includes(str),'Expected '+str);
 const lacks=async str=>assert.ok(!(await content()).includes(str),'Unexpected '+str);
 const scope=async(id)=>act('child',id);
 const openPage=async page=>{
  const direct=action('page',page);
  if(!await direct.count())await act('page','more');
  await act('page',page);
 };
 const setting=async(id,value)=>{
  await p.locator('#review').evaluate(d=>d.open=true);
  await p.selectOption('#'+id,value);
 };
 async function sizeOK(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Page overflow');}
 async function shot(page,file){await page.screenshot({path:path.join(__dirname,file),scale:'css',animations:'disabled'});}
 for(const slow of [false,true]){
  const t=Date.now();await p.goto(url+(slow?'/?slow=1':'/'));
  await p.getByRole('heading',{name:'Your family',exact:true}).waitFor();
  profiles.push({latencyMs:slow?300:150,downloadKbps:slow?400:1600,standaloneHomeReadyMs:Date.now()-t});
 }
 await check('iPhone Home shows both child names, the next visit and a direct card action',async()=>{
  for(const id of ['A','R'])assert.ok(await action('child',id).isVisible());
  await has('Next visit · Alex');await has('Add payment method');await sizeOK(p);
  const card=await action('wallet').boundingBox();
  assert.ok(card.y+card.height<=await p.evaluate(()=>innerHeight),'Wallet action below initial viewport');
 });
 await check('Mobile bottom navigation stays visible on scroll with four touch targets',async()=>{
  for(const y of [0,500]){
   await p.evaluate(y=>window.scrollTo(0,y),y);
   const box=await p.locator('#bottom').boundingBox();
   const viewport=await p.evaluate(()=>innerHeight);
   assert.ok(box.y>=0&&box.y+box.height<=viewport+2,'Bottom nav off-screen '+JSON.stringify({box,viewport}));
  }
  const heights=await p.locator('#bottom button').evaluateAll(xs=>xs.map(x=>x.offsetHeight));
  assert.equal(heights.length,4);assert.ok(heights.every(h=>h>=44));await p.evaluate(()=>scrollTo(0,0));
 });
 await shot(p,'mobile-home.png');
 await check('Payment method saves to selected organization without a charge or automatic authorization',async()=>{
  await act('wallet');await p.selectOption('#walletOrg','N');await p.selectOption('#walletOrg','J');await act('saveCard','J');
  assert.ok((await p.locator('#sheet').innerText()).includes('No charge'));await act('close');
  await openPage('billing');const entry=await action('wallet').boundingBox();assert.ok(entry.y+entry.height<await p.evaluate(()=>innerHeight));await has('4242');await has('1184');await has('Not selected');await has('No statement shared');await has('Off');
 });
 await shot(p,'mobile-billing.png');
 await check('Financial responsibility and capped automatic charges require separate affirmative decisions',async()=>{
  await act('setup','A');await act('recurring','A');assert.ok(!(await action('authorize').count()));await act('close');
  await act('setup','A');await act('responsibility','A');assert.ok(await action('accept').isDisabled());await p.check('#consent');await act('accept');await act('close');await has('Off');
  await act('setup','A');await act('recurring','A');assert.ok(await action('authorize').isDisabled());await p.check('#consent');await act('authorize');await act('close');await has('$50 limit');
  await act('setup','A');await act('recurring','A');await act('revoke','A');await act('close');await lacks('$50 limit');
 });
 await check('Child switch and service picker scope visits to the correct provider and organization',async()=>{
  await openPage('visits');await scope('R');await has('Reading tutoring');await lacks('Juniper');
  await scope('A');await p.selectOption('#service','school');await has('Noah Lane');await lacks('Maya Chen');await lacks('Northstar');
  await act('visit','school');await act('confirmVisit','school');assert.match(await p.locator('#sheet').innerText(),/Confirmed/);
  await act('changeVisit','school');await act('submitChange','school');await act('close');await act('visit','school');assert.match(await p.locator('#sheet').innerText(),/Change requested/);await act('close');
 });
 await check('Messages and sample replies stay in their own child and service thread',async()=>{
  await scope('R');await openPage('messages');await act('thread','learning');await p.fill('#replyText','Example reply for tutoring');await p.getByRole('button',{name:'Send sample message'}).click();assert.match(await p.locator('#sheet').innerText(),/Example reply for tutoring/);await act('close');
  await scope('A');await act('thread','office');assert.doesNotMatch(await p.locator('#sheet').innerText(),/tutoring/);await act('close');
 });
 await check('Document review updates only the matching child and Home task',async()=>{
  await scope('R');await openPage('documents');await act('document','learning');await act('finishDoc','learning');await act('close');await has('Completed');
  await scope('A');await has('Needs review');await openPage('home');await has('Review enrollment form');
 });
 await check('Contacts and communication preferences are reachable away from Home and scoped by organization',async()=>{
  await lacks('Extension 2');await openPage('contacts');await has('Extension 2');await openPage('prefs');await act('texts','J');await act('toggleTexts','J');await act('close');await has('Juniper Family Care · Off');await has('Northstar Learning · Off');
 });
 await check('Billing-only sibling appears on Home and cannot open clinical data',async()=>{
  await setting('persona','limited');assert.match(await action('child','R').innerText(),/Billing only/);await scope('R');await lacks('Reading');await has('Add payment method');
  await openPage('visits');await has('current access');await lacks('Robin');await openPage('messages');await lacks('materials');
 });
 await check('Restricted sibling can see shared paperwork without visits or billing',async()=>{
  await setting('persona','restricted');await scope('R');await has('learning agreement');await lacks('payment method');await lacks('Robin');await openPage('documents');await has('Needs review');
 });
 await check('Billing-only account has no clinical summaries or conversation content',async()=>{
  await setting('persona','payer');await has('Billing access');await lacks('Maya');await openPage('billing');await has('No statement shared');await openPage('messages');await has('current access');await lacks('Directions');
 });
 await check('Coverage restriction leaves insurance visible and suppresses card and payer actions',async()=>{
  await setting('persona','coverage');await lacks('Add payment method');await openPage('billing');await has('Medicaid on file');await has('Unavailable');assert.equal(await action('setup').count(),0);assert.equal(await action('wallet').count(),0);
 });
 await check('Removed relationship disappears from every destination and child selector',async()=>{
  await setting('persona','revoked');assert.equal(await action('child','R').count(),0);for(const dest of ['home','billing','messages','visits','documents','team']){await openPage(dest);await lacks('Riley');await lacks('Northstar');}
 });
 await check('Loading is local, shell remains usable, and a delayed section resolves',async()=>{
  await setting('persona','family');await setting('state','loading');await has('Loading visits');await has('Add payment method');await act('wallet');await act('close');
  await p.getByText('Next visit · Alex').waitFor({timeout:6000});
 });
 await check('Empty, failed, retry and locked states have distinct content',async()=>{
  await setting('state','empty');await has('No upcoming visits');await setting('state','error');await has('Visits unavailable');await has('Add payment method');await has('Couldn’t load assigned forms');await lacks('Review enrollment form');await act('retryAssigned');await has('Review enrollment form');await has('Visits unavailable');
  await openPage('billing');await has('Billing unavailable');await lacks('$25');await act('retry');await has('$25');
  await act('security');await act('lock');await has('Portal locked');assert.doesNotMatch(await p.locator('#layout').innerText(),/Alex|Riley|Jamie|Northstar/);await act('unlock');await has('Your family');
 });
 await check('Medicaid care requires no card while a self-pay sibling retains independent payment setup',async()=>{
  await setting('persona','mixed');await has('Add payment method for Riley');await act('wallet');assert.doesNotMatch(await p.locator('#sheet').innerText(),/Juniper/);await act('close');
  await scope('A');await lacks('Add payment method');await openPage('billing');await has('No card required');assert.equal(await action('setup').count(),0);
  await p.getByText('Private payment settings').click();await act('voluntary','A');await act('saveCard','J');await act('close');await has('No card required');
 });
 await check('Authorized guardian can update secondary insurance and submit both sample card images without payment setup',async()=>{
  await setting('persona','coverage');await openPage('billing');await act('insurance','A');await p.selectOption('#policySlot','Secondary');await p.check('#frontCard');await p.check('#backCard');await p.locator('#policyForm input[required]').check();await p.getByRole('button',{name:'Submit for billing review'}).click();await act('close');await has('Update awaiting review');
  await act('insurance','A');assert.match(await p.locator('#sheet').innerText(),/Secondary submitted · Card front and back/);await act('close');
 });
 await check('New assignment appears for its recipient and child on Home and in Documents then clears after completion',async()=>{
  await setting('persona','family');await p.locator('#review').evaluate(d=>d.open=true);await act('assignSample','office');await has('Complete family check-in');await scope('R');await lacks('Complete family check-in');await scope('A');await openPage('documents');await has('Family check-in');await act('assigned','office');await act('finishAssigned','office');await act('close');await openPage('home');await lacks('Complete family check-in');
 });
 await check('Requested treatment-plan acknowledgment is version specific and a shared learning plan can be view only',async()=>{
  await scope('all');await openPage('plans');await act('plan','learning');assert.match(await p.locator('#sheet').innerText(),/Shared for viewing/);assert.equal(await p.locator('#planSignature').count(),0);await act('close');
  await act('plan','office');await p.locator('#planSignature button').click();assert.ok(await p.locator('#planSignature').isVisible());await p.fill('#demoSigner','Jamie Dale');await p.check('#reviewPlan');await p.locator('#planSignature button').click();assert.match(await p.locator('#sheet').innerText(),/Version 2/);await act('close');await openPage('home');await lacks('Sign treatment plan');await openPage('plans');await act('plan','office');assert.match(await p.locator('#sheet').innerText(),/acknowledged this version/);await act('close');
 });
 await check('Grandparent reminder consent, independent second guardian invitation and personal reminder timing',async()=>{
  await scope('A');await openPage('familyAccess');await act('reminderContact','A');await p.check('#emailReminder');await p.check('#smsReminder');
  await p.locator('#reminderForm button').click();assert.ok(await p.locator('#reminderForm').isVisible());
  for(const c of await p.locator('#contactConsent input').all())await c.check();
  await p.locator('#reminderForm button').click();assert.match(await p.locator('#sheet').innerText(),/must reply START/);await act('close');await has('awaiting START');
  await act('inviteGuardian','A');await act('sendGuardian','A');await act('close');await has('Invitation pending');
  await act('schedule','A');await p.selectOption('#reminderMode','Turn off my appointment reminders');await p.locator('#reminderSchedule button').click();await act('close');await has('Turn off my appointment reminders');await has('awaiting START');await scope('R');await lacks('Invitation pending');
 });
 await check('Visit confirmation, cancellation preview and school absence are scoped even with reminders off',async()=>{
  await scope('A');await openPage('home');await act('visit','office');await act('confirmVisit','office');await act('declineVisit','office');await act('close');await act('visit','office');assert.match(await p.locator('#sheet').innerText(),/Confirmed/);await act('declineVisit','office');await act('commitDecline','office');await act('close');await openPage('visits');await has('Cancelled');await act('visit','school');await act('declineVisit','school');await act('commitDecline','school');await act('close');await has('Absence reported');
 });
 await check('Event RSVP can be changed after a response without changing a visit or sibling',async()=>{
  await scope('R');await openPage('home');await act('event','learning');await act('eventReply','Maybe');await act('close');await lacks('RSVP to family reading night');
  await openPage('visits');await has('RSVP Maybe');await act('event','learning');await act('eventReply','Yes');await act('close');await has('RSVP Yes');await has('Reading tutoring');await scope('A');await lacks('Family reading night');
 });
 await check('Billing-only account cannot invite a guardian, sign plans, RSVP or modify undisclosed insurance',async()=>{
  await setting('persona','payer');await openPage('more');await lacks('Shared plans');await lacks('Family contacts');await openPage('billing');assert.equal(await action('insurance').count(),0);await openPage('visits');assert.equal(await action('event').count(),0);assert.equal(await action('visit').count(),0);
 });
 await check('Desktop has a navigation rail, mobile has bottom tabs, neither layout overflows',async()=>{
  const desktop=await browser.newPage({viewport:{width:1280,height:850}});
  await desktop.goto(url);await sizeOK(desktop);assert.ok(await desktop.locator('#side').isVisible());assert.ok(!await desktop.locator('#bottom').isVisible());
  await shot(desktop,'desktop-home.png');await desktop.goto(url+'/mobile');assert.ok(await desktop.locator('#bottom').isVisible());assert.ok((await desktop.locator('#surface').boundingBox()).width<=400);
  for(const width of [320,375,430,768,1024]){await desktop.setViewportSize({width,height:780});await desktop.goto(url);await sizeOK(desktop);}
  await desktop.close();
 });
 await check('Standalone HTML opens offline from disk',async()=>{
  const local=await browser.newContext();const file=await local.newPage();
  const network=[];file.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  await file.goto(require('node:url').pathToFileURL(path.join(__dirname,'mobile.html')).href);
  await file.getByRole('heading',{name:'Your family',exact:true}).waitFor();await local.setOffline(true);await file.getByRole('button',{name:'Add payment method',exact:false}).click();assert.ok(await file.locator('#sheet').isVisible());assert.deepEqual(network,[]);await local.close();
 });
 await check('No external requests or JavaScript page errors',async()=>{assert.deepEqual(external,[]);assert.deepEqual(errors,[]);});
 const result={engine:'Playwright WebKit '+browser.version(),device:'iPhone 13 emulation and desktop WebKit',passed:cases.length,cases,profiles,scope:'Synthetic, offline design prototype. Paced HTML delivery over loopback. No clinical, processor, carrier, or production session.'};
 fs.writeFileSync(path.join(__dirname,'webkit-results.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({passed:cases.length,engine:result.engine,profiles}));
}
main().catch(error=>{console.error('Passed before failure:',cases.length,error);process.exitCode=1;}).finally(async()=>{await browser?.close();server?.close();});
