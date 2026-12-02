import {beforeAll,afterAll,beforeEach,it,expect,vi} from 'vitest';
import express from 'express';
import {createServer} from 'node:http';
const m=vi.hoisted(()=>({context:vi.fn(),confirm:vi.fn()}));
vi.mock('../../services/portalTransitionTexts.service.js',()=>({transitionTextContext:m.context,confirmTransitionTexts:m.confirm}));
vi.mock('../../middleware/rateLimiter.middleware.js',()=>({publicIntakeLimiter:(_req,_res,next)=>next()}));
import router from '../publicPortalTransitionTexts.routes.js';
let server,origin;
const context={link:{agency_name:'Synthetic practice'},phone:'+13035550100',version:'current',revision:'safe-revision',disclosure:'Both text services are optional.',
  programs:{reminders:{phone_number:'+13035550101',registration:{termsUrl:'https://auricwell.com/terms',privacyUrl:'https://auricwell.com/privacy'}},care:{phone_number:'+13035550102'}}};
beforeAll(async()=>{const app=express();app.use('/api/public/portal-transition-texts',router);server=createServer(app);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;});
afterAll(async()=>{server?.closeAllConnections();if(server)await new Promise(resolve=>server.close(resolve));});
beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue(context);m.confirm.mockResolvedValue({activated:true});});
it('GET is read-only, private, responsive and contains an explicit opt-in action',async()=>{
  const res=await fetch(`${origin}/api/public/portal-transition-texts/synthetic`);const html=await res.text();
  expect(res.status).toBe(200);expect(res.headers.get('cache-control')).toBe('private, no-store');expect(res.headers.get('referrer-policy')).toBe('no-referrer');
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
