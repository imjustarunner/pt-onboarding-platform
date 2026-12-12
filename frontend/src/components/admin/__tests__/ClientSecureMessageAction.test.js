import{afterEach,beforeEach,it,expect,vi}from'vitest';import{shallowMount,flushPromises}from'@vue/test-utils';import{createPinia}from'pinia';import Panel from'../ClientDetailPanel.vue';
const m=vi.hoisted(()=>({get:vi.fn(),push:vi.fn(),route:{params:{organizationSlug:'auricwell-qa-demo'},query:{},path:'/auricwell-qa-demo/admin/clients'}}));vi.mock('../../../services/api',()=>({default:{get:m.get,put:vi.fn(),post:vi.fn().mockResolvedValue({data:{}}),defaults:{baseURL:'/api'}}}));vi.mock('vue-router',()=>({onBeforeRouteLeave:vi.fn(),useRoute:()=>m.route,useRouter:()=>({push:m.push,replace:vi.fn()})}));let w;
beforeEach(()=>{vi.clearAllMocks();localStorage.clear();localStorage.setItem('user',JSON.stringify({id:1434,role:'support'}));m.get.mockResolvedValue({data:[]});m.push.mockResolvedValue();window.alert=vi.fn();Element.prototype.scrollIntoView=vi.fn();});afterEach(()=>w?.unmount());
const receivedChart = {id:2542,agency_id:450,client_type:'school',source:'PUBLIC_INTAKE_LINK',status:'PACKET'};
async function open(client=receivedChart, {membership=450, guardians=[]}={}) {
  m.get.mockImplementation(async url => {
    if (url === '/users/me/agencies') return {data:[{id:membership}]};
    if (url === '/clients/2542/guardians') return {data:guardians};
    return {data:[]};
  });
  w=shallowMount(Panel,{
    props:{client,agencyId:450},
    global:{plugins:[createPinia()],stubs:{ClientChartShell:false,ClinicalWorkspaceFrame:false,ClientQuickActions:false}}
  });
  await flushPromises();
}
function secureButton() {
  return w.findAll('[aria-label="Quick actions"] button').find(button => button.text()==='Secure message');
}
it('opens the scoped secure composer from the visible Overview quick action', async () => {
  await open();
  expect(w.get('[data-chart-hub]').attributes('data-chart-hub')).toBe('overview');
  expect(secureButton()?.isVisible()).toBe(true);
  await secureButton().trigger('click');
  expect(m.push).toHaveBeenCalledWith({path:'/auricwell-qa-demo/messages',query:{
    view:'hub',channel:'secure',secureRecipient:'client',secureClientId:'2542',agencyId:'450'}});
});
it('opens the current child after switching charts', async () => {
  await open();
  await w.setProps({client:{...receivedChart,id:2543}});
  await flushPromises();
  await secureButton().trigger('click');
  expect(m.push.mock.calls.at(-1)[0].query).toMatchObject({secureClientId:'2543',agencyId:'450'});
});
it.each([
  {role:'school_staff',membership:450},
  {role:'support',membership:999}
])('keeps secure compose closed for $role with membership in $membership', async ({role,membership}) => {
  localStorage.setItem('user',JSON.stringify({id:1465,role}));
  await open(receivedChart,{membership});
  expect(secureButton()).toBeUndefined();
  await w.vm.openClientSecureMessage();
  expect(m.push).not.toHaveBeenCalled();
});
it('keeps the quick action behind the paper gate until processing completes', async () => {
  const packet = {...receivedChart,source:'SCHOOL_UPLOAD'};
  await open(packet);
  expect(w.get('[aria-label="Packet processing required"]').isVisible()).toBe(true);
  expect(secureButton()).toBeUndefined();
  await w.setProps({client:{...packet,paper_packet_processed_at:'2026-12-01 10:00:00'}});
  await flushPromises();
  expect(secureButton()?.isVisible()).toBe(true);
});

it('opens Email client with the verified client contact and chart filing selected', async () => {
  await open({id:2542,agency_id:450,client_type:'clinical',status:'ACTIVE',email:'client@example.test'});
  m.get.mockResolvedValueOnce({data:{person:{personKey:'client:2542@450',clientId:2542,agencyId:450,email:'client@example.test'}}});
  const compose = vi.fn(event => event.preventDefault());
  window.addEventListener('open-email-composer', compose, {once:true});
  try {
    await w.vm.onProfileQuickAction({id:'email-client'});
    expect(m.get).toHaveBeenCalledWith('/messages/hub/people/client%3A2542%40450',expect.objectContaining({params:{agencyId:450}}));
    expect(compose.mock.calls[0][0].detail).toMatchObject({mode:'new',clientId:2542,agencyId:450,to:'client@example.test'});
  } finally {
    window.removeEventListener('open-email-composer',compose);
  }
});

it('composes email to a linked guardian without portal care access and files it to the chart', async () => {
  const guardians = [{
    guardian_user_id: 44, first_name: 'Sample', last_name: 'Guardian', relationship_type: 'guardian',
    email: 'guardian@example.test', access_enabled: false, permissions_json: { canMessage: false }
  }];
  await open({id:2542,agency_id:450,client_type:'school',status:'ACTIVE'}, {guardians});
  const compose = vi.fn(event => event.preventDefault());
  window.addEventListener('open-email-composer', compose, {once:true});
  try {
    await w.vm.onProfileQuickAction({id:'email-guardian'});
    w.vm.composeGuardianEmail();
    expect(compose.mock.calls[0][0].detail).toMatchObject({mode:'new',clientId:2542,agencyId:450,to:'guardian@example.test'});
  } finally {
    window.removeEventListener('open-email-composer',compose);
  }
});
