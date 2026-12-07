import {beforeAll,afterAll,beforeEach,it,expect,vi} from 'vitest';
import express from 'express';
import {createServer} from 'node:http';
const m=vi.hoisted(()=>({context:vi.fn(),confirm:vi.fn()}));
vi.mock('../../services/portalTransitionTexts.service.js',()=>({transitionTextContext:m.context,confirmTransitionTexts:m.confirm}));
vi.mock('../../middleware/rateLimiter.middleware.js',()=>({publicIntakeLimiter:(_req,_res,next)=>next()}));
import router from '../publicPortalTransitionTexts.routes.js';
let server,origin,signedOutBrowser,signedOutPage;
const runSignedOutBrowser=process.env.NLU_EMAIL_BROWSER==='1';
const context={link:{agency_name:'Synthetic practice'},phone:'+13035550100',version:'current',revision:'safe-revision',disclosure:'Both text services are optional.',
  programs:{reminders:{phone_number:'+13035550101',registration:{termsUrl:'https://auricwell.com/terms',privacyUrl:'https://auricwell.com/privacy'}},care:{phone_number:'+13035550102'}}};
beforeAll(async()=>{const app=express();app.use('/api/public/portal-transition-texts',router);server=createServer(app);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;
  if(runSignedOutBrowser){
   const started=Date.now(),{default:puppeteer}=await import('puppeteer');
   signedOutBrowser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox'],timeout:30000});
   signedOutPage=await signedOutBrowser.newPage();await signedOutPage.bringToFront();
   console.log(JSON.stringify({fixture:'portal-transition-browser-lifecycle',phase:'ready',elapsedMs:Date.now()-started}));
  }
},45000);
afterAll(async()=>{const started=Date.now();try{await signedOutBrowser?.close();}finally{server?.closeAllConnections();if(server)await new Promise(resolve=>server.close(resolve));}
  if(runSignedOutBrowser)console.log(JSON.stringify({fixture:'portal-transition-browser-lifecycle',phase:'closed',elapsedMs:Date.now()-started}));
},30000);
beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue(context);m.confirm.mockResolvedValue({activated:true});});
it('GET is read-only, private, responsive and contains an explicit opt-in action',async()=>{
  const res=await fetch(`${origin}/api/public/portal-transition-texts/synthetic`);const html=await res.text();
  expect(res.status).toBe(200);expect(res.headers.get('cache-control')).toBe('private, no-store');expect(res.headers.get('referrer-policy')).toBe('strict-origin');
  expect(res.headers.get('content-security-policy')).toContain("form-action 'self'");expect(html).toContain('phone ending <strong>0100</strong>');
  expect(html).not.toContain(context.phone);expect(html).toContain('method="post"');expect(html).toContain('activate both text services');
  expect(m.confirm).not.toHaveBeenCalled();
});
it('POST carries explicit consent and shows success without any password setup',async()=>{
  const res=await fetch(`${origin}/api/public/portal-transition-texts/synthetic`,{method:'POST',headers:{Origin:'https://auricwell.com','Content-Type':'application/x-www-form-urlencoded'},
    body:'confirm=yes&version=current&revision=safe-revision'});
  expect(res.status).toBe(200);expect(await res.text()).toContain('Your text consent is saved');
  expect(m.confirm).toHaveBeenCalledWith({token:'synthetic',input:{confirm:'yes',version:'current',revision:'safe-revision'}});
});
it('rejects cross-site submission before processing consent',async()=>{
  const res=await fetch(`${origin}/api/public/portal-transition-texts/synthetic`,{method:'POST',headers:{Origin:'https://other.example.test'}});
  expect(res.status).toBe(403);expect(m.confirm).not.toHaveBeenCalled();
});
it('missing phone offers START without allowing the email link to change contact details',async()=>{
  m.context.mockResolvedValue({...context,phone:null});const html=await (await fetch(`${origin}/api/public/portal-transition-texts/synthetic`)).text();
  expect(html).toContain('<strong>START</strong>');expect(html).not.toContain('<form');expect(m.confirm).not.toHaveBeenCalled();
});
it('hides internal errors and keeps error responses private',async()=>{
  m.context.mockRejectedValue(Error('private diagnostic detail'));const res=await fetch(`${origin}/api/public/portal-transition-texts/synthetic`);
  expect(res.status).toBe(503);expect(await res.text()).not.toContain('private diagnostic');expect(res.headers.get('cache-control')).toContain('no-store');
});
it.skipIf(!runSignedOutBrowser)('accepts an actual signed-out browser agreement without exposing the private link in referrers',async()=>{
 const started=Date.now();
 const publicOrigin='https://auricwell.com',path='/api/public/portal-transition-texts/synthetic';let postedOrigin,postedReferrer;
 try{
  // Process lifecycle is bounded separately; application request and test
  // deadlines, consent checks and private-referrer assertions stay unchanged.
  const page=signedOutPage;await page.setRequestInterception(true);
  page.on('request',async request=>{
   if(!request.url().startsWith(publicOrigin+path))return request.abort();
   const headers={};if(request.headers().origin)headers.Origin=request.headers().origin;
   if(request.method()==='POST'){postedOrigin=request.headers().origin;postedReferrer=request.headers().referer;headers['Content-Type']='application/x-www-form-urlencoded';}
   const response=await fetch(origin+new URL(request.url()).pathname,{method:request.method(),headers,body:request.method()==='POST'?request.postData():undefined});
   const body=await response.text();await request.respond({status:response.status,headers:Object.fromEntries(response.headers),body});
  });
  await page.goto(publicOrigin+path,{waitUntil:'domcontentloaded',timeout:5000});expect(m.confirm).not.toHaveBeenCalled();
  await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:5000}),page.click('button[name="confirm"]')]);
  expect(postedOrigin).toBe(publicOrigin);expect(postedReferrer).toBe(publicOrigin+'/');
  expect(await page.$eval('body',node=>node.textContent)).toContain('Your text consent is saved');
  expect(m.confirm).toHaveBeenCalledExactlyOnceWith({token:'synthetic',input:{version:'current',revision:'safe-revision',confirm:'yes'}});
 }finally{console.log(JSON.stringify({fixture:'portal-transition-browser',elapsedMs:Date.now()-started,submitted:m.confirm.mock.calls.length}));}
},20000);
