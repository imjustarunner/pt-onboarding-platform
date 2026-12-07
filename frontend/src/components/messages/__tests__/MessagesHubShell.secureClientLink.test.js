import{shallowMount,flushPromises}from'@vue/test-utils';import{reactive}from'vue';import{beforeEach,afterEach,it,expect,vi}from'vitest';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),route:{},auth:{},lock:{},agency:{},push:vi.fn(),replace:vi.fn()}));
vi.mock('../../../services/api',()=>({default:{get:m.get,post:m.post,patch:vi.fn()}}));vi.mock('../../../store/auth',()=>({useAuthStore:()=>m.auth}));vi.mock('../../../store/sessionLock',()=>({useSessionLockStore:()=>m.lock}));vi.mock('../../../store/agency',()=>({useAgencyStore:()=>m.agency}));vi.mock('../../../store/communicationsCounts',()=>({useCommunicationsCountsStore:()=>({unreadMessagesCount:0})}));vi.mock('vue-router',()=>({useRoute:()=>m.route,useRouter:()=>({push:m.push,replace:m.replace})}));import Hub from'../MessagesHubShell.vue';let w;
const person=id=>({personKey:`client:${id}@450`,userId:id+10000,clientId:id,agencyId:450,displayName:`QA child ${id}`,kinds:['client'],methods:[{id:'secure',available:true}],preferredMethod:'secure',clientMessaging:{clientId:id,clientName:`QA child ${id}`,guardians:[]}});
beforeEach(()=>{vi.clearAllMocks();m.route=reactive({path:'/auricwell-qa-demo/messages',params:{organizationSlug:'auricwell-qa-demo'},query:{secureClientId:'2542',agencyId:'450',channel:'secure'}});m.agency=reactive({currentAgency:{id:450},userAgencies:[{id:450}]});m.auth=reactive({user:{id:1434,role:'support'}});m.lock=reactive({isLocked:false,warningActive:false});m.get.mockImplementation(async path=>({data:path==='/messages/hub/send-agencies'?{agencies:[{id:450}]}:path.startsWith('/messages/hub/people/client%3A')&&!path.includes('/timeline')&&!path.includes('/files')&&!path.includes('/activity')?{person:person(Number(decodeURIComponent(path.split('/').at(-1)).match(/client:(\d+)/)?.[1]))}:{}}));m.post.mockResolvedValue({data:{}});m.push.mockResolvedValue();m.replace.mockResolvedValue();});afterEach(()=>w?.unmount());
async function open(){w=shallowMount(Hub,{global:{stubs:{RouterLink:true,Teleport:false}}});await flushPromises();return w.vm.$.setupState;}
it('opens the exact server-authorized client in the existing secure composer without sending',async()=>{const state=await open();expect(m.get).toHaveBeenCalledWith('/messages/hub/people/client%3A2542%40450',expect.objectContaining({params:{agencyId:450},skipGlobalLoading:true}));expect(state.selected.clientId).toBe(2542);expect(state.sendMethod).toBe('secure');expect(state.emailComposeMode).toBe('new');expect(state.mobileShowThread).toBe(true);expect(m.post.mock.calls.some(([path])=>/\/send|\/messages$/.test(path))).toBe(false);});
it('does not resolve or open family secure messaging for a school staff role',async()=>{m.auth.user.role='school_staff';const state=await open();expect(state.selected).toBeNull();expect(state.error).toContain('not available from this account');expect(m.get.mock.calls.some(([path])=>path.startsWith('/messages/hub/people/client%3A'))).toBe(false);});
it('keeps an unavailable server recipient closed without creating a substitute permission',async()=>{const previous=m.get.getMockImplementation();m.get.mockImplementation(async(path,...rest)=>path==='/messages/hub/people/client%3A2542%40450'?{data:{person:{...person(2542),methods:[{id:'secure',available:false,reason:'No linked portal contact.'}]}}}:previous(path,...rest));const state=await open();expect(state.selected).toBeNull();expect(state.error).toContain('No linked portal contact');});
it('binds the default server-linked guardian to the selected child rather than a sibling from the guardian lookup',async()=>{const previous=m.get.getMockImplementation(),context={clientId:2542,clientName:'QA child 2542',talkingToUserId:20,guardians:[{userId:20,personKey:'user:20@450',methods:[{id:'secure',available:true}]}]};m.get.mockImplementation(async(path,...rest)=>path==='/messages/hub/people/client%3A2542%40450'?{data:{person:{...person(2542),methods:[{id:'secure',available:false}],clientMessaging:context}}}:path==='/messages/hub/people/user%3A20%40450/timeline'?{data:{person:{personKey:'user:20@450',agencyId:450,userId:20,clientId:999,kinds:['guardian'],methods:[{id:'secure',available:true}],clientMessaging:{clientId:999}},items:[]}}:path==='/messages/hub/people/user%3A20%40450'?{data:{person:{personKey:'user:20@450',agencyId:450,userId:20,clientId:999,kinds:['guardian'],methods:[{id:'secure',available:true}],clientMessaging:{clientId:999}}}}:previous(path,...rest));const state=await open();expect(state.selected.personKey).toBe('user:20@450');expect(state.selected.clientId).toBe(2542);expect(state.selected.clientMessaging.clientId).toBe(2542);expect(state.sendMethod).toBe('secure');expect(m.get.mock.calls.some(([path])=>path==='/messages/hub/people/user%3A20%40450/files')).toBe(false);});
it('resolves an existing guardian for an accountless child even when shared Secure is available, retaining the original child for history',async()=>{
 const previous=m.get.getMockImplementation(),context={clientId:2560,clientName:'Pip QA',sharedSecureAvailable:true,talkingToUserId:1790,guardians:[{userId:1790,personKey:'user:1790@450',sharedSecureEligible:true,methods:[{id:'secure',available:true}]}]};m.route.query.secureClientId='2560';
 const guardian={personKey:'user:1790@450',userId:1790,agencyId:450,clientId:999,kinds:['guardian'],methods:[{id:'secure',available:true}],clientMessaging:{clientId:999}};
 m.get.mockImplementation(async(path,...rest)=>path==='/messages/hub/people/client%3A2560%40450'?{data:{person:{...person(2560),userId:null,email:null,clientMessaging:context}}}:path==='/messages/hub/people/user%3A1790%40450'?{data:{person:guardian}}:path==='/messages/hub/people/user%3A1790%40450/timeline'?{data:{person:guardian,items:[{id:'chat:501',channel:'secure',body:'Existing Pip message',createdAt:'2026-11-14T15:00:00Z'}]}}:previous(path,...rest));
 const state=await open();expect(state.selected.personKey).toBe('user:1790@450');expect(state.selected.userId).toBe(1790);expect(state.selected.clientId).toBe(2560);expect(state.selected.clientMessaging).toEqual(context);expect(state.sendMethod).toBe('secure');expect(state.timeline).toEqual(expect.arrayContaining([expect.objectContaining({body:'Existing Pip message'})]));expect(m.get).toHaveBeenCalledWith('/messages/hub/people/user%3A1790%40450/timeline',expect.objectContaining({params:expect.objectContaining({clientId:2560,agencyId:450,channel:'secure'})}));expect(m.get.mock.calls.some(([path])=>path==='/messages/hub/people/client%3A2560%40450/timeline')).toBe(false);expect(m.post.mock.calls.some(([path])=>/invite|invitation|contacts|\/messages\/open|\/people\/?$/.test(path))).toBe(false);
});
it('ignores a delayed old-client resolution after the requested chart changes',async()=>{let old;const previous=m.get.getMockImplementation();m.get.mockImplementation((path,...rest)=>path==='/messages/hub/people/client%3A2542%40450'?new Promise(r=>old=r):previous(path,...rest));w=shallowMount(Hub,{global:{stubs:{RouterLink:true,Teleport:false}}});await flushPromises();m.route.query.secureClientId='2543';await flushPromises();old({data:{person:person(2542)}});await flushPromises();const state=w.vm.$.setupState;expect(state.selected.clientId).toBe(2543);expect(state.selected.clientMessaging.clientId).toBe(2543);});
it('clears a linked secure composer on session lock and re-resolves the intended child after unlock',async()=>{const state=await open();m.lock.isLocked=true;await flushPromises();expect(state.selected).toBeNull();m.lock.isLocked=false;await flushPromises();expect(state.selected.clientId).toBe(2542);});

it('keeps the chart-linked agency explicit when the ambient agency differs',async()=>{m.agency.currentAgency={id:999};const state=await open();expect(state.agencyId).toBe(450);expect(state.selected.agencyId).toBe(450);expect(state.composeAgencyId).toBe(450);expect(m.get).toHaveBeenCalledWith('/messages/hub/people/client%3A2542%40450',expect.objectContaining({params:{agencyId:450}}));});

it('opens a thread-only email destination as the existing child conversation rather than a new draft',async()=>{
 m.route.query={threadId:'379',secure:'1'};
 const previous=m.get.getMockImplementation();
 const context={clientId:2560,clientName:'Pip',talkingToUserId:1790,guardians:[{userId:1790,personKey:'user:1790@450',methods:[{id:'secure',available:true}]}]};
 const guardian={personKey:'user:1790@450',userId:1790,agencyId:450,clientId:999,displayName:'Rowan',kinds:['guardian'],methods:[{id:'secure',available:true}]};
 const items=[236,237].map((id,i)=>({id:`chat-${id}`,channel:'secure',bodyPreview:i?'Existing reply':'Existing root',createdAt:`2026-11-14T18:0${i}:00Z`,meta:{threadId:379,messageId:id,legacyRootMessageId:236,subject:'Office subject'}}));
 m.get.mockImplementation(async(path,...rest)=>path==='/chat/threads/379/meta'?{data:{thread_id:379,message_channel:'secure',client_id:2560,agency_id:450}}:path==='/messages/hub/people/client%3A2560%40450'?{data:{person:{...person(2560),userId:null,clientMessaging:context}}}:path==='/messages/hub/people/user%3A1790%40450'?{data:{person:guardian}}:path==='/messages/hub/people/user%3A1790%40450/timeline'?{data:{person:guardian,items}}:previous(path,...rest));
 const state=await open();expect(m.replace).toHaveBeenCalledWith({path:m.route.path,query:{threadId:'379',secure:'1',secureClientId:'2560',agencyId:'450',channel:'secure'}});
 m.route.query=m.replace.mock.calls.at(-1)[0].query;await flushPromises();
 expect(state.selectedClientId).toBe(2560);expect(state.activeEmailThreadKey).toBe('legacy:379:236');expect(state.emailComposeMode).toBe('reply');expect(state.visibleTimeline).toHaveLength(2);expect(m.post.mock.calls.some(([path])=>path.endsWith('/send'))).toBe(false);
});
it('keeps an unauthorized email-thread link closed without trying a different client',async()=>{
 m.route.query={threadId:'375',secure:'1'};const previous=m.get.getMockImplementation();m.get.mockImplementation(async(path,...rest)=>{if(path==='/chat/threads/375/meta')throw {response:{data:{error:{message:'Access denied'}}}};return previous(path,...rest);});
 const state=await open();expect(state.selected).toBeNull();expect(state.error).toContain('Access denied');expect(m.replace).not.toHaveBeenCalled();expect(m.post.mock.calls.some(([path])=>/send|invite/.test(path))).toBe(false);
});

it('keeps a personal chart action closed when only a guardian can receive secure messages',async()=>{
  m.route.query.secureRecipient='client';
  const original=m.get.getMockImplementation();
  m.get.mockImplementation((url,...args)=>url==='/messages/hub/people/client%3A2542%40450'
    ? Promise.resolve({data:{person:{...person(2542),userId:null,clientMessaging:{clientId:2542,guardians:[{personKey:'user:20@450',userId:20,methods:[{id:'secure',available:true}]}]}}}})
    : original(url,...args));
  const state=await open();
  expect(state.selected).toBeNull();
  expect(state.error).toContain('no active personal messaging account');
  expect(m.get.mock.calls.some(([url])=>url.includes('user%3A20'))).toBe(false);
});

it('addresses a client picked from the Clients list to their own portal',async()=>{
  const state=await open();
  state.listFilter='clients';
  await state.openPeopleRow({...person(2543),clientMessaging:{talkingToUserId:20}});
  expect(m.push).toHaveBeenCalledWith({path:'/auricwell-qa-demo/messages',query:{view:'hub',channel:'secure',secureRecipient:'client',secureClientId:'2543',agencyId:'450'}});
});

it('keeps an explicitly selected guardian even when the client has their own portal and a different preferred contact',async()=>{
  m.route.query.secureRecipient='guardian';m.route.query.secureGuardianUserId='21';
  const original=m.get.getMockImplementation();
  m.get.mockImplementation((url,...args)=>{
    if(url==='/messages/hub/people/client%3A2542%40450') return Promise.resolve({data:{person:{...person(2542),clientMessaging:{
      clientId:2542,talkingToUserId:20,guardians:[20,21].map(userId=>({personKey:`user:${userId}@450`,userId,methods:[{id:'secure',available:true}]}))}}}});
    if(url==='/messages/hub/people/user%3A21%40450') return Promise.resolve({data:{person:{personKey:'user:21@450',userId:21,agencyId:450,displayName:'Chosen guardian',kinds:['guardian'],methods:[{id:'secure',available:true}]}}});
    return original(url,...args);
  });
  const state=await open();
  expect(state.selected.userId).toBe(21);
  expect(m.get.mock.calls.some(([url])=>url==='/messages/hub/people/user%3A20%40450')).toBe(false);
  m.route.query.secureGuardianUserId='99';await flushPromises();
  expect(state.selected).toBeNull();
  expect(state.error).toContain('No eligible secure recipient');
});

it('opens an internal notification by its exact authorized thread, without choosing a person',async()=>{
 m.route.query={threadId:'73',agencyId:'999'};const previous=m.get.getMockImplementation();
 m.get.mockImplementation(async(path,...rest)=>path==='/chat/threads/73/meta'?{data:{thread_id:73,message_channel:'internal',thread_type:'direct',agency_id:450}}:previous(path,...rest));
 await open();expect(m.replace).toHaveBeenCalledWith({path:m.route.path,query:{threadId:'73',agencyId:'450',view:'workspace',tab:'dms'}});
 expect(m.post.mock.calls.some(([path])=>/threads\/direct|\/read$/.test(path))).toBe(false);
});
it('discards an old notification destination when the requested thread changes',async()=>{
 let old;const previous=m.get.getMockImplementation();m.route.query={threadId:'73'};
 m.get.mockImplementation((path,...rest)=>path==='/chat/threads/73/meta'?new Promise(resolve=>old=resolve):path==='/chat/threads/74/meta'?Promise.resolve({data:{thread_id:74,message_channel:'internal',thread_type:'channel',agency_id:450}}):previous(path,...rest));
 await open();m.route.query={threadId:'74'};await flushPromises();
 old({data:{thread_id:73,message_channel:'internal',thread_type:'direct',agency_id:450}});await flushPromises();
 expect(m.replace).toHaveBeenCalledTimes(1);expect(m.replace.mock.calls[0][0].query).toMatchObject({threadId:'74',tab:'channels'});
});
it('explains a revoked message destination without choosing another conversation',async()=>{
 const previous=m.get.getMockImplementation();m.route.query={threadId:'73'};
 m.get.mockImplementation((path,...rest)=>path==='/chat/threads/73/meta'?Promise.reject({response:{status:403,data:{error:{message:'private detail'}}}}):previous(path,...rest));
 const state=await open();expect(state.error).toBe('This conversation is no longer available to your account.');expect(m.replace).not.toHaveBeenCalled();
});
