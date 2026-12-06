// Local-only browser checks: real enrollment components, synthetic API adapter.
// No application sign-in, email, CAPTCHA verification or production data access.
import assert from 'node:assert/strict';
import {realpathSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'vite';
import vue from '@vitejs/plugin-vue';
import puppeteer from '../../backend/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js';
const root=new URL('../',import.meta.url).pathname;
const virtual='virtual:nlu-enrollment-retest';
const cacheDir=mkdtempSync(join(tmpdir(),'nlu-retest-vite-'));
const source=`
import {mount,flushPromises} from '@vue/test-utils';
import {createPinia} from 'pinia';
import {createMemoryHistory,createRouter} from 'vue-router';
import View from '/src/views/PublicIntakeSigningView.vue';
import Landing from '/src/components/adaptive-intake/AdaptiveJoinLanding.vue';
import Payment from '/src/components/public-intake/PublicIntakeInsurancePaymentStep.vue';
import Website from '/src/views/public/NluPublicWebsite.vue';
import {contrastRatio} from '/src/utils/colorContrast.js';
import api from '/src/services/api.js';
import {buildCounselingDependentEnSteps} from '/@fs${root}../backend/src/data/counselingIntakeDependentEn.js';
import '/src/style.css';
const scenario=new URLSearchParams(location.search).get('scenario')||'agreement';
const clinical=scenario==='clinical';
const agency={id:6,name:'Next Level Up',slug:'nlu',organization_type:'agency'};
const requests=[];
api.defaults.adapter=async config=>{
 requests.push(config.url);
 const data=config.url==='/public-intake/synthetic-retest'?{link:{id:1,form_type:'intake',scope_type:'agency',organization_id:6,master_channel:clinical?'counseling':'tutoring',inherits_office_master:1,intake_fields:[],intake_steps:clinical?buildCounselingDependentEnSteps():[{id:'parent-communications',type:'communications',label:'Communication choices'}],create_guardian:true,create_client:true},agency,organization:agency,branding:{agencyName:'Next Level Up',logoUrl:'/assets/nlu/logo.png',colorPalette:{primary:'#6dccc0'}},templates:[]}:config.url.endsWith('/progress')?{submissionId:12,intakeData:null}:config.url==='/public/marketing-pages/nlu'?{page:{slug:'nlu',branding:{}}}:config.url.endsWith('learning-catalog')?{catalog:{packages:[],tiers:[{fees:{virtual:4000}},{fees:{virtual:6500}}]}}:config.url.endsWith('portal-credentials')?{username:'synthetic@example.test',portalLoginUrl:'https://app.nextleveluplcc.com/login'}:{};
 return {data,status:200,statusText:'OK',headers:{},config};
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/intake/:publicKey',component:View},{path:'/p/nlu/:section?',component:Website}]});
await router.push('/intake/synthetic-retest?session=synthetic-session');await router.isReady();
const w=mount(View,{attachTo:document.body,global:{plugins:[createPinia(),router]}});
await flushPromises();
w.vm.intakeForSelf=false;w.vm.serviceSubject='dependent';w.vm.guardianEmail='synthetic@example.test';w.vm.guardianFirstName='Demo';w.vm.guardianMiddleName='Middle';w.vm.guardianLastName='Parent';w.vm.clients=[{firstName:'Demo',middleName:'Middle',lastName:'Student',dateOfBirth:'2014-01-01'}];w.vm.intakeResponses.clients[0]={school_grade:'7',school_name:'Example School'};w.vm.step=2;
await flushPromises();
async function page(id){w.vm.currentFlowIndex=w.vm.flowSteps.findIndex(s=>(s.sourceId||s.id)===id);await flushPromises();if(w.vm.currentFlowIndex<0)throw Error('Missing page '+id);}
await page(clinical?'counseling_dep_about_child':'tutoring_services_agreement');
window.retest={w,page,requests,async tick(){await flushPromises();},landing(){return mount(Landing,{attachTo:document.body,global:{plugins:[router]},props:{agencySlug:'nlu',serviceType:'tutoring',config:{agency,branding:{colorPalette:{primary:'#6dccc0'}},copy:{fullTitle:'Tutoring Enrollment'}},quick:{title:'Interest',cta:'Start'},full:{title:'Tutoring Enrollment',programTitle:'Therapy + Tutoring Enrollment',enabled:true,cta:'Enroll'}}});},payment(){const p=mount(Payment,{attachTo:document.body,props:{insuranceInfo:{isSelfPay:true,payerChoice:'self_pay'},guardianName:'Demo Middle Parent',clientNames:['Demo Middle Student'],paymentCollectionAvailable:false,'onUpdate:insuranceInfo':v=>p.setProps({insuranceInfo:v})}});window.retest.active=p;return p;},async website(){window.retest.active?.unmount();await router.push('/p/nlu/tutoring');const site=mount(Website,{attachTo:document.body,global:{plugins:[createPinia(),router]}});window.retest.active=site;await flushPromises();},colors(selector){const style=getComputedStyle(document.querySelector(selector));const hex=c=>'#'+c.match(/[0-9.]+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');return{foreground:style.color,background:style.backgroundColor,ratio:contrastRatio(hex(style.color),hex(style.backgroundColor))};}};
`;
const server=await createServer({configFile:false,root,cacheDir,resolve:{alias:{'@':root+'src'}},plugins:[vue(),{name:'local-retest',resolveId:id=>id===virtual?'\0'+virtual:null,load:id=>id==='\0'+virtual?source:null,configureServer(server){server.middlewares.use((req,res,next)=>{if(!req.url.startsWith('/__retest'))return next();res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><script type="module" src="/@id/__x00__'+virtual+'"></script></body></html>');});}}],server:{host:'127.0.0.1',port:0,fs:{allow:[root,new URL('../../',import.meta.url).pathname,realpathSync(root+'node_modules')]}},optimizeDeps:{noDiscovery:true,entries:[],include:['vue','pinia','vue-router','@vue/test-utils','axios']}});
let browser;
const results=[];
try{
 await server.listen();
 const port=server.httpServer.address().port;
 browser=await puppeteer.launch({headless:"new",executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--no-sandbox']});
 for(const width of [390,1280]){
  const page=await browser.newPage();await page.setViewport({width,height:900});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);page.on('request',request=>{const url=request.url();if(url.startsWith('http://127.0.0.1:')||url.startsWith('data:'))request.continue();else request.abort();});
  await page.goto('http://127.0.0.1:'+port+'/__retest',{waitUntil:'networkidle0'});await page.waitForFunction(()=>!!window.retest,{timeout:30000});
  const metrics=await page.evaluate(()=>{
   const block=document.querySelector('.tutoring-agreement-content');const p=block.querySelector('section p');const box=block.getBoundingClientRect();
   return {headings:block.querySelectorAll('details h3').length,font:parseFloat(getComputedStyle(p).fontSize),width:box.width,right:box.right,viewport:innerWidth,open:block.querySelector('details').open,innerScroll:block.querySelector('details').scrollHeight>block.querySelector('details').clientHeight+1,overflow:document.documentElement.scrollWidth>innerWidth+1};
  });
  assert.equal(metrics.headings,8);assert.ok(metrics.font>=16);assert.ok(metrics.width>=Math.min(300,width-80));assert.ok(metrics.right<=width+1);assert.equal(metrics.open,true);assert.equal(metrics.overflow,false);assert.equal(metrics.innerScroll,false);
  assert.ok((await page.$eval('.tutoring-price-review',el=>el.textContent)).includes('$40–$65'));
  const buttonColors=await page.evaluate(()=>window.retest.colors('.public-intake .actions .btn-primary'));assert.ok(buttonColors.ratio>=4.5,JSON.stringify(buttonColors));
  await page.evaluate(async()=>{window.retest.w.vm.inPageLocale='es';await window.retest.tick();});
  assert.ok((await page.$eval('.tutoring-agreement-content details h3',el=>el.textContent)).includes('Servicios educativos'));
  await page.evaluate(async()=>{window.retest.w.vm.inPageLocale='en';await window.retest.tick();});
  await page.evaluate(async()=>{await window.retest.page('learning-enrollment');});
  await page.select('select[aria-required="true"]','7');
  await page.evaluate(async()=>{await window.retest.tick();await window.retest.page('tutoring_provider_preference');await window.retest.page('learning-enrollment');});
  assert.equal(await page.$eval('select[aria-required="true"]',el=>el.value),'7');
  await page.evaluate(async()=>{await window.retest.page('tutoring_optional_school_release');const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Yes, for the uses I select');button.click();await window.retest.tick();});
  assert.ok(await page.$('[data-question-key="tutoring_school_contact"]'));
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.df-choice-btn--selected')).backgroundColor==='rgb(109, 204, 192)');
  const choiceColors=await page.evaluate(()=>window.retest.colors('.df-choice-btn--selected'));assert.ok(choiceColors.ratio>=4.5,JSON.stringify(choiceColors));
  const completion=await page.evaluate(async()=>{window.retest.w.vm.step=3;await window.retest.tick();const success=document.querySelector('.intake-thankyou-banner'),portal=document.querySelector('.enrollment-portal');return{successFirst:!!(success.compareDocumentPosition(portal)&Node.DOCUMENT_POSITION_FOLLOWING),setupEnabled:!portal.querySelector('button').disabled,preparing:portal.textContent.includes('Preparing portal access'),previewRequests:window.retest.requests.filter(url=>url.endsWith('/portal-credentials')).length,nextSteps:document.querySelectorAll('.tutoring-next-steps li').length};});
  assert.equal(completion.successFirst,true);assert.equal(completion.setupEnabled,true);assert.equal(completion.preparing,false);assert.equal(completion.previewRequests,0);assert.equal(completion.nextSteps,3);
  const signature=await page.evaluate(async()=>{window.retest.w.unmount();const p=window.retest.payment();await window.retest.tick();return !!document.querySelector('.pi-ip-auth input[type="text"]');});
  const input=await page.$('.pi-ip-auth input[type="text"]')||await page.$('input[placeholder="Your name"]');
  // The shared normalization is exercised on real keypresses with a parent v-model roundtrip.
  const signatureInput= input || (await page.$$('.pi-ip-auth-sign input[type="text"]'))[0];
  assert.ok(signatureInput,'Payment signature input rendered');await signatureInput.type('Demo Middle Parent');assert.equal(await signatureInput.evaluate(el=>el.value),'Demo Middle Parent');
  await page.evaluate(async()=>{await window.retest.website();});
  const website=await page.evaluate(()=>({pricing:document.querySelector('#nlu-learning-start').textContent.includes('$40–$65'),anchor:!!document.querySelector('.nlu-hero a[href="#nlu-learning-start"]'),overflow:document.documentElement.scrollWidth>innerWidth+1}));
  assert.equal(await page.evaluate(()=>window.retest.requests.filter(url=>url.endsWith('learning-catalog')).length),1);
  assert.equal(website.pricing,true);assert.equal(website.anchor,true);assert.equal(website.overflow,false);
  assert.deepEqual(errors,[],'No browser script errors');
  results.push({width,...metrics,buttonColors,choiceColors,completion,website,gradeRetained:true,schoolPermission:true,signatureSpaces:true,spanishAgreement:true});
  await page.close();
 }
 const page=await browser.newPage();await page.setViewport({width:390,height:900});
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__retest?scenario=clinical',{waitUntil:'networkidle0'});await page.waitForFunction(()=>!!window.retest,{timeout:30000});
 const clinical=await page.evaluate(async()=>{const {w}=window.retest;const school=!!document.querySelector('[data-question-key="school_name"]');w.vm.officeEssentialOnlyMode=true;await window.retest.tick();const reason=w.vm.flowSteps.find(s=>s.fields?.some(f=>f.key==='main_reason_and_concerns'));const label=document.querySelector('.intake-sex-plus');return {reasonKept:!!reason,school,sexLabel:label?.textContent.trim(),sexButtonWidth:label?.getBoundingClientRect().width,fullName:w.vm.guardianDisplayNameForInsurance};});
 assert.equal(clinical.reasonKept,true);assert.equal(clinical.school,true);assert.equal(clinical.fullName,'Demo Middle Parent');
 await page.evaluate(()=>{window.retest.w.unmount();window.retest.landing();});
 assert.ok((await page.$eval('.ajl-card--full',el=>el.textContent)).includes('Therapy + Tutoring Enrollment'));
 const quickColors=await page.evaluate(()=>window.retest.colors('.ajl-card--quick .ajl-cta'));assert.ok(quickColors.ratio>=4.5,JSON.stringify(quickColors));
 results.push({clinical,bridgeTitle:true,quickColors});await page.close();
 const startup=await browser.newPage();await startup.setRequestInterception(true);
 startup.on('request',request=>{const url=request.url();if(url.includes('/src/main.js')||!url.startsWith('http://127.0.0.1:'))request.abort();else request.continue();});
 await startup.goto('http://127.0.0.1:'+server.httpServer.address().port+'/p/nlu',{waitUntil:'domcontentloaded'});
 await startup.waitForSelector('#portal-startup-status img[alt="Next Level Up"]');
 assert.ok((await startup.$eval('#portal-startup-status',el=>el.textContent)).includes('Opening Next Level Up'));
 await startup.waitForFunction(()=>{const logo=document.querySelector('#portal-startup-status img');return logo?.complete&&logo.naturalWidth>0;});
 const startupLogo=await startup.$eval('#portal-startup-status img',el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height,naturalWidth:el.naturalWidth,naturalHeight:el.naturalHeight,fit:getComputedStyle(el).objectFit,visibility:getComputedStyle(el).visibility};});
 assert.equal(startupLogo.width,180);assert.equal(startupLogo.height,80);assert.equal(startupLogo.fit,'contain');assert.equal(startupLogo.visibility,'visible');
 assert.ok(startupLogo.naturalHeight/startupLogo.naturalWidth>0.4);
 results.push({brandedStartupBeforeApp:true,startupLogo});await startup.close();
 console.log(JSON.stringify({localOnly:true,results},null,2));
}finally{await browser?.close();await server.close();rmSync(cacheDir,{recursive:true,force:false});}
