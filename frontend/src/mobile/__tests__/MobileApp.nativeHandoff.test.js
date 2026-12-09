import {it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {createMemoryHistory,createRouter} from 'vue-router';
const mocks=vi.hoisted(()=>({request:vi.fn(),apiRequest:vi.fn(),post:vi.fn(),get:vi.fn()}));
vi.mock('../transport.js',()=>({native:true,apiOrigin:'https://auricwell.com',quickApiBase:'https://auricwell.com/api/quick-view',MobileDevice:{request:mocks.request,pendingNotification:async()=>({}),reveal:async()=>{},status:async()=>({biometrics:false}),addListener:async()=>({remove(){}})},mobileApi:{get:mocks.get,post:mocks.post,request:mocks.apiRequest},accountUrl:(agency,path='account-info')=>agency?.loginUrl?new URL(path,agency.loginUrl.replace(/login$/,'')).href:'',mobileRequestError:e=>e.message}));
vi.mock('axios',()=>({default:{post:mocks.post,interceptors:{response:{use:vi.fn(),eject:vi.fn()}}}}));
vi.mock('../../services/api',()=>({default:{get:mocks.get,post:mocks.post}}));
import App from '../MobileApp.vue';
it('opens the ordinary native browser destination without submitting or exposing a mobile grant',async()=>{
 const profile={surface:'staff',user:{id:1},workspace:{id:10,loginUrl:'https://app.itsco.health/test/login'},agencies:[{id:10,loginUrl:'https://app.itsco.health/test/login'}],appLock:{method:'code',hasCode:true,usesAccountCode:true},notifications:{enabled:false}};
 mocks.request.mockImplementation(async({path})=>{if(path==='/resume')throw {code:'MOBILE_LOCKED'};return path==='/session'?{userId:1,workspace:profile.workspace,appLock:profile.appLock}:{sessionToken:'private-mobile-grant',userId:1,agencyId:10,profile};});mocks.get.mockResolvedValue({data:profile});mocks.post.mockResolvedValue({});
 const open=vi.spyOn(window,'open').mockImplementation(()=>null),submit=vi.spyOn(HTMLFormElement.prototype,'submit').mockImplementation(()=>{});
 history.replaceState({},'','/mobile');const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{template:'<span />'}}]});await router.push('/mobile');
 const w=mount(App,{global:{plugins:[router],stubs:{QuickView:{props:['mobileSession'],emits:['open-main'],template:'<div data-test="workspace"/>'}}}});await flushPromises();
 expect(w.find('[data-test="workspace"]').exists()).toBe(false);await w.get('input[type=password]').setValue('123456');await w.get('form').trigger('submit');await flushPromises();
 expect(mocks.request.mock.calls.some(([request])=>request.path==='/resume')).toBe(true);
 await vi.waitFor(()=>expect(w.html()).toContain('data-test="workspace"'));w.findComponent('[data-test="workspace"]').vm.$emit('open-main',{kind:'client',agencyId:10,clientId:31});await flushPromises();
 expect(open).toHaveBeenCalledWith('https://app.itsco.health/test/admin/clients/31','_blank','noopener,noreferrer');expect(submit).not.toHaveBeenCalled();expect(String(open.mock.calls)).not.toContain('private-mobile-grant');
 w.unmount();open.mockRestore();submit.mockRestore();
});

it('switches the iOS workspace through the scoped mobile API and waits for the authorized response', async () => {
 const first={id:10,name:'First'}, second={id:20,name:'Second'};
 const profile={surface:'staff',user:{id:7},workspace:first,agencies:[first,second],appLock:{method:'code'},notifications:{enabled:false}};
 const session={sessionToken:'fixture-first',userId:7,agencyId:10,profile,expiresAt:'2099-01-01T01:00:00Z'};
 mocks.request.mockReset().mockImplementation(async request=>{
  if(request.path==='/session')return {userId:7,workspace:first,appLock:profile.appLock};
  if(request.path==='/resume')return session;
  throw Error('Unexpected fixture operation');
 });
 mocks.apiRequest.mockResolvedValue({data:{...session,agencyId:20,sessionToken:'fixture-second',profile:{...profile,workspace:second}}});
 mocks.get.mockResolvedValue({data:profile});
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{template:'<span />'}}]});
 await router.push('/mobile');
 const w=mount(App,{global:{plugins:[router],stubs:{QuickView:{props:['mobileSession'],emits:['open-workspace-item'],template:'<div data-test="workspace"/>'}}}});
 try{
  await flushPromises();
  const workspace=()=>w.findComponent('[data-test="workspace"]');
  workspace().vm.$emit('open-workspace-item',{agencyId:20,query:{view:'calendar'}});
  await flushPromises();
  expect(mocks.apiRequest).toHaveBeenCalledWith({method:'POST',url:'/workspace',data:{agencyId:20},headers:{'X-Quick-View-Session':'fixture-first'}});
  expect(mocks.request.mock.calls.some(([request])=>request.path==='/workspace')).toBe(false);
  expect(workspace().props('mobileSession').agencyId).toBe(20);
 }finally{w.unmount();}
});
