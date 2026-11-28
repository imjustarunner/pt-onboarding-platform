import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {reactive} from 'vue';
import Analytics from '../PublicWebsiteAnalytics.vue';
import api from '../../../services/api';
import {createWebsiteTracker} from '../../../utils/publicWebsiteAnalytics';
const state=vi.hoisted(()=>({auth:null,route:null}));
vi.mock('vue-router',()=>({useRoute:()=>state.route}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>state.auth}));
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),defaults:{baseURL:'/api'}}}));
vi.mock('../../../utils/publicWebsiteAnalytics',async()=>{const original=await vi.importActual('../../../utils/publicWebsiteAnalytics');return{...original,createWebsiteTracker:vi.fn(()=>({stop:vi.fn()}))};});
const result={site:{title:'ITSCO'},totals:{views:10,visitors:7},rows:[{pagePath:'/p/itsco',targetKey:'page/hero/button',label:'Join our team',kind:'click',count:4,visitors:3,lastSeen:'2026-09-12T12:00:00Z'},{pagePath:'/p/itsco',targetKey:'page/hero',label:'Hero',kind:'section_view',count:9,visitors:7,lastSeen:'2026-09-12T12:00:00Z'}],pages:['/p/itsco'],daily:[],breakdown:[]};
let wrapper;
beforeEach(()=>{vi.clearAllMocks();state.auth=reactive({user:null});state.route=reactive({path:'/p/itsco',query:{}});vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});api.get.mockImplementation(url=>Promise.resolve({data:url.endsWith('/access')?{allowed:true}:result}));});
afterEach(()=>{wrapper?.unmount();document.body.innerHTML='';vi.unstubAllGlobals();});
const mountIt=()=>wrapper=mount(Analytics,{attachTo:document.body,global:{stubs:{Teleport:true}}});
describe('authorized public analytics reports',()=>{
 it('never offers analytics to guests or makes a report-access call',async()=>{mountIt();await flushPromises();expect(wrapper.find('.wa-toolbar').exists()).toBe(false);expect(api.get).not.toHaveBeenCalled();});
 it('hides reports when the server denies a logged-in user',async()=>{state.auth.user={id:4,role:'client'};api.get.mockRejectedValue({response:{status:403}});mountIt();await flushPromises();expect(wrapper.find('.wa-toolbar').exists()).toBe(false);expect(wrapper.find('.wa-panel').exists()).toBe(false);});
 it('shows real metrics, supports search and sort, and closes with Escape',async()=>{state.auth.user={id:1,role:'super_admin'};mountIt();await flushPromises();await wrapper.find('.wa-toolbar button').trigger('click');await flushPromises();await wrapper.findAll('.wa-toolbar button')[1].trigger('click');await flushPromises();expect(wrapper.find('.wa-metrics').text()).toContain('10Page views');expect(wrapper.findAll('tbody tr')).toHaveLength(2);await wrapper.find('input[type=search]').setValue('Join');expect(wrapper.findAll('tbody tr')).toHaveLength(1);await wrapper.find('input[type=search]').setValue('');await wrapper.find('[aria-label="Sort by"]').setValue('count');expect(wrapper.find('tbody tr').text()).toContain('Hero');await wrapper.find('[aria-label="Activity type"]').setValue('click');expect(wrapper.findAll('tbody tr')).toHaveLength(1);await wrapper.find('.wa-panel').trigger('keydown',{key:'Escape'});expect(wrapper.find('.wa-panel').exists()).toBe(false);});
 it('reports load failures without inventing zero traffic',async()=>{state.auth.user={id:1,role:'super_admin'};api.get.mockImplementation(url=>url.endsWith('/access')?Promise.resolve({data:{allowed:true}}):Promise.reject(new Error('offline')));mountIt();await flushPromises();await wrapper.find('.wa-toolbar button').trigger('click');await flushPromises();await wrapper.findAll('.wa-toolbar button')[1].trigger('click');await flushPromises();expect(wrapper.find('[role=alert]').text()).toContain('Unable to load');expect(wrapper.find('.wa-metrics').exists()).toBe(false);});
 it('removes a previously authorized report immediately when the user signs out',async()=>{state.auth.user={id:1,role:'super_admin'};mountIt();await flushPromises();await wrapper.find('.wa-toolbar button').trigger('click');await flushPromises();expect(wrapper.find('.wa-toolbar').exists()).toBe(true);state.auth.user=null;await flushPromises();expect(wrapper.find('.wa-toolbar').exists()).toBe(false);});
});

it('shows separate document totals and filters download requests',async()=>{
 state.auth.user={id:1,role:'super_admin'};
 const docs={...result,totals:{...result.totals,documentViews:12,documentDownloads:5},rows:[
 {pagePath:'/p/itsco/schools',targetKey:'page/school-partnership-guide/view-guide',label:'View School Partnership Guide',kind:'document_view',count:12,visitors:9},
 {pagePath:'/p/itsco/schools',targetKey:'page/school-partnership-guide/download-guide',label:'Download School Partnership Guide',kind:'document_download',count:5,visitors:4}]};
 api.get.mockImplementation(url=>Promise.resolve({data:url.endsWith('/access')?{allowed:true}:docs}));
 mountIt();await flushPromises();await wrapper.find('.wa-toolbar button').trigger('click');await flushPromises();await wrapper.findAll('.wa-toolbar button')[1].trigger('click');await flushPromises();
 expect(wrapper.find('.wa-metrics').text()).toContain('12Document views');expect(wrapper.find('.wa-metrics').text()).toContain('5Download requests');
 await wrapper.find('[aria-label="Activity type"]').setValue('document_download');expect(wrapper.findAll('tbody tr')).toHaveLength(1);expect(wrapper.find('tbody tr').text()).toContain('Download School Partnership Guide');
});

it('loads a reporting-only site inline on its protected admin route with total and average time',async()=>{
 state.auth.user={id:1,role:'super_admin'};state.route.path='/admin/website-analytics/auricwell';
 const timed={...result,site:{title:'AuricWell website analytics'},totals:{views:2,visitors:2,durationMs:60000},pages:['/p/auricwell/demo/clients'],rows:[{pagePath:'/p/auricwell/demo/clients',targetKey:'page/client-chart',label:'Client chart',kind:'section_time',count:4,visitors:2,durationMs:60000}],engagement:[{pagePath:'/p/auricwell/demo/clients',targetKey:'page/client-chart',label:'Client chart',kind:'section_time',visitors:2,durationMs:60000}]};
 api.get.mockImplementation(url=>Promise.resolve({data:url.endsWith('/access')?{allowed:true}:timed}));
 wrapper=mount(Analytics,{attachTo:document.body,props:{siteSlug:'auricwell',reportOnly:true},global:{stubs:{Teleport:true}}});
 await flushPromises();
 expect(wrapper.find('.wa-toolbar').exists()).toBe(false);expect(wrapper.find('[role=region]').exists()).toBe(true);
 expect(api.get).toHaveBeenCalledWith('/website-analytics/auricwell',expect.objectContaining({params:expect.objectContaining({page:''})}));
 expect(wrapper.findAll('table')[0].text()).toContain('Total active time');expect(wrapper.findAll('table')[0].text()).toContain('1m 0s');expect(wrapper.findAll('table')[0].text()).toContain('30s');
 expect(wrapper.text()).toContain('heartbeat segments, not page views');
 expect(document.documentElement.style.overflow).not.toBe('hidden');
 await wrapper.findAll('table')[0].find('tbody button').trigger('click');await flushPromises();
 expect(wrapper.find('.wa-duration-summary').text()).toBe('1m 0s of visible active viewing time for this area');
});

it.each(['/p/itsco/make-a-referral','/p/itsco/enroll'])('does not collect visitor events on care entry page %s',async path=>{state.route.path=path;state.route.meta={publicCareEntry:true};mountIt();await flushPromises();expect(createWebsiteTracker.mock.calls.at(-1)[0].canTrack()).toBe(false);expect(api.get).not.toHaveBeenCalled();});
