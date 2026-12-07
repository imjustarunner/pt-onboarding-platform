import {beforeAll,afterAll,beforeEach,it,expect,vi} from 'vitest';
import {JSDOM} from '../../../../frontend/node_modules/jsdom/lib/api.js';
const m=vi.hoisted(()=>({context:vi.fn(),submit:vi.fn()}));
vi.mock('../appointmentEmailActions.service.js',()=>({appointmentEmailActionContext:m.context,submitAppointmentEmailAction:m.submit,appointmentEmailActions:school=>school?['cancel']:['confirm','cancel','reschedule'],actionLabels:{confirm:'Confirm',cancel:'Cancel',reschedule:'New time'}}));
vi.mock('../appointmentEmailDetails.service.js',()=>({appointmentEmailTutorName:async a=>a.businessType==='tutoring'?'Finley QA':''}));
vi.mock('../appointmentJoinEmail.service.js',()=>({appointmentJoinEmail:async()=>({url:'https://example.test/tutoring/invite#synthetic-only',label:'Join tutoring session'})}));
vi.mock('../appointmentServiceSetting.service.js',()=>({formatAppointmentTime:()=> 'Wednesday, 2 PM'}));
vi.mock('../clinicalPortalSetupEmail.service.js',()=>({readClinicalPortalSetup:vi.fn(),completeClinicalPortalSetup:vi.fn()}));
import router from '../../routes/publicAppointmentResponse.routes.js';
import express from 'express';
import {createRequire} from 'node:module';
const runSignedOutBrowser = process.env.NLU_EMAIL_BROWSER === '1';
let signedOutBrowser, signedOutPage;
beforeAll(async () => {
 if (!runSignedOutBrowser) return;
 const started = Date.now();
 const {default:puppeteer} = await import('puppeteer');
 signedOutBrowser = await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox'],timeout:30000});
 signedOutPage = await signedOutBrowser.newPage();
 await signedOutPage.bringToFront();
 console.log(JSON.stringify({fixture:'family-portal-browser-lifecycle',phase:'ready',elapsedMs:Date.now()-started}));
},45000);
afterAll(async () => {
 const started = Date.now();
 await signedOutBrowser?.close();
 if (runSignedOutBrowser) console.log(JSON.stringify({fixture:'family-portal-browser-lifecycle',phase:'closed',elapsedMs:Date.now()-started}));
},30000);
const handler=method=>router.stack.find(l=>l.route?.path === '/:token' && l.route.methods[method]).route.stack[0].handle;
let res,req;
beforeEach(()=>{
 vi.resetAllMocks();res={set:vi.fn().mockReturnThis(),type:vi.fn().mockReturnThis(),status:vi.fn().mockReturnThis(),send:vi.fn(),redirect:vi.fn()};
 req={params:{token:'a'.repeat(64)},query:{action:'cancel'},baseUrl:'/api/public/appointment-response',body:{},get:h=>h==='host'?'portal.example.test':undefined};
 m.context.mockResolvedValue({row:{status:'ready'},appt:{},setting:{isSchool:false},context:{tenant:{name:'ITSCO'},brand:{name:'ITSCO',displayName:'AuricWell Portal',clinical:true,products:[],replyTo:'support@itsco.health'}}});
});
it('GET renders a review form without applying a response, including email-link prefetch',async()=>{
 req.get=h=>h==='sec-purpose'?'prefetch':undefined;await handler('get')(req,res);expect(res.send.mock.calls[0][0]).toContain('method="post"');expect(res.send.mock.calls[0][0]).toContain('name="action" value="cancel"');expect(res.send.mock.calls[0][0]).not.toContain('<script');expect(m.submit).not.toHaveBeenCalled();
});
it('accepts the canonical AuricWell origin when a reverse proxy supplies the backend host',async()=>{
 req.body={confirm:'yes',action:'confirm'};req.get=h=>h==='origin'?'https://auricwell.com':h==='host'?'backend-service.run.app':undefined;
 await handler('post')(req,res);expect(m.submit).toHaveBeenCalledWith(req.params.token,'confirm',{reason:undefined,reasonDetail:undefined});expect(res.status).not.toHaveBeenCalled();
});
it('confirms from the email link using one browser POST while GET itself stays read-only',async()=>{
 req.query.action='confirm';await handler('get')(req,res);expect(m.submit).not.toHaveBeenCalled();
 const html=res.send.mock.calls[0][0],post=vi.fn();
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,beforeParse(window){window.HTMLFormElement.prototype.requestSubmit=post;}});
 expect(post).toHaveBeenCalledTimes(1);expect(html).not.toContain('<select');
 dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));expect(post).toHaveBeenCalledTimes(1);
 const nonce=html.match(/<script nonce="([^"]+)"/)[1];expect(res.set).toHaveBeenCalledWith('Content-Security-Policy',expect.stringContaining(`'nonce-${nonce}'`));dom.window.close();
});
it('does not auto-submit prefetches, a neutral landing page, or school confirmations',async()=>{
 req.query.action='confirm';req.get=h=>h==='sec-purpose'?'prefetch':undefined;await handler('get')(req,res);expect(res.send.mock.lastCall[0]).not.toContain('<script');
 req.query={};await handler('get')(req,res);expect(res.send.mock.lastCall[0]).not.toContain('<script');
 const current=await m.context();m.context.mockResolvedValue({...current,setting:{isSchool:true}});req.query.action='confirm';
 await handler('get')(req,res);expect(res.send.mock.lastCall[0]).not.toContain('<script');expect(res.send.mock.lastCall[0]).not.toContain('>Confirm</button>');
});
it('requires an explicit submission and rejects a foreign-origin form',async()=>{
 await handler('post')(req,res);expect(res.status).toHaveBeenCalledWith(400);expect(m.submit).not.toHaveBeenCalled();
 req.body={confirm:'yes',action:'cancel'};req.get=h=>h==='origin'?'https://evil.example.test':'portal.example.test';
 await handler('post')(req,res);expect(res.status).toHaveBeenCalledWith(403);expect(m.submit).not.toHaveBeenCalled();
});
it('accepts an explicit same-origin response and redirects to its receipt',async()=>{
 req.body={confirm:'yes',action:'confirm'};req.get=h=>h==='origin'?'https://portal.example.test':'portal.example.test';
 await handler('post')(req,res);expect(m.submit).toHaveBeenCalledWith(req.params.token,'confirm',{reason:undefined,reasonDetail:undefined});expect(res.redirect).toHaveBeenCalledWith(303,`${req.baseUrl}/${req.params.token}`);
});
it.skipIf(!runSignedOutBrowser)('confirms through an actual signed-out browser POST without a null Origin',async()=>{
 const stages=[],started=Date.now(),stage=name=>stages.push({name,elapsedMs:Date.now()-started});
 const app=express();let decorativeRequests=0;const decorativeUrl='https://assets.example.test/fixture-logo.png';
 app.use(express.urlencoded({extended:false}));app.use('/api/public/appointment-response',router);
 const server=await new Promise(resolve=>{const server=app.listen(0,'127.0.0.1',()=>resolve(server));});
 const origin='http://127.0.0.1:'+server.address().port,actionUrl=origin+'/api/public/appointment-response/'+req.params.token;
 const context={row:{status:'ready'},appt:{},setting:{isSchool:false},context:{tenant:{name:'NLU QA'},brand:{name:'NLU QA',products:[],agencyLogo:decorativeUrl},url:()=>origin}};
 m.context.mockImplementation(async()=>context);m.submit.mockImplementation(async()=>{context.row={status:'completed',result_message:'Your appointment is confirmed.'};});
 const origins=[];
 try{
  // Chrome process startup/teardown have their own bounded fixture hooks. The
  // application test and each browser request retain their original deadlines.
  stage('browser_ready');const page=signedOutPage;await page.setRequestInterception(true);
  // Keep a permitted decorative image pending without making an external request.
  page.on('request',request=>{if(request.url()===decorativeUrl){decorativeRequests++;return;}if(request.method()==='POST')origins.push(request.headers().origin);return request.url().startsWith(origin+'/')?request.continue():request.abort();});
  for(const action of ['confirm','cancel','reschedule']){
   context.row=action==='cancel'?{status:'completed',chosen_action:'confirm',result_message:'Previously confirmed'}:{status:'ready'};context.appt.status='confirmed';context.context.learning=true;
   stage('navigate_'+action);
   const posted=page.waitForResponse(response=>response.url()===actionUrl&&response.request().method()==='POST'&&new URLSearchParams(response.request().postData()).get('action')===action,{timeout:5000});
   const receipt=page.waitForResponse(response=>response.url()===actionUrl&&response.request().method()==='GET',{timeout:5000});
   await page.goto(actionUrl+'?action='+action,{waitUntil:'domcontentloaded',timeout:5000}).catch(error=>{if(!error.message.includes('net::ERR_ABORTED'))throw error;});
   expect((await posted).status()).toBe(303);expect((await receipt).status()).toBe(200);stage('post_'+action);
   await page.waitForFunction(()=>[...document.querySelectorAll('h1,h2')].some(node=>node.textContent==='Response received')&&document.body.textContent.includes('Your appointment is confirmed.'),{timeout:5000});
   expect(await page.$eval('body',node=>node.textContent)).toContain('Your appointment is confirmed.');expect(m.submit).toHaveBeenLastCalledWith(req.params.token,action,{reason:undefined,reasonDetail:undefined});
  }
  expect(m.submit).toHaveBeenCalledTimes(3);expect(origins).toEqual([origin,origin,origin]);expect(decorativeRequests).toBeGreaterThan(0);await page.waitForFunction(()=>document.readyState!=='loading',{timeout:5000});
  stage('read_receipt');const receipt=await fetch(actionUrl);expect(receipt.headers.get('referrer-policy')).toBe('strict-origin');await receipt.arrayBuffer();
 }catch(error){console.error(JSON.stringify({fixture:'family-portal-browser',stages,submitted:m.submit.mock.calls.length,postRequests:origins.length}));throw error;}
 finally{stage('cleanup');server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));console.log(JSON.stringify({fixture:'family-portal-browser',stages,submitted:m.submit.mock.calls.length,postRequests:origins.length}));}
},20000);

it('reviews the exact tutoring appointment and join action without signing in or changing it',async()=>{m.context.mockResolvedValue({row:{status:'ready',client_id:2545,guardian_user_id:1785},appt:{id:498,businessType:'tutoring',modality:'VIRTUAL',status:'scheduled',startAt:'2030-01-02T20:00:00Z',endAt:'2030-01-02T21:00:00Z'},setting:{isSchool:false},context:{learning:true,tenant:{name:'NLU QA'},brand:{name:'NLU QA',products:[]}}});req.query={action:'review'};await handler('get')(req,res);const html=res.send.mock.lastCall[0];expect(html).toContain('Appointment #498');expect(html).toContain('Finley QA');expect(html).toContain('60 minutes');expect(html).toContain('Join tutoring session');expect(html).not.toContain('<script');expect(m.submit).not.toHaveBeenCalled();});

it('renders a date of birth challenge without creating portal access on a GET', async () => {
 const service = await import('../clinicalPortalSetupEmail.service.js');
 service.readClinicalPortalSetup.mockResolvedValue({dependent:true});
 const get=router.stack.find(layer=>layer.route?.path==='/portal-setup/:token'&&layer.route.methods.get).route.stack[0].handle;
 await get(req,res);
 expect(res.send.mock.lastCall[0]).toContain('Your dependent’s date of birth');
 expect(service.completeClinicalPortalSetup).not.toHaveBeenCalled();
});

it.each([undefined, 'documents', 'assessments'])('sends same-origin verification to password setup with the requested task panel: %s', async panel => {
 const service = await import('../clinicalPortalSetupEmail.service.js');
 service.completeClinicalPortalSetup.mockResolvedValue('https://auricwell.com/synthetic/new_account/synthetic');
 const post=router.stack.find(layer=>layer.route?.path==='/portal-setup/:token'&&layer.route.methods.post).route.stack[0].handle;
 req.body={birthDate:'2000-01-02'};req.query.panel=panel;
 req.get=h=>h==='origin'?'https://auricwell.com':undefined;
 await post(req,res);
 expect(service.completeClinicalPortalSetup).toHaveBeenCalledWith(req.params.token,'2000-01-02',{panel});
 expect(res.redirect).toHaveBeenCalledWith(303,'https://auricwell.com/synthetic/new_account/synthetic');
});

it('reports the requested setup email only when the verified delivery succeeds', async () => {
 const service = await import('../clinicalPortalSetupEmail.service.js');
 const post = router.stack.find(layer => layer.route?.path === '/portal-setup/:token' && layer.route.methods.post).route.stack[0].handle;
 req.body = {birthDate: '2000-01-02', delivery: 'email'};
 req.get = key => key === 'origin' ? 'https://auricwell.com' : undefined;
 service.completeClinicalPortalSetup.mockResolvedValueOnce(null);
 await post(req,res);
 expect(service.completeClinicalPortalSetup).toHaveBeenLastCalledWith(req.params.token, req.body.birthDate, {emailLink:true,req,panel:undefined});
 expect(res.send.mock.lastCall[0]).toContain('Check your inbox');
 service.completeClinicalPortalSetup.mockRejectedValueOnce(Object.assign(new Error('Held'), {status:503}));
 await post(req,res);
 expect(res.status).toHaveBeenLastCalledWith(503);
 expect(res.send.mock.lastCall[0]).toContain('could not be sent');
 expect(res.redirect).not.toHaveBeenCalled();
});
