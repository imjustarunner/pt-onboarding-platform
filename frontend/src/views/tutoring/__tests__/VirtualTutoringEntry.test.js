import {mount,flushPromises} from '@vue/test-utils';
import {it,expect,vi,beforeEach,afterEach} from 'vitest';
const m=vi.hoisted(()=>({request:vi.fn(),get:vi.fn(),state:null,failNote:false,route:{params:{appointmentId:'359',organizationSlug:'nlu-qa-demo'},query:{agencyId:'453'}}}));
vi.mock('../../../services/api',()=>({default:Object.assign(m.request,{get:m.get})}));
vi.mock('axios',()=>({default:{create:()=>m.request}}));
vi.mock('vue-router',()=>({useRoute:()=>m.route}));
vi.mock('../../../store/agency',()=>({useAgencyStore:()=>({currentAgency:{name:'Next Level Up'}})}));
vi.mock('../InPersonTutoringSessionView.vue',()=>({default:{props:['sessionIdOverride','embedded'],template:'<div>In-person tools</div>'}}));
import Entry from '../VirtualTutoringSessionView.vue';
const Workspace={props:['video','isHost','learning'],emits:['connected'],template:'<button @click="$emit(\'connected\')">Connect test transport</button>'};
let wrapper;
beforeEach(()=>{vi.clearAllMocks();m.failNote=false;m.route.params={appointmentId:'359',organizationSlug:'nlu-qa-demo'};m.state={appointmentId:359,sessionId:600,agencyId:453,clientId:2547,host:true,status:'scheduled',roomState:'idle',available:true,opensAt:'2026-11-17T17:30:00Z',startAt:'2026-11-17T18:00:00Z',timeZone:'America/Denver',title:'Reading tutoring',visits:[]};
 m.request.mockImplementation(async config=>{if(config.url.endsWith('/learning-note-context'))return {data:{tracks:[],note:{summary:'Retained note'}}};if(config.url.endsWith('/note')){if(config.method==='put'&&m.failNote)throw Error('Save unavailable');return {data:{note:{summary:config.data?.summary||'Retained note'}}};}if(config.url.endsWith('/join') && !m.state.host && m.state.visit?.status==='ended')m.state={...m.state,visit:{id:9,status:'waiting'}};if(config.url.endsWith('/join')||config.url.endsWith('/token'))return {data:m.state.host||m.state.visit?.status==='admitted'?{sessionId:'appointment-specific-media',token:'test-only',participantRole:m.state.host?'provider':'client'}:{visit:{id:9,status:'waiting'}}};if(config.url.endsWith('/end')){m.state={...m.state,status:'ended',endedAt:'2026-11-17T19:00:00Z',roomState:'ended'};return {data:{state:'ended'}};}return {data:m.state};});
});
afterEach(()=>{wrapper?.unmount();});
async function render(){wrapper=mount(Entry,{global:{stubs:{RouterLink:{template:'<a><slot/></a>'},TherapySessionWorkspace:Workspace}}});await flushPromises();return wrapper;}
it.each([
  [true, 'VIRTUAL', 'Virtual'],
  [false, 'VIRTUAL', 'Virtual'],
  [true, 'IN_PERSON', 'In person'],
  [false, 'IN_PERSON', 'In person']
])('keeps the Learning Hub title for host=%s in %s', async (host, modality, label) => {
  Object.assign(m.state, { host, modality });
  const hub = await render();
  expect(hub.get('header h1').text()).toBe('Learning Hub');
  expect(hub.get('header').text()).toContain(`Reading tutoring · ${label}`);
  expect(hub.find('button.primary').exists()).toBe(modality === 'VIRTUAL');
  expect(hub.text().includes('Start in-person session')).toBe(host && modality === 'IN_PERSON');
});
it('opens the exact appointment as host and never navigates to a permanent office',async()=>{const w=await render();expect(w.text()).toContain('Appointment #359');await w.findAll('button').find(b=>b.text()==='Open this tutoring room').trigger('click');await flushPromises();expect(w.findComponent(Workspace).props('isHost')).toBe(true);expect(m.request.mock.calls.find(([c])=>c.url.endsWith('/join'))[0].url).toBe('/tutoring-sessions/359/join');expect(w.text()).not.toMatch(/Unscheduled|HIPAA|beta|Clinical session/);});
it('keeps family entry in this appointment and hides host notes and admission controls',async()=>{m.state={...m.state,host:false,visit:{id:9,status:'waiting'}};const w=await render();await w.findAll('button').find(b=>b.text()==='Join this tutoring session').trigger('click');await flushPromises();expect(w.text()).toContain('appointment’s waiting room');expect(w.find('textarea').exists()).toBe(false);expect(w.text()).not.toContain('Open this tutoring room');expect(w.findComponent(Workspace).exists()).toBe(false);});
it('issues no join action while early and displays Denver time',async()=>{m.state={...m.state,available:false};const w=await render();expect(w.text()).toContain('10:30 AM MST');const button=w.findAll('button').find(b=>b.text()==='Open this tutoring room');expect(button.attributes('disabled')).toBeDefined();expect(m.request.mock.calls.some(([c])=>c.method==='post')).toBe(false);});
it('does not offer Admit until the host transport connects',async()=>{m.state={...m.state,visits:[{id:9,status:'waiting',displayName:'Morgan QA'}]};const w=await render();let admit=w.findAll('button').find(b=>b.text()==='Admit to this session');expect(admit.attributes('disabled')).toBeDefined();await w.findAll('button').find(b=>b.text()==='Open this tutoring room').trigger('click');await flushPromises();await w.findComponent(Workspace).trigger('click');await flushPromises();admit=w.findAll('button').find(b=>b.text()==='Admit to this session');expect(admit.attributes('disabled')).toBeUndefined();});
it('saves notes without a plan or subject and preserves text after a failed save',async()=>{m.state={...m.state,status:'ended',endedAt:'2026-11-17T19:00:00Z'};const w=await render();await w.get('textarea').setValue('Synthetic notes retained');m.failNote=true;await w.findAll('button').find(b=>b.text()==='Save session notes').trigger('click');await flushPromises();expect(w.get('textarea').element.value).toBe('Synthetic notes retained');m.failNote=false;await w.findAll('button').find(b=>b.text()==='Save session notes').trigger('click');await flushPromises();expect(w.text()).toContain('Session notes saved.');});
it('requires an explicit end confirmation with the appointment number',async()=>{const w=await render();await w.findAll('button').find(b=>b.text()==='End this tutoring session').trigger('click');expect(w.get('[role=dialog]').text()).toContain('End appointment #359');expect(m.request.mock.calls.some(([c])=>c.url.endsWith('/end'))).toBe(false);await w.get('[role=dialog]').findAll('button')[0].trigger('click');await flushPromises();expect(w.text()).toContain('Session ended');expect(w.text()).toContain('12:00 PM MST');});
it('resolves legacy learning links only through their explicit appointment bridge',async()=>{m.route.params={sessionId:'600'};m.get.mockResolvedValue({data:{appointmentId:359}});await render();expect(m.get).toHaveBeenCalledWith('/learning-class-sessions/sessions/600');expect(m.request.mock.calls[0][0].url).toBe('/tutoring-sessions/359');});

it('rejoins a departed family participant through a fresh appointment waiting request',async()=>{m.state={...m.state,host:false,visit:{id:8,status:'ended'}};const w=await render();await w.findAll('button').find(b=>b.text()==='Join this tutoring session').trigger('click');await flushPromises();expect(m.request.mock.calls.filter(([c])=>c.url.endsWith('/join')).length).toBe(1);expect(w.findComponent(Workspace).exists()).toBe(false);});

it('takes tenant branding from the booked appointment rather than a previous organization selection',async()=>{m.state={...m.state,agencyId:453,branding:{agencyName:'Next Level Up — SYNTHETIC QA',agencyLogoUrl:'https://example.com/nlu-logo.png'}};const w=await render();expect(w.text()).toContain('Next Level Up — SYNTHETIC QA');expect(w.find('header img').attributes('src')).toBe('https://example.com/nlu-logo.png');});

it('clears the prior appointment and private note when renewed authorization is denied',async()=>{const w=await render();expect(w.text()).toContain('Appointment #359');m.request.mockRejectedValue({response:{status:403,data:{error:{message:'This appointment belongs to a different tutoring team.'}}}});await w.vm.refresh();await flushPromises();expect(w.text()).not.toContain('Appointment #359');expect(w.find('textarea').exists()).toBe(false);expect(w.text()).toContain('different tutoring team');});

it('opens a guest room without requesting staff cancellation recovery or a normal login',async()=>{m.route.params={organizationSlug:'nlu-qa-demo'};m.state={...m.state,host:false,visit:{id:9,status:'waiting'},sessionHubV2:true};wrapper=mount(Entry,{props:{guestSessionId:'11111111-2222-4333-8444-555555555555'},global:{stubs:{TutoringSessionHub:{template:'<div>Family waiting room</div>'},RouterLink:{template:'<a><slot/></a>'},TherapySessionWorkspace:Workspace}}});await flushPromises();expect(m.get).not.toHaveBeenCalled();expect(m.request.mock.calls.some(([c])=>c.url.includes('/tutoring-guest/')&&c.url.endsWith('/join'))).toBe(true);expect(wrapper.text()).toContain('waiting room');});

it('opens Meet alongside the exact Learning Hub record and records no native attendance merely from its link',async()=>{
 m.state={...m.state,videoRoomMode:'google_meet',meetingUrl:'https://meet.google.com/abc-defg-hij'};
 const w=await render();
 expect(w.get('header h1').text()).toBe('Learning Hub');expect(w.get('a.external-join').attributes('href')).toBe(m.state.meetingUrl);
 expect(w.findComponent(Workspace).exists()).toBe(false);expect(w.text()).not.toContain('Waiting room');
 expect(m.request.mock.calls.some(([c])=>c.url.endsWith('/join')||c.url.endsWith('/token')||c.url.endsWith('/start-external'))).toBe(false);
 const start=w.findAll('button').find(b=>b.text()==='Record session start');expect(start.attributes('disabled')).toBeDefined();
 await w.get('input[type=checkbox]').setValue(true);await start.trigger('click');await flushPromises();
 expect(m.request).toHaveBeenCalledWith(expect.objectContaining({url:'/tutoring-sessions/359/start-external',method:'post',data:{attended:true}}));
});
it('keeps family Meet entry free of tutor attendance and private-note controls',async()=>{
 m.state={...m.state,host:false,videoRoomMode:'google_meet',meetingUrl:'https://meet.google.com/abc-defg-hij'};
 const w=await render();expect(w.find('a.external-join').exists()).toBe(true);expect(w.find('textarea').exists()).toBe(false);expect(w.text()).not.toContain('Record session start');
 expect(m.request.mock.calls.some(([c])=>c.method==='post')).toBe(false);
});
it.each([{available:false},{status:'completed',endedAt:'2026-11-17T19:00:00Z'},{meetingUrl:'https://unsafe.example.test/meet'}])('does not open an unavailable or invalid Meet destination',async changed=>{
 m.state={...m.state,videoRoomMode:'google_meet',meetingUrl:'https://meet.google.com/abc-defg-hij',...changed};
 const w=await render();expect(w.find('a.external-join').exists()).toBe(false);expect(w.findComponent(Workspace).exists()).toBe(false);
});
it('finishes the external session record with explicit confirmation rather than claiming to end the Meet call',async()=>{
 m.state={...m.state,videoRoomMode:'google_meet',meetingUrl:'https://meet.google.com/abc-defg-hij',startedAt:'2026-11-17T18:05:00Z'};
 const w=await render();await w.findAll('button').find(b=>b.text()==='Finish session record').trigger('click');
 expect(w.get('[role=dialog]').text()).toContain('Close the Google Meet or external call separately');
 expect(m.request.mock.calls.some(([c])=>c.url.endsWith('/end'))).toBe(false);
});
it('keeps attendance disabled when the chosen Meet room is not ready, even after the attendance checkbox is selected',async()=>{
 m.state={...m.state,videoRoomMode:'google_meet',meetingUrl:null};const w=await render();await w.get('input[type=checkbox]').setValue(true);
 expect(w.findAll('button').find(b=>b.text()==='Record session start').attributes('disabled')).toBeDefined();
 expect(w.text()).toContain('The meeting link is not ready');
});
