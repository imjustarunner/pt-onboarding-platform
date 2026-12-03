import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),finish:vi.fn(),host:true,rateLimited:false,query:{},replace:vi.fn()}));
vi.mock('../../../services/api',()=>({default:{get:m.get,post:m.post},isApiRateLimited:()=>m.rateLimited}));
vi.mock('../../../utils/finishMeetingTranscription',()=>({finishMeetingTranscription:m.finish}));
vi.mock('../../../utils/orgScopedPath',()=>({resolveHostImpliedPortalSlug:()=>''}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({isAuthenticated:true,user:{id:9}})}));
vi.mock('vue-router',()=>({useRoute:()=>({params:{sessionId:'101',organizationSlug:'tenant'},query:m.query,fullPath:'/tenant/join/supervision/101'}),useRouter:()=>({replace:m.replace,push:vi.fn()})}));
import JoinSupervisionView from '../JoinSupervisionView.vue';
let wrapper;
beforeEach(()=>{
  vi.clearAllMocks();vi.useFakeTimers();m.host=true;m.rateLimited=false;m.query={};vi.spyOn(window,'confirm').mockReturnValue(true);
  m.get.mockImplementation(async url=>({data:url.includes('join-info')?{orgSlug:'tenant',sessionId:101}:{token:'video',sessionId:'room',applicationId:'app',supervisionSessionId:101,isSupervisor:m.host,identity:'user-9',sessionType:'group',hostPresent:true}}));
  m.post.mockResolvedValue({data:{ok:true,canEndForEveryone:true}});m.finish.mockResolvedValue(true);
});
afterEach(()=>{wrapper?.unmount();vi.clearAllTimers();vi.useRealTimers();vi.restoreAllMocks();});
async function render(){wrapper=mount(JoinSupervisionView,{global:{stubs:{SupervisionLiveRoom:true,MeetingSessionExitPanel:true,Teleport:true}}});await flushPromises();return wrapper.findComponent({name:'SupervisionLiveRoom'});}
describe('supervision leave versus explicit meeting closure',()=>{
  it('owns one attendance heartbeat every ten seconds after connecting', async () => {
    const room = await render();
    expect(room.props('presenceManagedExternally')).toBe(true);
    room.vm.$emit('connected'); await flushPromises();
    m.post.mockClear();
    await vi.advanceTimersByTimeAsync(60000);
    const heartbeats = m.post.mock.calls.filter(([url, body]) => url.endsWith('/join-presence') && body.action === 'heartbeat');
    expect(heartbeats).toHaveLength(6);
    expect(heartbeats.every(([, body]) => body.inMainRoom === true)).toBe(true);
  });
  it.each(['join-info', 'video-token'])('waits for Retry-After when %s is throttled, then permits a successful retry', async endpoint => {
    const normalGet = m.get.getMockImplementation();
    m.get.mockImplementation(url => url.includes(endpoint)
      ? Promise.reject({ response: { status: 429, headers: { 'retry-after': '30' }, data: 'Rate exceeded.' } })
      : normalGet(url));
    await render();
    expect(wrapper.text()).toContain('The service is temporarily busy');
    const retry = wrapper.get('button.join-login-btn--secondary');
    expect(retry.element.disabled).toBe(true);
    expect(retry.text()).toContain('30s');
    const requests = m.get.mock.calls.length;
    await retry.trigger('click');
    expect(m.get).toHaveBeenCalledTimes(requests);
    await vi.advanceTimersByTimeAsync(29000);
    expect(retry.element.disabled).toBe(true);
    expect(retry.text()).toContain('1s');
    await vi.advanceTimersByTimeAsync(1000);
    expect(retry.element.disabled).toBe(false);
    m.get.mockImplementation(normalGet);
    await retry.trigger('click'); await flushPromises();
    expect(wrapper.findComponent({ name: 'SupervisionLiveRoom' }).exists()).toBe(true);
  });

  it('uses the client deadline for a synthetic cooldown and clears its countdown on unmount', async () => {
    m.get.mockRejectedValueOnce({ retryAt: Date.now() + 75000, response: { status: 429, data: { error: { message: 'Too many requests — cooling down' } } } });
    await render();
    expect(wrapper.get('button.join-login-btn--secondary').text()).toContain('75s');
    wrapper.unmount(); wrapper = null;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start a countdown when a pending join fails after the page closes', async () => {
    let failJoin;
    m.get.mockImplementationOnce(() => new Promise((_resolve, reject) => { failJoin = reject; }));
    await render();
    wrapper.unmount(); wrapper = null;
    failJoin({ response: { status: 429, headers: { 'retry-after': '30' } } });
    await flushPromises();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not overlap slow lobby admission or presence requests', async () => {
    const normalGet = m.get.getMockImplementation();
    let finishAdmission, finishPresence;
    m.get.mockImplementation(async url => {
      if (url.endsWith('/admission-status')) return new Promise(resolve => { finishAdmission = resolve; });
      const result = await normalGet(url);
      return url.endsWith('/video-token') ? { data: { ...result.data, roomMode: 'lobby' } } : result;
    });
    m.post.mockImplementation(url => url.endsWith('/join-presence')
      ? new Promise(resolve => { finishPresence = resolve; }) : Promise.resolve({ data: {} }));
    await render();
    await vi.advanceTimersByTimeAsync(30000);
    expect(m.get.mock.calls.filter(([url]) => url.endsWith('/admission-status'))).toHaveLength(1);
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/join-presence'))).toHaveLength(1);
    finishAdmission({ data: {} }); finishPresence({ data: { canEndForEveryone: true } });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(10000);
    expect(m.get.mock.calls.filter(([url]) => url.endsWith('/admission-status'))).toHaveLength(2);
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/join-presence'))).toHaveLength(2);
  });

  it('pauses lobby polling and presence during an edge cooldown and resumes afterward', async () => {
    const normalGet = m.get.getMockImplementation();
    m.get.mockImplementation(async url => {
      const result = await normalGet(url);
      return url.endsWith('/video-token') ? { data: { ...result.data, roomMode: 'lobby' } } : result;
    });
    await render();
    const reads = m.get.mock.calls.length, writes = m.post.mock.calls.length;
    m.rateLimited = true;
    await vi.advanceTimersByTimeAsync(30000);
    expect(m.get).toHaveBeenCalledTimes(reads);
    expect(m.post).toHaveBeenCalledTimes(writes);
    m.rateLimited = false;
    await vi.advanceTimersByTimeAsync(10000);
    expect(m.get.mock.calls.length).toBeGreaterThan(reads);
    expect(m.post.mock.calls.length).toBeGreaterThan(writes);
  });

  it('lets a declined invitee explicitly update RSVP and join using their account',async()=>{
    const get=m.get.getMockImplementation();let accepted=false;
    m.get.mockImplementation(async(url,...args)=>{
      if(url.endsWith('/video-token')&&!accepted)throw {response:{status:403,data:{error:{message:'Access denied'}}}};
      if(url.endsWith('/rsvp'))return {data:{status:'DECLINED',canAccept:true}};
      return get(url,...args);
    });
    m.post.mockImplementation(async(url,body)=>{if(url.endsWith('/rsvp')){expect(body).toEqual({response:'accepted',reason:''});accepted=true;}return {data:{ok:true}};});
    await render();expect(wrapper.text()).toContain('You previously RSVP’d not attending');
    expect(accepted).toBe(false);
    await wrapper.findAll('button').find(b=>b.text()==='Update RSVP and join').trigger('click');await flushPromises();
    expect(accepted).toBe(true);expect(wrapper.findComponent({name:'SupervisionLiveRoom'}).exists()).toBe(true);
  });
  it.each([false,true])('does not offer RSVP recovery without permission (missing invitation=%s)',async missing=>{
    const get=m.get.getMockImplementation();
    m.get.mockImplementation(async(url,...args)=>{
      if(url.endsWith('/video-token'))throw {response:{status:403,data:{error:{message:'Access denied'}}}};
      if(url.endsWith('/rsvp')){if(missing)throw {response:{status:404}};return {data:{status:'DECLINED',canAccept:false}};}
      return get(url,...args);
    });
    await render();expect(wrapper.text()).not.toContain('Update RSVP and join');
    expect(m.post.mock.calls.some(([url])=>url.endsWith('/rsvp'))).toBe(false);
  });
  it('preserves account-based entry through the organization redirect',async()=>{
    m.query={account:'1'};m.get.mockResolvedValue({data:{orgSlug:'other-tenant',sessionId:101,joinToken:'101'}});
    await render();expect(m.replace).toHaveBeenCalledWith('/other-tenant/join/supervision/101?account=1');
  });
  it('keeps a retry available after a connection interruption and a failed rejoin request',async()=>{
    const room=await render();
    room.vm.$emit('disconnected',{reason:'networkDisconnected'});await flushPromises();
    const exit=wrapper.findComponent({name:'MeetingSessionExitPanel'});
    expect(exit.props()).toMatchObject({variant:'connection-lost',canRejoin:true});
    m.get.mockRejectedValueOnce({response:{status:503,data:{error:{message:'Temporarily unavailable'}}}});
    exit.vm.$emit('rejoin');await flushPromises();
    expect(wrapper.text()).toContain('Temporarily unavailable');
    const retry=wrapper.get('button.join-login-btn--secondary');
    await retry.trigger('click');await flushPromises();
    expect(wrapper.findComponent({name:'SupervisionLiveRoom'}).exists()).toBe(true);
    expect(m.post.mock.calls.some(([url])=>url.endsWith('/end-live'))).toBe(false);
    expect(m.finish).not.toHaveBeenCalled();
    expect(m.post).toHaveBeenCalledWith('/supervision/sessions/101/connection-events',expect.objectContaining({event:'join-request-failed',code:503}),expect.any(Object));
    expect(m.get).toHaveBeenLastCalledWith('/supervision/sessions/101/video-token',expect.objectContaining({skipGlobalLoading:true}));
  });
  it('still respects a server-ended room when retrying after a network interruption',async()=>{
    const room=await render();room.vm.$emit('disconnected',{reason:'networkDisconnected'});await flushPromises();
    m.get.mockRejectedValueOnce({response:{status:410,data:{liveEndedAt:'2026-10-13T20:00:00Z'}}});
    wrapper.findComponent({name:'MeetingSessionExitPanel'}).vm.$emit('rejoin');await flushPromises();
    expect(wrapper.findComponent({name:'MeetingSessionExitPanel'}).props()).toMatchObject({variant:'host-ended',canRejoin:false});
    expect(wrapper.findComponent({name:'SupervisionLiveRoom'}).exists()).toBe(false);
  });
  it.each([false,true])('leave-only never ends the room or transcript (host/cohost=%s)',async host=>{
    m.host=host;const room=await render();room.vm.$emit('leave',{endForAll:false});await flushPromises();
    expect(m.post).toHaveBeenCalledWith('/supervision/sessions/101/join-presence',expect.objectContaining({action:'leave'}),expect.any(Object));
    expect(m.post.mock.calls.some(([url])=>url.endsWith('/end-live'))).toBe(false);expect(m.finish).not.toHaveBeenCalled();
    const exit=wrapper.findComponent({name:'MeetingSessionExitPanel'});expect(exit.props('canRejoin')).toBe(true);
    exit.vm.$emit('rejoin');await flushPromises();expect(wrapper.findComponent({name:'SupervisionLiveRoom'}).exists()).toBe(true);
  });
  it('does not treat a truthy non-boolean leave payload as ending for everyone',async()=>{
    const room=await render();room.vm.$emit('leave',{endForAll:'false'});await flushPromises();
    expect(m.post.mock.calls.some(([url])=>url.endsWith('/end-live'))).toBe(false);
  });
  it('does not end the meeting or transcript when the supervisor cancels confirmation', async () => {
    const room = await render(); window.confirm.mockReturnValue(false);
    room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    expect(window.confirm).toHaveBeenCalledWith('Are you sure you want to end this meeting for everyone?');
    expect(m.finish).not.toHaveBeenCalled();
    expect(m.post.mock.calls.some(([url]) => url.endsWith('/end-live'))).toBe(false);
    expect(wrapper.findComponent({ name: 'SupervisionLiveRoom' }).exists()).toBe(true);
  });
  it('ends for everyone only on the explicit end action',async()=>{
    const room=await render();room.vm.$emit('leave',{endForAll:true});await flushPromises();
    expect(window.confirm).toHaveBeenCalledWith('Are you sure you want to end this meeting for everyone?');
    expect(m.post).toHaveBeenCalledWith('/supervision/sessions/101/end-live',{},expect.any(Object));expect(m.finish).toHaveBeenCalledOnce();
    expect(wrapper.findComponent({name:'MeetingSessionExitPanel'}).props('canRejoin')).toBe(false);
  });
  it('shows the exit screen immediately even while leaving presence is pending', async () => {
    const room = await render();
    let finishPresence;
    m.post.mockImplementation((url, body) => body?.action === 'leave'
      ? new Promise(resolve => { finishPresence = resolve; }) : Promise.resolve({ data: {} }));
    room.vm.$emit('leave', { endForAll: false }); await flushPromises();
    expect(wrapper.findComponent({ name: 'SupervisionLiveRoom' }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'left', canRejoin: true });
    // A late attendance response must not clear credentials from a new join.
    wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).vm.$emit('rejoin'); await flushPromises();
    finishPresence({ data: {} }); await flushPromises();
    expect(wrapper.findComponent({ name: 'SupervisionLiveRoom' }).exists()).toBe(true);
  });
  it('shows transcript saving progress and serializes repeated end and leave clicks', async () => {
    let finishTranscript, finishEnd;
    m.finish.mockImplementation(() => new Promise(resolve => { finishTranscript = resolve; }));
    const room = await render();
    m.post.mockImplementation(url => url.endsWith('/end-live')
      ? new Promise(resolve => { finishEnd = resolve; }) : Promise.resolve({ data: {} }));
    room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toContain('Saving transcript');
    expect(room.props('ending')).toBe(true);
    room.vm.$emit('leave', { endForAll: true });
    room.vm.$emit('leave', { endForAll: false }); await flushPromises();
    expect(m.finish).toHaveBeenCalledOnce();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).exists()).toBe(false);
    finishTranscript(); await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toContain('Ending');
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/end-live'))).toHaveLength(1);
    finishEnd({ data: { liveEndedAt: '2026-12-03T17:26:00Z' } }); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'ended-by-you', canRejoin: false });
  });
  it('keeps a visible error and permits retry when transcript saving fails', async () => {
    m.finish.mockRejectedValueOnce(new Error('Transcript is still saving. Try again.'));
    const room = await render(); room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Transcript is still saving');
    expect(room.props('ending')).toBe(false);
    expect(m.post.mock.calls.some(([url]) => url.endsWith('/end-live'))).toBe(false);
    room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props('canRejoin')).toBe(false);
  });
  it('keeps the room open and permits retry after a failed end request', async () => {
    const room = await render();
    m.post.mockImplementationOnce(async () => { throw new Error('Could not end the session. Try again.'); });
    room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Could not end the session');
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).exists()).toBe(false);
    expect(room.props('ending')).toBe(false);
    room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'ended-by-you', canRejoin: false });
  });
  it('trusts a closure signal while the end response is pending, even if that response later times out', async () => {
    const room = await render(); let failEnd;
    m.post.mockImplementation(url => url.endsWith('/end-live')
      ? new Promise((_resolve, reject) => { failEnd = reject; }) : Promise.resolve({ data: {} }));
    room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    room.vm.$emit('disconnected', { reason: 'networkDisconnected' }); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).exists()).toBe(false);
    room.vm.$emit('meeting-ended', { closedAt: '2026-12-03T17:26:00Z', closedByName: 'Supervisor' }); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'host-ended', canRejoin: false, ending: false, closedAt: '2026-12-03T17:26:00Z' });
    failEnd(new Error('Request timed out')); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props('actionError')).toBe('');
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props('canRejoin')).toBe(false);
  });
  it('can still end from the exit screen after leaving without ending', async () => {
    const room = await render(); room.vm.$emit('leave', { endForAll: false }); await flushPromises();
    const exit = wrapper.findComponent({ name: 'MeetingSessionExitPanel' });
    expect(exit.props('canEndMeeting')).toBe(true);
    exit.vm.$emit('end-meeting'); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'ended-by-you', canRejoin: false });
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/end-live'))).toHaveLength(1);
  });
  it('does not send an end request if the page unmounts while the transcript is finishing', async () => {
    let finishTranscript;
    m.finish.mockImplementation(() => new Promise(resolve => { finishTranscript = resolve; }));
    const room = await render(); room.vm.$emit('leave', { endForAll: true }); await flushPromises();
    wrapper.unmount(); wrapper = null; finishTranscript(); await flushPromises();
    expect(m.post.mock.calls.some(([url]) => url.endsWith('/end-live'))).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('upgrades a leave screen to closed when an end signal arrives afterward', async () => {
    const room = await render(); room.vm.$emit('leave', { endForAll: false }); await flushPromises();
    // A carrier callback already queued before disconnect can arrive after leave.
    wrapper.vm.$.setupState.onMeetingEnded({ closedAt: '2026-12-03T17:26:00Z', closedByName: 'Supervisor' });
    await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'host-ended', canRejoin: false, closedByName: 'Supervisor' });
  });
  it('closes the room when a presence heartbeat reports that it ended, without a carrier signal', async () => {
    const room = await render(); room.vm.$emit('connected'); await flushPromises();
    m.post.mockRejectedValueOnce({ response: { status: 410, data: { error: { message: 'Meeting ended' } } } });
    await vi.advanceTimersByTimeAsync(10000); await flushPromises();
    expect(wrapper.findComponent({ name: 'SupervisionLiveRoom' }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'host-ended', canRejoin: false });
  });
  it('ignores a lobby admission response that arrives after leaving', async () => {
    const normalGet = m.get.getMockImplementation(); let admit;
    m.get.mockImplementation(async url => {
      if (url.endsWith('/admission-status')) return new Promise(resolve => { admit = resolve; });
      const result = await normalGet(url);
      return url.endsWith('/video-token') ? { data: { ...result.data, roomMode: 'lobby' } } : result;
    });
    const room = await render(); await vi.advanceTimersByTimeAsync(2000);
    room.vm.$emit('leave', { endForAll: false }); await flushPromises();
    const writes = m.post.mock.calls.length;
    admit({ data: { admitted: true, token: 'late', sessionId: 'room', applicationId: 'app', identity: 'user-9' } }); await flushPromises();
    await vi.advanceTimersByTimeAsync(20000);
    expect(wrapper.findComponent({ name: 'SupervisionLiveRoom' }).exists()).toBe(false);
    expect(m.post).toHaveBeenCalledTimes(writes);
  });
  it.each(['individual', 'group'])('wires the %s room buttons to the parent pending state and successful closure', async sessionType => {
    const normalGet = m.get.getMockImplementation(); let finishTranscript;
    m.get.mockImplementation(async url => {
      const result = await normalGet(url);
      return url.endsWith('/video-token') ? { data: { ...result.data, sessionType } } : result;
    });
    m.finish.mockImplementation(() => new Promise(resolve => { finishTranscript = resolve; }));
    wrapper = mount(JoinSupervisionView, { global: { stubs: {
      Teleport: true, BrandingLogo: true, MeetingDialInPanel: true, SupervisionShareLink: true,
      SupervisionVideoRoom: true, SupervisionVideoLobbyPanel: true, SupervisionWaitingRoomStage: true,
      SupervisionDiscussionSidebar: true, MeetingAttendancePanel: true, MeetingAgendaPanel: true,
      MeetingGoalsActionsPanel: true, MeetingLiveActivityPanel: true, MeetingSessionExitPanel: true
    } } });
    await flushPromises();
    wrapper.findComponent({ name: 'SupervisionVideoRoom' }).vm.$emit('update:videoFullscreen', false);
    await flushPromises();
    if (sessionType === 'group') {
      await wrapper.findAll('button').find(button => button.text() === 'Leave / End session').trigger('click');
    }
    await wrapper.findAll('button').find(button => button.text() === 'Leave and end meeting for everyone').trigger('click');
    await flushPromises();
    expect(wrapper.get('.join-session-action[role="status"]').text()).toContain('Saving transcript');
    expect(wrapper.findAll('button').find(button => button.text() === 'Ending…').element.disabled).toBe(true);
    finishTranscript(); await flushPromises();
    expect(wrapper.findComponent({ name: 'MeetingSessionExitPanel' }).props()).toMatchObject({ variant: 'ended-by-you', canRejoin: false });
    expect(wrapper.findComponent({ name: 'SupervisionVideoRoom' }).exists()).toBe(false);
  });
  it('does not finish the transcript or end the room when the viewer is not the assigned supervisor',async()=>{
    const alert=vi.spyOn(window,'alert').mockImplementation(()=>{});
    m.post.mockResolvedValue({data:{ok:true,canEndForEveryone:false}});
    const room=await render();expect(room.props('canEndForEveryone')).toBe(false);
    room.vm.$emit('leave',{endForAll:true});await flushPromises();
    expect(m.finish).not.toHaveBeenCalled();expect(m.post.mock.calls.some(([url])=>url.endsWith('/end-live'))).toBe(false);
    expect(room.exists()).toBe(true);alert.mockRestore();
  });
  it('keeps the user connected when the server rejects stale end permission',async()=>{
    const alert=vi.spyOn(window,'alert').mockImplementation(()=>{});
    m.finish.mockRejectedValue({response:{status:403,data:{error:{message:'Only the assigned supervisor may end this meeting'}}}});
    const room=await render();room.vm.$emit('leave',{endForAll:true});await flushPromises();
    expect(m.post.mock.calls.some(([url])=>url.endsWith('/end-live'))).toBe(false);
    expect(wrapper.findComponent({name:'SupervisionLiveRoom'}).props('canEndForEveryone')).toBe(false);
    expect(wrapper.findComponent({name:'MeetingSessionExitPanel'}).exists()).toBe(false);alert.mockRestore();
  });
  it.each(['alone-timeout','media-unavailable','networkDisconnected'])('retains explicit host End after %s without pretending a video connection succeeded',async reason=>{
    const room=await render();room.vm.$emit('disconnected',{reason});await flushPromises();
    const exit=wrapper.findComponent({name:'MeetingSessionExitPanel'});expect(exit.props('canEndMeeting')).toBe(true);
    expect(m.post.mock.calls.some(([url])=>url.endsWith('/end-live'))).toBe(false);
    exit.vm.$emit('end-meeting');await flushPromises();
    expect(m.post).toHaveBeenCalledWith('/supervision/sessions/101/end-live',{},expect.any(Object));expect(m.finish).toHaveBeenCalledOnce();
    expect(wrapper.findComponent({name:'MeetingSessionExitPanel'}).props('canRejoin')).toBe(false);
  });
});
