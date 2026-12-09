import { DOMWrapper, flushPromises, mount as mountComponent } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VideoSessionRoom from '../VideoSessionRoom.vue';
import { ref } from 'vue';
import { meetingViewportKey } from '../../../utils/meetingMiniMode';
import { updateRemoteVideoState } from '../remoteVideoState.js';
import { acquireNativeAudioSource } from '../nativeAudioCapture.js';


const mount = (component, options = {}) => {
  const wrapper = mountComponent(component, options);
  const localRoot = wrapper.find('.vsr');
  wrapper.videoDOM = new DOMWrapper(localRoot.exists() ? localRoot.element : document.querySelector('.vsr--fullscreen'));
  return wrapper;
};

const videoSdk = vi.hoisted(() => ({
  session: null,
  connectCallback: null,
  unblockAudio: vi.fn(),
  initPublisher: vi.fn()
}));

vi.mock('@vonage/client-sdk-video', () => ({
  default: {
    initSession: vi.fn(() => {
      const handlers = {};
      videoSdk.session = {
        connection: null,
        streams: {},
        on: vi.fn((event, handler) => { handlers[event] = handler; }),
        connect: vi.fn((_token, callback) => { videoSdk.connectCallback = callback; }),
        disconnect: vi.fn(),
        publish: vi.fn(),
        unpublish: vi.fn(),
        unsubscribe: vi.fn(),
        signal: vi.fn(),
        _handlers: handlers
      };
      return videoSdk.session;
    }),
    initPublisher: videoSdk.initPublisher,
    unblockAudio: videoSdk.unblockAudio,
    hasMediaProcessorSupport: vi.fn(() => false)
  }
}));

describe('VideoSessionRoom connection lifecycle', () => {
  it.each(['networkDisconnected','forceDisconnected','serverRotation'])('preserves the SDK disconnect reason: %s',async reason=>{
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'supervision',token:'eyJ.test.token',playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session._handlers.sessionReconnecting();
    videoSdk.session._handlers.sessionReconnected();
    expect(wrapper.emitted('connection-status')).toEqual([[{event:'reconnecting'}],[{event:'reconnected'}]]);
    videoSdk.session._handlers.sessionDisconnected({reason});
    expect(wrapper.emitted('disconnected')).toEqual([[{reason}]]);
    wrapper.unmount();
  });
  beforeEach(() => {
    videoSdk.session = null;
    videoSdk.connectCallback = null;
    videoSdk.initPublisher.mockReset();
  });

  it('keeps training microphones and cameras locked until the server grants permission, ignoring peer unlock signals', async()=>{
    const policy={userId:4,proctor:false,primaryId:1,proctorIds:[1],approvedIds:[],muteAll:true,videoAllowed:false,canUnmute:false};
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'training',token:'eyJ.test.token',trainingPolicy:policy,startMuted:true,startVideoOff:true,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session._handlers['signal:mic_unlock']({data:'{}'});
    videoSdk.session._handlers['signal:screen_share_grant']({data:JSON.stringify({granted:true})});
    wrapper.vm.toggleCamera();await wrapper.vm.toggleMic();
    expect(wrapper.vm.publishVideo).toBe(false);expect(wrapper.vm.publishAudio).toBe(false);
    expect(wrapper.videoDOM.findAll('button').find(b=>b.text()==='Cam off').attributes('disabled')).toBeDefined();
    await wrapper.setProps({trainingPolicy:{...policy,videoAllowed:true,canUnmute:true,approvedIds:[4]}});
    expect(wrapper.videoDOM.findAll('button').find(b=>b.text()==='Cam off').attributes('disabled')).toBeUndefined();
    expect(wrapper.vm.publishAudio).toBe(false); // Approval permits unmute; it never turns a microphone on automatically.
    wrapper.unmount();
  });

  it('shows only trainers on stage until cameras are allowed, then includes attendees without reconnecting', async()=>{
    const policy={userId:4,proctor:false,primaryId:1,proctorIds:[1,2],approvedIds:[],muteAll:true,videoAllowed:false,canUnmute:false};
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'training-layout',token:'eyJ.test.token',trainingPolicy:policy,tileFocus:'speaker',playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session.subscribe=vi.fn((_stream,target)=>{const element=document.createElement('div');element.appendChild(document.createElement('video'));target.appendChild(element);return {element,on:vi.fn()};});
    for(const [id,userId] of [['Trainer',1],['Cohost',2],['Attendee',3]]){
      videoSdk.session._handlers.streamCreated({stream:{streamId:id,name:id,hasVideo:true,hasAudio:true,connection:{connectionId:id,data:JSON.stringify({identity:`user-${userId}`,displayName:id})}}});await flushPromises();
    }
    expect(wrapper.videoDOM.find('.vsr__tile--featured').text()).toContain('Trainer');
    expect(wrapper.vm.stageRemotes.map(r=>r.streamId)).toEqual(['Trainer','Cohost']);
    wrapper.vm.lastSpeakerStreamId='Cohost';await flushPromises();expect(wrapper.videoDOM.find('.vsr__tile--featured').text()).toContain('Cohost');
    await wrapper.setProps({trainingPolicy:{...policy,videoAllowed:true},tileFocus:'equal'});
    expect(wrapper.vm.stageRemotes.map(r=>r.streamId)).toEqual(['Trainer','Cohost','Attendee']);expect(wrapper.videoDOM.find('.vsr__stage--grid').exists()).toBe(true);expect(videoSdk.session.disconnect).not.toHaveBeenCalled();wrapper.unmount();
  });

  it('refreshes training permissions without interrupting a speaker or rebroadcasting to the room', async () => {
    const policy = {userId:4, proctor:false, primaryId:1, proctorIds:[1], approvedIds:[3], muteAll:true, videoAllowed:false, canUnmute:false};
    const wrapper = mount(VideoSessionRoom, {props:{applicationId:'11111111-1111-4111-8111-111111111111', sessionId:'training-audio', token:'video', trainingPolicy:policy, startMuted:true, startVideoOff:true}});
    await flushPromises(); await vi.dynamicImportSettled();
    const session = videoSdk.session;
    session.connection = {connectionId:'local'};
    const sub = {on:vi.fn(), subscribeToAudio:vi.fn(), subscribeToVideo:vi.fn()};
    session.subscribe = vi.fn(() => sub);
    const connection = {connectionId:'speaker', data:JSON.stringify({identity:'user-3'})};
    session._handlers.streamCreated({stream:{streamId:'speaker', connection, hasVideo:false, hasAudio:true}});
    await flushPromises();
    expect(session.subscribe.mock.calls[0][2]).toMatchObject({subscribeToAudio:true, subscribeToVideo:false});
    expect(session.signal.mock.calls.filter(([msg]) => ['mic_state','camera_state'].includes(msg.type)).map(([msg]) => msg.to)).toEqual([connection, connection]);
    session.signal.mockClear();
    await wrapper.setProps({trainingPolicy:{...policy, approvedIds:[3]}});
    expect(sub.subscribeToAudio).not.toHaveBeenCalled();
    expect(sub.subscribeToVideo).not.toHaveBeenCalled();
    expect(session.signal).not.toHaveBeenCalled();
    await wrapper.setProps({trainingPolicy:{...policy, approvedIds:[]}});
    expect(sub.subscribeToAudio.mock.calls).toEqual([[false]]);
    await wrapper.setProps({trainingPolicy:policy});
    expect(sub.subscribeToAudio.mock.calls).toEqual([[false], [true]]);
    expect(session.disconnect).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it.each([true,false])('keeps a connected training publisher and camera choice when video is allowed (trainer=%s)',async proctor=>{
    const publisher={on:vi.fn(),destroy:vi.fn(),publishVideo:vi.fn(),publishAudio:vi.fn()};
    videoSdk.initPublisher.mockImplementation((_el,_opts,callback)=>{queueMicrotask(()=>callback(null));return publisher;});
    const policy={userId:proctor?1:4,proctor,primaryId:1,proctorIds:[1],approvedIds:[],muteAll:true,videoAllowed:false,canUnmute:proctor};
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'camera-permission',token:'eyJ.test.token',trainingPolicy:policy,startMuted:!proctor,startVideoOff:!proctor,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session.publish.mockImplementation((_publisher,callback)=>callback(null));videoSdk.connectCallback(null);await flushPromises();
    const current=videoSdk.session;current.disconnect.mockClear();publisher.publishVideo.mockClear();
    current._handlers['signal:training_state_changed']({data:'{}'});
    expect(wrapper.emitted('training-state-changed')).toHaveLength(1);
    expect(wrapper.props('trainingPolicy').videoAllowed).toBe(false);
    await wrapper.setProps({trainingPolicy:{...policy,videoAllowed:true},tileFocus:'equal'});
    expect(videoSdk.session).toBe(current);expect(current.disconnect).not.toHaveBeenCalled();
    expect(publisher.destroy).not.toHaveBeenCalled();expect(videoSdk.initPublisher).toHaveBeenCalledTimes(1);
    expect(wrapper.vm.publishVideo).toBe(proctor);
    expect(publisher.publishVideo).not.toHaveBeenCalledWith(true);
    if(!proctor){await wrapper.videoDOM.get('button[title="Turn camera on"]').trigger('click');expect(publisher.publishVideo).toHaveBeenCalledWith(true);}
    expect(wrapper.emitted('disconnected')).toBeUndefined();wrapper.unmount();
  });

  it('ignores participant end signals in clinical rooms and waits for an actual server disconnection', async () => {
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'clinical',token:'eyJ.test.token',serverManagedEnd:true,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session._handlers['signal:meeting_ended']({data:'{}',from:{connectionId:'participant'}});
    expect(wrapper.emitted('meeting-ended')).toBeUndefined();
    expect(videoSdk.session.disconnect).not.toHaveBeenCalled();
    videoSdk.session._handlers.sessionDisconnected();
    expect(wrapper.emitted('disconnected')).toHaveLength(1);
    wrapper.unmount();
  });

  it('recovers a stopped input without restarting video, and preserves mute when changing headsets', async () => {
    let audioTrack = Object.assign(new EventTarget(), { readyState: 'live', getSettings: () => ({}) });
    const publisher = {
      on: vi.fn(), destroy: vi.fn(), publishVideo: vi.fn(), publishAudio: vi.fn(),
      getAudioSource: () => audioTrack,
      setAudioSource: vi.fn(async () => { audioTrack = Object.assign(new EventTarget(), { readyState: 'live', getSettings: () => ({}) }); })
    };
    videoSdk.initPublisher.mockImplementation((_el, _opts, callback) => { queueMicrotask(() => callback(null)); return publisher; });
    const wrapper = mount(VideoSessionRoom, { props: {
      applicationId: '11111111-1111-4111-8111-111111111111', sessionId: 'audio-recovery', token: 'eyJ.test.token', playJoinTone: false
    } });
    await flushPromises(); await vi.dynamicImportSettled();
    videoSdk.session.publish.mockImplementation((_publisher, callback) => callback(null));
    videoSdk.connectCallback(null);
    await flushPromises();
    expect(wrapper.vm.publishAudio).toBe(true);
    audioTrack.dispatchEvent(new Event('mute'));
    await flushPromises();
    expect(wrapper.videoDOM.text()).toContain('Microphone input paused');
    audioTrack.dispatchEvent(new Event('unmute'));
    await flushPromises();
    expect(wrapper.videoDOM.text()).not.toContain('Microphone input paused');
    audioTrack.readyState = 'ended';
    audioTrack.dispatchEvent(new Event('ended'));
    await flushPromises();
    expect(wrapper.vm.publishAudio).toBe(false);
    expect(wrapper.videoDOM.text()).toContain('Microphone disconnected');
    await wrapper.videoDOM.get('.vsr__ctrl--mic').trigger('click');
    await flushPromises();
    expect(publisher.setAudioSource).toHaveBeenCalledWith('default');
    expect(publisher.publishAudio).toHaveBeenLastCalledWith(true);
    expect(wrapper.vm.publishAudio).toBe(true);
    await wrapper.videoDOM.get('.vsr__ctrl--mic').trigger('click');
    await wrapper.videoDOM.get('.vsr__audio-settings button').trigger('click');
    await flushPromises();
    expect(publisher.publishAudio).toHaveBeenLastCalledWith(false);
    expect(publisher.destroy).not.toHaveBeenCalled();
    expect(videoSdk.initPublisher).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('features the interview candidate after hosts join first, with every interviewer in a thumbnail', async () => {
    const wrapper = mount(VideoSessionRoom, {
      props: { applicationId: '11111111-1111-4111-8111-111111111111', sessionId: 'interview', token: 'eyJ.test.token',
        tileFocus: 'remote', focusCandidate: true, allowTileFocus: true, preserveVideoAspect: true, playJoinTone: false }
    });
    await flushPromises();
    await vi.dynamicImportSettled();
    videoSdk.session.subscribe = vi.fn((stream, target) => {
      const element = document.createElement('div');
      element.appendChild(document.createElement('video')); target.appendChild(element);
      return { stream, element, on: vi.fn() };
    });
    for (const [id, identity, roleLabel] of [['host', 'user-1', 'Host'], ['candidate', 'guest-iv-opaque', 'Participant'], ['peer', 'user-2', 'Host']]) {
      videoSdk.session._handlers.streamCreated({ stream: {
        streamId: id, name: id, hasVideo: true, hasAudio: true,
        connection: { connectionId: id, data: JSON.stringify({ identity, roleLabel, displayName: id }) }
      } });
      await flushPromises();
    }
    expect(wrapper.videoDOM.findAll('.vsr__tile--featured')).toHaveLength(1);
    expect(videoSdk.session.subscribe.mock.results.every(result => result.type === 'return')).toBe(true);
    expect(wrapper.videoDOM.find('.vsr__tile--featured').text()).toContain('candidate');
    expect(wrapper.videoDOM.findAll('.vsr__tile--remote.vsr__tile--pip')).toHaveLength(2);
    expect(wrapper.videoDOM.find('.vsr__stage--side-left').exists()).toBe(true);
    const thumbnailRows = wrapper.videoDOM.findAll('.vsr__tile--pip').map(tile => Number(tile.element.style.gridRow)).sort();
    expect(thumbnailRows).toEqual([1, 2, 3]);
    expect(videoSdk.session.subscribe.mock.calls.every(call => call[2].fitMode === 'contain')).toBe(true);
    await wrapper.videoDOM.get(`[aria-label="Enlarge host's video"]`).trigger('click');
    expect(wrapper.videoDOM.find('.vsr__tile--featured').text()).toContain('host');
    await wrapper.videoDOM.findAll('button').find(b => b.text() === 'Focus applicant').trigger('click');
    expect(wrapper.videoDOM.find('.vsr__tile--featured').text()).toContain('candidate');
    expect(videoSdk.session.disconnect).not.toHaveBeenCalled();
    // Candidate keeps the same position when the camera is disabled or re-enabled.
    videoSdk.session._handlers.streamPropertyChanged({stream: {streamId:'candidate'}, changedProperty:'hasVideo', newValue:false});
    await flushPromises();
    expect(wrapper.videoDOM.find('.vsr__tile--featured').text()).toContain('candidate');
    await wrapper.setProps({ tileFocus:'equal', focusCandidate:false });
    expect(wrapper.videoDOM.find('.vsr__stage--grid').exists()).toBe(true);
    expect(wrapper.videoDOM.findAll('.vsr__tile--featured')).toHaveLength(0);
    wrapper.unmount();
  });

  it('lets a muted interviewer use the room without dismissing a microphone dialog', async () => {
    const wrapper = mount(VideoSessionRoom, { props: {
      autoConnect: false, interviewRoom: true, focusCandidate: true, startMuted: true, allowTileFocus: true
    } });
    expect(wrapper.videoDOM.find('.vsr__automute-modal').exists()).toBe(false);
    expect(wrapper.videoDOM.find('.vsr__muted-banner').exists()).toBe(true);
    await wrapper.videoDOM.findAll('button').find(b => b.text() === 'Focus applicant').trigger('click');
    expect(wrapper.emitted('update:tileFocus').at(-1)).toEqual(['remote']);
    expect(wrapper.vm.publishAudio).toBe(false);
    wrapper.unmount();
  });

  it('moves interviewer thumbnails to either side without reconnecting the session', async () => {
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'layout',token:'eyJ.test.token',allowTileFocus:true,tileFocus:'remote',focusCandidate:true,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    for(const side of ['left','right']){
      await wrapper.videoDOM.findAll('button').find(b=>b.text()==='Layout').trigger('click');
      await wrapper.videoDOM.findAll('button').find(b=>b.text().includes(`small videos ${side}`)).trigger('click');
      expect(wrapper.videoDOM.find(`.vsr__stage--side-${side}`).exists()).toBe(true);
      expect(wrapper.emitted('update:tileFocus').at(-1)).toEqual(['remote']);
      expect(videoSdk.session.disconnect).not.toHaveBeenCalled();
    }
    wrapper.unmount();
  });

  it('does not change subscriptions when the SDK repeats video state events', async () => {
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'event-loop',token:'eyJ.test.token',focusCandidate:true,tileFocus:'remote',playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    const handlers={};
    const sub={on:vi.fn((type,handler)=>{handlers[type]=handler;}),subscribeToAudio:vi.fn(),subscribeToVideo:vi.fn()};
    videoSdk.session.subscribe=vi.fn((_stream,element)=>({...sub,element}));
    videoSdk.session._handlers.streamCreated({stream:{streamId:'candidate',hasAudio:true,hasVideo:true,connection:{connectionId:'peer'}}});await flushPromises();
    for(let i=0;i<500;i++){
      handlers.videoEnabled({reason:'publishVideo'});
      videoSdk.session._handlers.streamPropertyChanged({stream:{streamId:'candidate'},changedProperty:'hasVideo',newValue:true});
    }
    await flushPromises();
    expect(sub.subscribeToAudio).not.toHaveBeenCalled();expect(sub.subscribeToVideo).not.toHaveBeenCalled();
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(1);expect(videoSdk.session.unsubscribe).not.toHaveBeenCalled();
    expect(videoSdk.session.disconnect).not.toHaveBeenCalled();wrapper.unmount();
  });

  it('keeps publisher and subscriber targets mounted while the SDK is connecting', async () => {
    const wrapper = mount(VideoSessionRoom, {
      props: {
        applicationId: '11111111-1111-4111-8111-111111111111',
        sessionId: 'session-under-test',
        token: 'eyJ.test.token'
      }
    });

    await flushPromises();

    await vi.dynamicImportSettled();
    expect(videoSdk.session).not.toBeNull();
    expect(wrapper.videoDOM.find('.vsr__connecting').exists()).toBe(true);
    expect(wrapper.videoDOM.find('.vsr__viewport').exists()).toBe(true);
    expect(wrapper.videoDOM.find('.vsr__publisher-host').exists()).toBe(true);
    expect(wrapper.videoDOM.find('.vsr__tile--local .vsr__media').exists()).toBe(true);

    wrapper.unmount();
  });

  it('retains every subscriber DOM node across layouts and camera-off/full-screen transitions', async () => {
    const wrapper = mount(VideoSessionRoom, {
      attachTo: document.body,
      props: {
        applicationId: '11111111-1111-4111-8111-111111111111',
        sessionId: 'layout-session', token: 'eyJ.test.token',
        equalTilesWhenRemote: true, playJoinTone: false
      }
    });
    await flushPromises();
    await vi.dynamicImportSettled();
    const elements = [];
    videoSdk.session.subscribe = vi.fn((stream, target) => {
      const element = document.createElement('div');
      element.dataset.stream = stream.streamId;
      element.appendChild(document.createElement('video'));
      target.appendChild(element);
      elements.push(element);
      return { stream, element, on: vi.fn() };
    });
    for (let i = 0; i < 5; i += 1) {
      const event = { stream: {
        streamId: `peer-${i}`, connection: { connectionId: `connection-${i}` },
        name: `Person ${i}`, hasVideo: i !== 2, hasAudio: true
      } };
      videoSdk.session._handlers.streamCreated(event);
      videoSdk.session._handlers.streamCreated(event);
      await flushPromises();
    }
    const targets = elements.map((element) => element.parentElement);
    for (const tileFocus of ['speaker', 'collapsed', 'equal', 'remote', 'local', 'equal']) {
      await wrapper.setProps({ tileFocus, videoFullscreen: tileFocus === 'equal' });
      await flushPromises();
      expect(elements).toHaveLength(5);
      for (let i = 0; i < elements.length; i += 1) {
        expect(elements[i].isConnected).toBe(true);
        expect(elements[i].parentElement).toBe(targets[i]);
      }
    }
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(5);
    wrapper.unmount();
  });

  it('restores the equal layout when expanding collapsed videos to full screen', async () => {
    const wrapper = mount(VideoSessionRoom, { props: {
      autoConnect: false, tileFocus: 'collapsed', allowTileFocus: true
    } });
    await wrapper.videoDOM.get('[title="Video layout"]').trigger('click');
    const fullScreen = wrapper.videoDOM.findAll('.vsr__layout-item').find((item) => item.text().includes('Full screen'));
    await fullScreen.trigger('click');
    expect(wrapper.emitted('update:tileFocus')).toEqual([['equal']]);
    expect(wrapper.emitted('update:videoFullscreen')).toEqual([[true]]);
    wrapper.unmount();
  });

  it('uses the video surface only for focus, and sends mute only from the explicit button', async () => {
    const wrapper = mount(VideoSessionRoom, { props: {
      applicationId: '11111111-1111-4111-8111-111111111111', sessionId: 'focus', token: 'eyJ.test.token',
      allowTileFocus: true, isHostOrCohost: true, tileFocus: 'equal', playJoinTone: false
    } });
    await flushPromises(); await vi.dynamicImportSettled();
    const session = videoSdk.session;
    session.connection = { connectionId: 'local' };
    const setAudioVolume = vi.fn(), subscribeToAudio = vi.fn();
    session.subscribe = vi.fn((_stream, target) => {
      const element = document.createElement('div'); element.appendChild(document.createElement('video')); target.appendChild(element);
      return { element, on: vi.fn(), setAudioVolume, subscribeToAudio };
    });
    session._handlers.streamCreated({ stream: { streamId: 'peer', name: 'Rachel', hasVideo: true, hasAudio: true, connection: { connectionId: 'rachel' } } });
    await flushPromises(); session.signal.mockClear(); setAudioVolume.mockClear(); subscribeToAudio.mockClear();
    const select = wrapper.videoDOM.get('.vsr__tile--remote .vsr__tile-select');
    await select.trigger('pointerdown', { pointerType: 'touch' }); await select.trigger('click');
    expect(wrapper.emitted('update:tileFocus')).toEqual([['remote']]);
    await wrapper.setProps({ tileFocus: 'remote' });
    expect(wrapper.videoDOM.get('.vsr__tile--remote').classes()).toContain('vsr__tile--featured');
    expect(wrapper.videoDOM.get('.vsr__tile--local').classes()).toContain('vsr__tile--pip');
    expect(wrapper.vm.remotes[0].hasAudio).toBe(true);
    expect(session.signal).not.toHaveBeenCalled();
    expect(setAudioVolume).not.toHaveBeenCalled(); expect(subscribeToAudio).not.toHaveBeenCalled();
    await wrapper.videoDOM.get('.vsr__mute-other').trigger('click');
    expect(session.signal.mock.calls.some(([message]) => message.type === 'force_mute')).toBe(true);
    expect(wrapper.emitted('update:tileFocus')).toHaveLength(1);
    expect(session.disconnect).not.toHaveBeenCalled(); wrapper.unmount();
  });

  it('moves the existing camera and shared screen into mini without restarting media, and keeps its controls', async () => {
    const viewport = { mini: ref(false), canMinimize: ref(true), minimize: vi.fn(), restore: vi.fn(), transcriptionStatus: ref('Transcription is on') };
    const audioTrack = Object.assign(new EventTarget(), { readyState: 'live', getSettings: () => ({}) });
    const publisher = { on: vi.fn(), destroy: vi.fn(), publishVideo: vi.fn(), publishAudio: vi.fn(), getAudioSource: () => audioTrack };
    videoSdk.initPublisher.mockImplementation((_el, _opts, callback) => { queueMicrotask(() => callback(null)); return publisher; });
    const wrapper = mount(VideoSessionRoom, { attachTo: document.body, attrs: { class: 'meeting-video', 'aria-label': 'Meeting video' }, global: { provide: { [meetingViewportKey]: viewport } }, props: {
      applicationId: '11111111-1111-4111-8111-111111111111', sessionId: 'mini', token: 'eyJ.test.token',
      allowTileFocus: true, playJoinTone: false
    } });
    await flushPromises(); await vi.dynamicImportSettled();
    const session = videoSdk.session;
    session.publish.mockImplementation((_publisher, callback) => callback(null));
    videoSdk.connectCallback(null); await flushPromises();
    const elements = [];
    session.subscribe = vi.fn((stream, target) => {
      const element = document.createElement('div'); element.dataset.stream = stream.streamId;
      element.appendChild(document.createElement('video')); target.appendChild(element); elements.push(element);
      return { stream, element, on: vi.fn() };
    });
    for (const [streamId, videoType] of [['peer', 'camera'], ['shared', 'screen']]) {
      session._handlers.streamCreated({ stream: { streamId, videoType, name: streamId, hasVideo: true, hasAudio: true, connection: { connectionId: streamId } } });
      await flushPromises();
    }
    const root = wrapper.videoDOM.element;
    expect(root.classList.contains('meeting-video')).toBe(true);
    expect(root.getAttribute('aria-label')).toBe('Meeting video');
    await wrapper.videoDOM.get('.vsr__mini-button').trigger('click'); expect(viewport.minimize).toHaveBeenCalledOnce();
    const originalParent = root.parentElement;
    for (let cycle = 0; cycle < 2; cycle++) {
      viewport.mini.value = true; await flushPromises();
      expect(root.parentElement).toBe(document.body);
      expect(document.querySelector('.vsr--mini-window')).toBe(root);
      expect(root.querySelector('.vsr__tile--screen').style.display).not.toBe('none');
      expect(root.textContent).toContain('Transcription is on');
      expect(elements.every(element => root.contains(element))).toBe(true);
      viewport.mini.value = false; await flushPromises();
      expect(root.parentElement).toBe(originalParent);
    }
    expect(session.subscribe).toHaveBeenCalledTimes(2); expect(videoSdk.initPublisher).toHaveBeenCalledOnce();
    expect(session.disconnect).not.toHaveBeenCalled(); expect(session.unpublish).not.toHaveBeenCalled(); expect(publisher.destroy).not.toHaveBeenCalled();
    viewport.mini.value = true; await flushPromises();
    session._handlers.streamDestroyed({ stream: { streamId: 'shared', videoType: 'screen' } });
    await flushPromises();
    const nextShare = { streamId: 'next-share', videoType: 'screen', name: 'Presenter', hasVideo: true, connection: { connectionId: 'presenter' } };
    session._handlers.streamCreated({ stream: nextShare }); await flushPromises();
    expect(root.classList.contains('vsr--fullscreen')).toBe(true);
    expect(root.classList.contains('vsr--mini-window')).toBe(false);
    expect(viewport.mini.value).toBe(true);
    session._handlers.streamDestroyed({ stream: nextShare }); await flushPromises();
    expect(root.classList.contains('vsr--mini-window')).toBe(true);
    expect(root.classList.contains('vsr--fullscreen')).toBe(false);
    expect(session.disconnect).not.toHaveBeenCalled(); expect(videoSdk.initPublisher).toHaveBeenCalledOnce();
    root.querySelector('.vsr__ctrl--mic').click(); await flushPromises();
    expect(publisher.publishAudio).toHaveBeenLastCalledWith(false);
    session._handlers.sessionDisconnected({ reason: 'networkDisconnected' });
    expect(viewport.restore).toHaveBeenCalledOnce(); wrapper.unmount();
  });

  it('switches focused peers without dropping back to equal tiles', async () => {
    const wrapper = mount(VideoSessionRoom, {props:{autoConnect:false,allowTileFocus:true,tileFocus:'remote'}});
    wrapper.vm.remotes.push({streamId:'alice',name:'Alice',hasVideo:true,hasAudio:true},{streamId:'bob',name:'Bob',hasVideo:true,hasAudio:true});
    await wrapper.vm.$nextTick();
    await wrapper.videoDOM.findAll('.vsr__tile--remote')[1].trigger('click');
    expect(wrapper.emitted('update:tileFocus').at(-1)).toEqual(['remote']);
    expect(wrapper.videoDOM.get('.vsr__tile--remote.vsr__tile--featured').text()).toContain('Bob');
    await wrapper.videoDOM.findAll('.vsr__tile--remote')[0].trigger('click');
    expect(wrapper.videoDOM.get('.vsr__tile--remote.vsr__tile--featured').text()).toContain('Alice');
    wrapper.unmount();
  });

  it('exposes leave in full screen and delegates the host leave/end flow', async () => {
    const wrapper=mount(VideoSessionRoom,{props:{autoConnect:false,videoFullscreen:true}});
    await wrapper.videoDOM.get('.vsr__fs-leave').trigger('click');
    expect(wrapper.emitted('leave-request')).toHaveLength(1);
    expect(wrapper.emitted('update:videoFullscreen').at(-1)).toEqual([false]);
    expect(wrapper.emitted('disconnected')).toBeUndefined();
    wrapper.unmount();
  });

  it('uses the interview shell’s single leave button in fullscreen',async()=>{
    const wrapper=mount(VideoSessionRoom,{props:{autoConnect:false,videoFullscreen:true,hideLeaveControl:true}});
    expect(wrapper.videoDOM.find('.vsr__fs-leave').exists()).toBe(false);
    expect(wrapper.videoDOM.findAll('button').some(button=>button.text()==='Exit full screen')).toBe(true);
    wrapper.unmount();
  });

  it('moves interview controls to the footer and back in fullscreen without reconnecting video',async()=>{
    const footer=document.createElement('footer');footer.id='interview-footer-test';document.body.appendChild(footer);
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'controls-layout',token:'eyJ.test.token',controlsTarget:'#interview-footer-test',hideLeaveControl:true,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    const current=videoSdk.session;
    expect(footer.querySelector('[aria-label="Session media controls"]')).not.toBeNull();
    await wrapper.setProps({videoFullscreen:true});await flushPromises();
    expect(footer.querySelector('[aria-label="Session media controls"]')).toBeNull();
    expect(document.querySelector('.vsr--fullscreen [aria-label="Session media controls"]')).not.toBeNull();
    await wrapper.setProps({videoFullscreen:false});await flushPromises();
    expect(footer.querySelector('[aria-label="Session media controls"]')).not.toBeNull();
    expect(videoSdk.session).toBe(current);expect(current.disconnect).not.toHaveBeenCalled();
    wrapper.unmount();footer.remove();
  });

  it('hides sharing until permission arrives, then reveals it without remounting', async () => {
    const wrapper=mount(VideoSessionRoom,{props:{autoConnect:false,screenShareMode:'restricted',canShareScreen:false}});
    expect(wrapper.videoDOM.find('[title="Share your screen"]').exists()).toBe(false);
    await wrapper.setProps({canShareScreen:true});
    expect(wrapper.videoDOM.find('[title="Share your screen"]').exists()).toBe(true);
    await wrapper.setProps({canShareScreen:false});
    expect(wrapper.videoDOM.find('[title="Share your screen"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('prioritizes a shared screen, permits another layout, and restores priority from Layout', async () => {
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'screen-test',token:'eyJ.test.token',allowTileFocus:true,tileFocus:'collapsed',playJoinTone:false}});
    await flushPromises(); await vi.dynamicImportSettled();
    videoSdk.session.subscribe=vi.fn((stream,target)=>({element:target,stream,on:vi.fn()}));
    videoSdk.session._handlers.streamCreated({stream:{streamId:'screen-1',videoType:'screen',connection:{connectionId:'presenter'},hasVideo:true,hasAudio:false}});
    await flushPromises();
    expect(wrapper.videoDOM.find('.vsr__stage--screen').exists()).toBe(true);
    expect(wrapper.videoDOM.find('.vsr__tile--mini').exists()).toBe(false);
    expect(wrapper.emitted('update:tileFocus').at(-1)).toEqual(['equal']);
    await wrapper.setProps({tileFocus:'equal'});
    await wrapper.videoDOM.get('[title="Video layout"]').trigger('click');
    await wrapper.videoDOM.findAll('.vsr__layout-item').find(b=>b.text().includes('Equal tiles')).trigger('click');
    expect(wrapper.videoDOM.find('.vsr__stage--screen').exists()).toBe(false);
    await wrapper.videoDOM.get('[title="Video layout"]').trigger('click');
    await wrapper.videoDOM.findAll('.vsr__layout-item').find(b=>b.text().includes('Shared screen')).trigger('click');
    expect(wrapper.videoDOM.find('.vsr__stage--screen').exists()).toBe(true);
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('keeps the lead trainer screen ahead of coproctors and ignores the end of another screen', async()=>{
    const policy={userId:4,proctor:false,primaryId:1,proctorIds:[1,2],approvedIds:[],muteAll:true,videoAllowed:false,canUnmute:false};
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'training-screen',token:'eyJ.test.token',trainingPolicy:policy,startMuted:true,startVideoOff:true,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session.subscribe=vi.fn((stream,target)=>({element:target,stream,on:vi.fn()}));
    const screen=(userId,name)=>({streamId:`screen-${userId}`,name,videoType:'screen',connection:{connectionId:`c-${userId}`,data:JSON.stringify({identity:`user-${userId}`})},hasVideo:true,hasAudio:false});
    const lead=screen(1,'Megan'),co=screen(2,'Co-trainer'),attendee=screen(5,'Attendee');
    for(const stream of [lead,co,attendee]){videoSdk.session._handlers.streamCreated({stream});await flushPromises();}
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(1);
    expect(wrapper.videoDOM.find('.vsr__tile--screen').text()).toContain('Megan');
    videoSdk.session._handlers.streamDestroyed({stream:co});await flushPromises();
    videoSdk.session._handlers.streamDestroyed({stream:attendee});await flushPromises();
    expect(videoSdk.session.unsubscribe).not.toHaveBeenCalled();
    expect(wrapper.videoDOM.find('.vsr__tile--screen').text()).toContain('Megan');
    videoSdk.session._handlers.streamDestroyed({stream:lead});await flushPromises();
    expect(videoSdk.session.unsubscribe).toHaveBeenCalledTimes(1);
    expect(wrapper.videoDOM.find('.vsr__stage--screen').exists()).toBe(false);
    wrapper.unmount();
  });

  it('replaces a coproctor screen when the lead trainer begins sharing',async()=>{
    const policy={userId:4,proctor:false,primaryId:1,proctorIds:[1,2],approvedIds:[],muteAll:true,videoAllowed:false,canUnmute:false};
    const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'training-priority',token:'eyJ.test.token',trainingPolicy:policy,startMuted:true,startVideoOff:true,playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session.subscribe=vi.fn((stream,target)=>({element:target,stream,on:vi.fn()}));
    for(const userId of [2,1]){videoSdk.session._handlers.streamCreated({stream:{streamId:`screen-${userId}`,name:`Trainer ${userId}`,videoType:'screen',connection:{connectionId:`c-${userId}`,data:JSON.stringify({identity:`user-${userId}`})},hasVideo:true,hasAudio:false}});await flushPromises();}
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(2);
    expect(videoSdk.session.unsubscribe).toHaveBeenCalledWith(expect.objectContaining({stream:expect.objectContaining({streamId:'screen-2'})}));
    expect(wrapper.videoDOM.find('.vsr__tile--screen').text()).toContain('Trainer 1');
    wrapper.unmount();
  });

  it('tests the lobby microphone only on explicit request and releases it', async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({
      getAudioTracks: () => [{
        stop,
        getSettings: () => ({ noiseSuppression: true })
      }],
      getTracks: () => [{ stop }]
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        getSupportedConstraints: () => ({ voiceIsolation: true })
      }
    });

    const wrapper = mount(VideoSessionRoom, {
      props: {
        applicationId: '11111111-1111-4111-8111-111111111111',
        sessionId: 'lobby-session',
        token: 'eyJ.test.token',
        lobbyMode: true,
        autoConnect: false
      }
    });
    await flushPromises();

    const micButton = wrapper.videoDOM.find('.vsr__ctrl--mic');
    expect(micButton.text()).toContain('Test mic');
    await micButton.trigger('click');
    await flushPromises();

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        voiceIsolation: true
      },
      video: false
    });
    expect(stop).toHaveBeenCalled();
    expect(micButton.text()).toContain('Mic ready');

    wrapper.unmount();
  });

  it('tests an auto-muted participant microphone without changing the join-muted state', async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({
      getAudioTracks: () => [{
        stop,
        getSettings: () => ({ noiseSuppression: true })
      }],
      getTracks: () => [{ stop }]
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        getSupportedConstraints: () => ({ voiceIsolation: true })
      }
    });

    const wrapper = mount(VideoSessionRoom, {
      props: {
        applicationId: '11111111-1111-4111-8111-111111111111',
        sessionId: 'auto-muted-lobby-session',
        token: 'eyJ.test.token',
        lobbyMode: true,
        startMuted: true,
        autoConnect: false
      }
    });
    await flushPromises();

    const micButton = wrapper.videoDOM.get('.vsr__ctrl--mic');
    await micButton.trigger('click');
    await flushPromises();

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalled();
    expect(micButton.text()).toContain('Mic tested');
    expect(micButton.attributes('aria-pressed')).toBe('true');
    expect(wrapper.videoDOM.text()).toContain('you will still join muted');

    wrapper.unmount();
  });

  it('acquires and constrains the exact microphone track supplied to the publisher', async () => {
    const stop = vi.fn();
    const applyConstraints = vi.fn().mockResolvedValue(undefined);
    const audioTrack = {
      kind: 'audio',
      stop,
      applyConstraints,
      getSettings: () => ({ noiseSuppression: true, echoCancellation: true, autoGainControl: true })
    };
    const audioStream = {
      getAudioTracks: () => [audioTrack],
      getTracks: () => [audioTrack]
    };
    const getUserMedia = vi.fn().mockResolvedValue(audioStream);
    const mediaDevices = {
      getUserMedia,
      getSupportedConstraints: () => ({ voiceIsolation: true })
    };
    const result = await acquireNativeAudioSource(mediaDevices);

    const expectedAudio = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      voiceIsolation: true
    };
    expect(getUserMedia).toHaveBeenCalledWith({ audio: expectedAudio, video: false });
    expect(applyConstraints).toHaveBeenCalledWith(expectedAudio);
    expect(result).toMatchObject({ stream: audioStream, track: audioTrack, constraints: expectedAudio });
  });

  it('treats an echoed remote video state as unchanged', () => {
    let remotes = [{ streamId: 'remote-stream', connectionId: 'remote-connection', hasVideo: true }];
    const first = updateRemoteVideoState(remotes, { streamId: 'remote-stream', hasVideo: false });
    remotes = first.remotes;
    const echoed = updateRemoteVideoState(remotes, { streamId: 'remote-stream', hasVideo: false });

    expect(first.changed).toBe(true);
    expect(echoed.changed).toBe(false);
    expect(remotes[0].hasVideo).toBe(false);
  });
});

describe('remote subscription recovery',()=>{
  it('retries a failed subscription without removing the participant, and cancels after they leave',async()=>{
    const w=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'retry-test',token:'eyJ.test.token',playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();vi.useFakeTimers();
    const callbacks=[];
    videoSdk.session.subscribe=vi.fn((stream,target,options,done)=>{callbacks.push(done);return {element:target,streamId:stream.streamId,on:vi.fn()};});
    const stream={streamId:'retry-person',name:'Participant',hasVideo:true,hasAudio:true,connection:{connectionId:'peer'}};
    videoSdk.session._handlers.streamCreated({stream});await flushPromises();
    callbacks[0](new Error('Temporary network failure'));await flushPromises();
    expect(w.findAll('.vsr__tile--remote')).toHaveLength(1);
    expect(w.text()).toContain('Reconnecting video');
    await vi.advanceTimersByTimeAsync(1000);await flushPromises();
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(2);
    callbacks[1](new Error('Still reconnecting'));
    videoSdk.session._handlers.streamDestroyed({stream});
    await vi.advanceTimersByTimeAsync(12000);await flushPromises();
    expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(2);
    expect(w.findAll('.vsr__tile--remote')).toHaveLength(0);w.unmount();vi.useRealTimers();
  });
  it('keeps a locally degraded camera in the gallery until video recovers',async()=>{
    const w=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'quality-test',token:'eyJ.test.token',playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();const handlers={};
    videoSdk.session.subscribe=vi.fn((stream,target)=>({element:target,streamId:stream.streamId,on:(name,handler)=>{handlers[name]=handler;}}));
    videoSdk.session._handlers.streamCreated({stream:{streamId:'quality-person',hasVideo:true,hasAudio:true,connection:{connectionId:'peer'}}});await flushPromises();
    handlers.videoDisabled({reason:'quality'});await flushPromises();
    expect(w.vm.remotes[0].hasVideo).toBe(true);expect(w.text()).toContain('audio continues');
    handlers.videoEnabled({reason:'quality'});await flushPromises();expect(w.text()).not.toContain('audio continues');
    vi.useFakeTimers();handlers.videoDisabled({reason:'publishVideo'});await vi.advanceTimersByTimeAsync(500);await flushPromises();vi.useRealTimers();expect(w.find('.vsr__cam-off-chip, .vsr__tile--cam-off').exists()).toBe(true);w.unmount();
  });
});


describe('alone-room disconnect and arrivals', () => {
  let wrapper, publisher;
  beforeEach(async () => {
    vi.useFakeTimers();
    publisher={on:vi.fn(),destroy:vi.fn(),publishAudio:vi.fn(),publishVideo:vi.fn()};
    videoSdk.initPublisher.mockReset().mockImplementation((_el,_opts,cb)=>{queueMicrotask(()=>cb(null));return publisher;});
    wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'alone',token:'eyJ.test.token',playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.session.connection={connectionId:'local',data:JSON.stringify({identity:'user-7',displayName:'You'})};
    videoSdk.session.publish.mockImplementation((_pub,cb)=>cb(null));
    videoSdk.connectCallback(null);await flushPromises();
  });
  afterEach(()=>{wrapper?.unmount();vi.useRealTimers();});
  it('prompts, tears down paid media, and emits a rejoinable timeout without completing the meeting',async()=>{
    const session=videoSdk.session;
    await vi.advanceTimersByTimeAsync(120000);
    expect(wrapper.videoDOM.find('[role="alertdialog"]').text()).toContain('Waiting for someone?');
    await vi.advanceTimersByTimeAsync(30000);
    expect(session.disconnect).toHaveBeenCalled();expect(publisher.destroy).toHaveBeenCalled();
    expect(wrapper.emitted('disconnected').at(-1)).toEqual([{reason:'alone-timeout'}]);
    expect(wrapper.emitted('meeting-ended')).toBeUndefined();
    expect(wrapper.videoDOM.text()).toContain('Rejoin meeting');
  });
  it('announces a person once, counts audio-only connections, and cancels the pending timeout on arrival',async()=>{
    await vi.advanceTimersByTimeAsync(120000);
    const person={connectionId:'rachel',data:JSON.stringify({identity:'user-8',displayName:'Rachel'})};
    videoSdk.session._handlers.connectionCreated({connection:person});await flushPromises();
    expect(wrapper.videoDOM.text()).toContain('Rachel joined the meeting. 2 people here.');
    expect(wrapper.videoDOM.find('[role="alertdialog"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(700000);expect(wrapper.emitted('disconnected')).toBeUndefined();
    videoSdk.session._handlers.connectionDestroyed({connection:person});await flushPromises();
    await vi.advanceTimersByTimeAsync(120000);expect(wrapper.videoDOM.find('[role="alertdialog"]').exists()).toBe(true);
  });
  it('disconnects at the hard ten-minute limit despite repeated extensions',async()=>{
    for(let i=0;i<4;i++){
      await vi.advanceTimersByTimeAsync(120000);
      await wrapper.videoDOM.findAll('button').find(b=>b.text()==='Keep waiting').trigger('click');
    }
    await vi.advanceTimersByTimeAsync(90000);
    expect(wrapper.videoDOM.findAll('button').some(b=>b.text()==='Keep waiting')).toBe(false);
    await vi.advanceTimersByTimeAsync(30000);
    expect(wrapper.emitted('disconnected').at(-1)).toEqual([{reason:'alone-timeout'}]);
  });
});


describe('meeting speaker playback recovery',()=>{
 it('keeps participant volume independent and retains it through playback recovery and stream replacement',async()=>{
  const publisher={on:vi.fn(),publishAudio:vi.fn(),publishVideo:vi.fn(),destroy:vi.fn(),getAudioSource:()=>null};
  videoSdk.initPublisher.mockImplementation((_el,_opts,callback)=>{queueMicrotask(()=>callback(null));return publisher;});
  videoSdk.unblockAudio.mockResolvedValue(undefined);
  const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'levels',token:'eyJ.test.token',playJoinTone:false,startMuted:true}});
  await flushPromises();await vi.dynamicImportSettled();videoSdk.session.publish.mockImplementation((_p,done)=>done(null));videoSdk.connectCallback(null);await flushPromises();
  const subs=[];
  videoSdk.session.subscribe=vi.fn((_stream,target)=>{const sub={element:target,on:vi.fn(),subscribeToAudio:vi.fn(),setAudioVolume:vi.fn(),isAudioBlocked:()=>false};subs.push(sub);return sub;});
  const applicant={streamId:'a1',hasVideo:true,hasAudio:true,connection:{connectionId:'a',data:JSON.stringify({identity:'candidate-1',displayName:'Applicant'})}};
  const interviewer={streamId:'b1',hasVideo:true,hasAudio:true,connection:{connectionId:'b',data:JSON.stringify({identity:'user-2',displayName:'Interviewer'})}};
  for(const stream of [applicant,interviewer]){videoSdk.session._handlers.streamCreated({stream});await flushPromises();}
  await wrapper.videoDOM.get('input[aria-label="Listening volume for Applicant"]').setValue('25');
  expect(subs[0].setAudioVolume).toHaveBeenLastCalledWith(25);
  expect(subs[1].setAudioVolume).toHaveBeenLastCalledWith(100);
  await wrapper.videoDOM.findAll('.vsr__audio-settings button').find(b=>b.text()==='Enable meeting sound').trigger('click');await flushPromises();
  expect(subs[0].setAudioVolume).toHaveBeenLastCalledWith(25);
  expect(subs[1].setAudioVolume).toHaveBeenLastCalledWith(100);
  videoSdk.session._handlers.streamDestroyed({stream:applicant});await flushPromises();
  videoSdk.session._handlers.streamCreated({stream:{...applicant,streamId:'a2',connection:{...applicant.connection,connectionId:'a-new'}}});await flushPromises();
  expect(subs[2].setAudioVolume).toHaveBeenLastCalledWith(25);
  expect(videoSdk.session.subscribe.mock.calls[2][2].audioVolume).toBe(25);
  wrapper.unmount();
 });
 it('enables speech level control for the published microphone and changes it without reconnecting or unmuting',async()=>{
  let settings={echoCancellation:true,noiseSuppression:true,autoGainControl:true};
  const track={kind:'audio',readyState:'live',getSettings:()=>settings,applyConstraints:vi.fn(async value=>{settings={...settings,...value};})};
  const publisher={on:vi.fn(),publishAudio:vi.fn(),publishVideo:vi.fn(),destroy:vi.fn(),getAudioSource:()=>track};
  videoSdk.initPublisher.mockImplementation((_el,_opts,callback)=>{queueMicrotask(()=>callback(null));return publisher;});
  const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'mic-levels',token:'eyJ.test.token',playJoinTone:false,startMuted:true}});
  await flushPromises();await vi.dynamicImportSettled();videoSdk.session.publish.mockImplementation((_p,done)=>done(null));videoSdk.connectCallback(null);await flushPromises();
  expect(videoSdk.initPublisher.mock.calls.at(-1)[1]).toMatchObject({autoGainControl:true,noiseSuppression:true,echoCancellation:true,disableAudioProcessing:false,publishAudio:false});
  const before=videoSdk.initPublisher.mock.calls.length;
  await wrapper.videoDOM.get('.vsr__audio-settings input[type="checkbox"]').setValue(false);await flushPromises();
  expect(track.applyConstraints).toHaveBeenLastCalledWith(expect.objectContaining({autoGainControl:false,noiseSuppression:true,echoCancellation:true}));
  expect(wrapper.vm.publishAudio).toBe(false);expect(publisher.destroy).not.toHaveBeenCalled();
  expect(videoSdk.initPublisher.mock.calls).toHaveLength(before);
  await wrapper.videoDOM.get('.vsr__audio-settings input[type="checkbox"]').setValue(true);await flushPromises();
  expect(track.applyConstraints).toHaveBeenLastCalledWith(expect.objectContaining({autoGainControl:true}));
  wrapper.unmount();
 });
 it('restores sound after a phone interruption without reconnecting or unmuting',async()=>{
  const publisher={on:vi.fn(),publishAudio:vi.fn(),publishVideo:vi.fn(),destroy:vi.fn(),getAudioSource:()=>null};
  videoSdk.initPublisher.mockImplementation((_el,_opts,callback)=>{queueMicrotask(()=>callback(null));return publisher;});
  videoSdk.unblockAudio.mockResolvedValue(undefined);
  const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'mobile',token:'eyJ.test.token',startMuted:true,playJoinTone:false}});
  await flushPromises();await vi.dynamicImportSettled();videoSdk.session.publish.mockImplementation((_p,cb)=>cb(null));videoSdk.connectCallback(null);await flushPromises();
  const sub={on:vi.fn(),subscribeToAudio:vi.fn(),setAudioVolume:vi.fn(),isAudioBlocked:()=>false};
  videoSdk.session.subscribe=vi.fn((_stream,target)=>({...sub,element:target}));
  videoSdk.session._handlers.streamCreated({stream:{streamId:'peer',hasVideo:false,hasAudio:true,connection:{connectionId:'peer'}}});await flushPromises();
  publisher.publishAudio.mockClear();publisher.publishVideo.mockClear();
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);document.dispatchEvent(new Event('visibilitychange'));
  hidden.mockReturnValue(false);document.dispatchEvent(new Event('visibilitychange'));await flushPromises();
  expect(sub.subscribeToAudio).not.toHaveBeenCalled();
  expect(publisher.publishAudio).not.toHaveBeenCalled();expect(publisher.publishVideo).not.toHaveBeenCalled();expect(wrapper.vm.publishAudio).toBe(false);
  expect(videoSdk.session.disconnect).not.toHaveBeenCalled();
  await wrapper.videoDOM.findAll('button').find(b=>b.text()==='Resume meeting sound').trigger('click');await flushPromises();
  expect(wrapper.videoDOM.text()).not.toContain('Back from another app?');expect(videoSdk.unblockAudio).toHaveBeenCalled();
  for(let i=0;i<20;i++)window.dispatchEvent(new Event('focus'));
  await flushPromises();expect(sub.subscribeToAudio).not.toHaveBeenCalled();
  expect(publisher.publishAudio).not.toHaveBeenCalled();expect(publisher.publishVideo).not.toHaveBeenCalled();
  expect(videoSdk.session.subscribe).toHaveBeenCalledTimes(1);expect(videoSdk.session.unsubscribe).not.toHaveBeenCalled();
  wrapper.unmount();hidden.mockRestore();
 });
 it('shows a recovery button when the browser blocks a subscriber and enables sound from a click',async()=>{
  const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'sound-test',token:'eyJ.test.token',playJoinTone:false}});
  await flushPromises();await vi.dynamicImportSettled();
  const handlers={};let blocked=true;
  const sub={on:vi.fn((name,handler)=>{(handlers[name] ||= []).push(handler);}),isAudioBlocked:()=>blocked,subscribeToAudio:vi.fn(),setAudioVolume:vi.fn()};
  videoSdk.session.subscribe=vi.fn((_stream,target)=>({...sub,element:target}));
  videoSdk.session._handlers.streamCreated({stream:{streamId:'sound-person',hasVideo:true,hasAudio:true,connection:{connectionId:'peer'}}});
  await flushPromises();
  expect(wrapper.videoDOM.text()).toContain('Your browser has paused meeting sound.');
  videoSdk.unblockAudio.mockImplementation(async()=>{blocked=false;for(const h of handlers.audioUnblocked)h();});
  await wrapper.videoDOM.get('.vsr__audio-problem button').trigger('click');await flushPromises();
  expect(videoSdk.unblockAudio).toHaveBeenCalled();
  expect(sub.subscribeToAudio).not.toHaveBeenCalled();expect(sub.setAudioVolume).toHaveBeenCalledWith(100);
  expect(wrapper.videoDOM.text()).not.toContain('Your browser has paused meeting sound.');
  blocked=true;for(const h of handlers.audioBlocked)h();await flushPromises();
  videoSdk.unblockAudio.mockRejectedValueOnce(new Error('Autoplay denied'));
  await wrapper.videoDOM.get('.vsr__audio-problem button').trigger('click');await flushPromises();
  expect(wrapper.videoDOM.text()).toContain('Meeting sound could not start');
  wrapper.unmount();
 });
});


it('starts screen capture synchronously from the click without losing Safari user activation', async () => {
 const publisher={on:vi.fn(),publishAudio:vi.fn(),publishVideo:vi.fn(),destroy:vi.fn(),getAudioSource:()=>null};
 videoSdk.initPublisher.mockImplementation((_el,_opts,callback)=>{queueMicrotask(()=>callback(null));return publisher;});
 const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'safari-share',token:'eyJ.test.token',playJoinTone:false,startMuted:true}});
 await flushPromises();await vi.dynamicImportSettled();
 videoSdk.session.publish.mockImplementation((_p,done)=>done(null));videoSdk.connectCallback(null);await flushPromises();
 videoSdk.initPublisher.mockClear();
 const sharing=wrapper.vm.toggleScreenShare();
 // This assertion deliberately runs before yielding to any promise/microtask.
 expect(videoSdk.initPublisher).toHaveBeenCalledWith(expect.any(HTMLElement),expect.objectContaining({videoSource:'screen'}),expect.any(Function));
 await sharing;await flushPromises();
 expect(wrapper.videoDOM.text()).toContain('Stop share');
 await wrapper.vm.toggleScreenShare();
 expect(videoSdk.session.unpublish).toHaveBeenCalledWith(publisher);
 wrapper.unmount();
});

describe('shared presentation layout and exclusive screen sharing', () => {
  let wrapper;
  let camera;
  let screen;
  const remoteScreen = { streamId: 'remote-screen', name: 'Alex (screen)', videoType: 'screen', hasVideo: true, hasAudio: false, connection: { connectionId: 'alex' } };
  beforeEach(async () => {
    camera = { on: vi.fn(), publishAudio: vi.fn(), publishVideo: vi.fn(), destroy: vi.fn(), getAudioSource: () => null };
    screen = { on: vi.fn(), destroy: vi.fn(), stream: { streamId: 'local-screen' } };
    videoSdk.initPublisher.mockImplementation((_el, options, callback) => {
      queueMicrotask(() => callback(null));
      return options.videoSource === 'screen' ? screen : camera;
    });
    wrapper = mount(VideoSessionRoom, { props: { applicationId: '11111111-1111-4111-8111-111111111111', sessionId: 'shared-screen', token: 'eyJ.test.token', playJoinTone: false, startMuted: true, tileFocus: 'remote', hideControls: true } });
    await flushPromises(); await vi.dynamicImportSettled();
    videoSdk.session.connection = { connectionId: 'self' };
    videoSdk.session.subscribe = vi.fn((stream, target) => ({ stream, element: target, on: vi.fn() }));
    videoSdk.session.publish.mockImplementation((_publisher, done) => done(null));
    videoSdk.connectCallback(null);
    await flushPromises();
  });
  afterEach(() => { wrapper?.unmount(); vi.restoreAllMocks(); });
  async function receiveScreen(stream = remoteScreen) {
    videoSdk.session._handlers.streamCreated({ stream });
    await flushPromises();
  }

  it('automatically shows a remote screen full size and restores the prior layout without parent v-model', async () => {
    await receiveScreen();
    expect(wrapper.videoDOM.classes()).toContain('vsr--fullscreen');
    expect(wrapper.videoDOM.element.parentElement).toBe(document.body);
    expect(wrapper.videoDOM.classes()).not.toContain('vsr--hide-controls');
    expect(wrapper.videoDOM.find('.vsr__controls').exists()).toBe(true);
    expect(wrapper.videoDOM.find('[title="Video layout"]').exists()).toBe(true);
    expect(wrapper.emitted('screen-sharing-change').at(-1)).toEqual([true]);
    await wrapper.videoDOM.get('[title="Video layout"]').trigger('click');
    expect(wrapper.videoDOM.findAll('.vsr__layout-item')).toHaveLength(10);
    expect(wrapper.videoDOM.findAll('.vsr__layout-item').some(item => item.text().includes('Full screen videos'))).toBe(true);
    videoSdk.session._handlers.streamDestroyed({ stream: remoteScreen });
    await flushPromises();
    expect(wrapper.videoDOM.classes()).not.toContain('vsr--fullscreen');
    expect(wrapper.videoDOM.classes()).toContain('vsr--focus-remote');
    expect(wrapper.videoDOM.element.parentElement).not.toBe(document.body);
    expect(wrapper.emitted('screen-sharing-change').at(-1)).toEqual([false]);
  });

  it('leaves the current presenter untouched when takeover is declined', async () => {
    await receiveScreen();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    videoSdk.initPublisher.mockClear();
    await wrapper.vm.toggleScreenShare();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('End the other person'));
    expect(videoSdk.initPublisher).not.toHaveBeenCalled();
    expect(videoSdk.session.signal).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'screen_share_takeover' }), expect.any(Function));
    expect(wrapper.videoDOM.find('.vsr__tile--screen').text()).toContain('Alex');
  });

  it('captures first, then waits for the previous stream to end before publishing the replacement', async () => {
    await receiveScreen();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const starting = wrapper.vm.toggleScreenShare();
    // Safari capture starts directly during the click, before awaiting the old presenter.
    expect(videoSdk.initPublisher).toHaveBeenLastCalledWith(expect.any(HTMLElement), expect.objectContaining({ videoSource: 'screen' }), expect.any(Function));
    await flushPromises();
    expect(videoSdk.session.signal).toHaveBeenCalledWith(expect.objectContaining({ type: 'screen_share_takeover', to: remoteScreen.connection, data: JSON.stringify({ streamId: 'remote-screen' }) }), expect.any(Function));
    expect(videoSdk.session.publish).not.toHaveBeenCalledWith(screen, expect.any(Function));
    videoSdk.session._handlers.streamDestroyed({ stream: remoteScreen });
    await starting; await flushPromises();
    expect(videoSdk.session.publish).toHaveBeenCalledWith(screen, expect.any(Function));
    expect(wrapper.vm.sharingScreen).toBe(true);
    await wrapper.vm.toggleScreenShare(); await flushPromises();
    expect(wrapper.videoDOM.classes()).not.toContain('vsr--fullscreen');
  });

  it('preserves the remote screen if the capture picker is canceled', async () => {
    await receiveScreen();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    videoSdk.initPublisher.mockImplementation((_el, _options, callback) => { queueMicrotask(() => callback(new Error('Capture canceled'))); return screen; });
    await wrapper.vm.toggleScreenShare(); await flushPromises();
    expect(wrapper.videoDOM.find('.vsr__tile--screen').text()).toContain('Alex');
    expect(wrapper.videoDOM.classes()).toContain('vsr--fullscreen');
    expect(videoSdk.session.signal).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'screen_share_takeover' }), expect.any(Function));
    expect(camera.destroy).not.toHaveBeenCalled();
  });

  it('stops only the targeted local presentation when a connected peer takes over', async () => {
    await wrapper.vm.toggleScreenShare(); await flushPromises();
    videoSdk.session._handlers.connectionCreated({ connection: remoteScreen.connection });
    videoSdk.session._handlers['signal:screen_share_takeover']({ from: remoteScreen.connection, data: JSON.stringify({ streamId: 'outdated-screen' }) });
    expect(wrapper.vm.sharingScreen).toBe(true);
    videoSdk.session._handlers['signal:screen_share_takeover']({ from: remoteScreen.connection, data: JSON.stringify({ streamId: 'local-screen' }) });
    expect(wrapper.vm.sharingScreen).toBe(false);
    expect(screen.destroy).toHaveBeenCalledOnce();
    expect(camera.destroy).not.toHaveBeenCalled();
    expect(videoSdk.session.disconnect).not.toHaveBeenCalled();
  });
  it.each([null, { userId: 2, proctor: true, primaryId: 1, proctorIds: [1, 2, 3], approvedIds: [], muteAll: false, videoAllowed: true, canUnmute: true }])('resolves simultaneous equal-priority shares to one publisher (training policy %s)', async trainingPolicy => {
    await wrapper.setProps({ trainingPolicy });
    await wrapper.vm.toggleScreenShare();
    await flushPromises();
    const peer = { ...remoteScreen, streamId: 'a-winning-screen', connection: { connectionId: 'alex', data: JSON.stringify({ identity: 'user-3', roleLabel: 'Presenter' }) } };
    await receiveScreen(peer);
    expect(wrapper.vm.sharingScreen).toBe(false);
    expect(screen.destroy).toHaveBeenCalledOnce();
    expect(wrapper.videoDOM.find('.vsr__tile--screen').text()).toContain('Alex');
    expect(camera.destroy).not.toHaveBeenCalled();
  });

  it('rejects a restricted participant takeover until the host has granted screen sharing', async () => {
    await wrapper.setProps({ screenShareMode: 'restricted', canShareScreen: true });
    await wrapper.vm.toggleScreenShare();
    const from = { connectionId: 'alex', data: JSON.stringify({ roleLabel: 'Participant' }) };
    videoSdk.session._handlers.connectionCreated({ connection: from });
    const event = { from, data: JSON.stringify({ streamId: 'local-screen' }) };
    videoSdk.session._handlers['signal:screen_share_takeover'](event);
    expect(wrapper.vm.sharingScreen).toBe(true);
    videoSdk.session._handlers['signal:screen_share_grant']({ data: JSON.stringify({ connectionId: 'alex', granted: true }) });
    videoSdk.session._handlers['signal:screen_share_takeover'](event);
    expect(wrapper.vm.sharingScreen).toBe(false);
    expect(screen.destroy).toHaveBeenCalledOnce();
  });

});
describe('bounded video connection attempts',()=>{
 afterEach(()=>vi.useRealTimers());
 it('shows an actionable retry when the SDK never calls back and ignores late success after timeout',async()=>{
  vi.useFakeTimers();const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'synthetic-interview',token:'eyJ.test.token',playJoinTone:false}});
  try{await flushPromises();await vi.dynamicImportSettled();const late=videoSdk.connectCallback;await vi.advanceTimersByTimeAsync(30001);await flushPromises();expect(wrapper.text()).toContain('Connecting to video did not finish');expect(wrapper.videoDOM.find('.vsr__connecting').exists()).toBe(false);late(null);await flushPromises();expect(wrapper.emitted('connected')).toBeUndefined();}finally{wrapper.unmount();}
 });
 it('cancels before connection without allowing the late callback to start capture',async()=>{
  vi.useFakeTimers();videoSdk.initPublisher.mockClear();const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'synthetic-interview',token:'eyJ.test.token',playJoinTone:false}});
  try{await flushPromises();await vi.dynamicImportSettled();const late=videoSdk.connectCallback;await wrapper.videoDOM.get('.vsr__connecting button').trigger('click');late(null);await flushPromises();expect(videoSdk.initPublisher).not.toHaveBeenCalled();expect(wrapper.emitted('connected')).toBeUndefined();expect(wrapper.videoDOM.find('.vsr__connecting').exists()).toBe(false);}finally{wrapper.unmount();}
 });
 it('destroys a pending publisher when camera permission never resolves',async()=>{
  vi.useFakeTimers();const publisher={destroy:vi.fn(),on:vi.fn()};videoSdk.initPublisher.mockReturnValue(publisher);
  const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'synthetic-interview',token:'eyJ.test.token',playJoinTone:false}});
  try{await flushPromises();await vi.dynamicImportSettled();videoSdk.connectCallback(null);await flushPromises();await vi.advanceTimersByTimeAsync(30001);await flushPromises();expect(wrapper.text()).toContain('Starting camera and microphone did not finish');expect(publisher.destroy).toHaveBeenCalled();expect(wrapper.emitted('connected')).toBeUndefined();}finally{wrapper.unmount();}
 });
});
it('lets an explicit retry connect while ignoring success from the abandoned attempt',async()=>{
 vi.useFakeTimers();videoSdk.initPublisher.mockReset();const publisher={on:vi.fn(),destroy:vi.fn(),publishVideo:vi.fn(),publishAudio:vi.fn()};videoSdk.initPublisher.mockImplementation((_el,_options,done)=>{queueMicrotask(()=>done(null));return publisher;});
 const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'synthetic-retry',token:'eyJ.test.token',playJoinTone:false}});
 try{
  await flushPromises();await vi.dynamicImportSettled();const retired=videoSdk.session;const late=videoSdk.connectCallback;await vi.advanceTimersByTimeAsync(30001);await flushPromises();
  await wrapper.videoDOM.findAll('button').find(b=>b.text()==='Retry').trigger('click');await flushPromises();await vi.dynamicImportSettled();
  const current=videoSdk.session;current.publish.mockImplementation((_pub,done)=>done(null));late(null);await flushPromises();expect(videoSdk.initPublisher).not.toHaveBeenCalled();
  videoSdk.connectCallback(null);await flushPromises();expect(wrapper.emitted('connected')).toHaveLength(1);retired._handlers.sessionDisconnected({reason:'late old room event'});expect(wrapper.emitted('disconnected')).toBeUndefined();expect(wrapper.videoDOM.find('.vsr__connecting').exists()).toBe(false);
 }finally{wrapper.unmount();vi.useRealTimers();}
});

describe('interview microphone permission lifecycle', () => {
  let wrapper;
  let frame;
  let getUserMedia;
  let track;
  let stream;
  let enumerateDevices;
  let previousMediaDevices;

  beforeEach(() => {
    track = { readyState:'live', stop:vi.fn() };
    stream = { getAudioTracks:() => [track], getTracks:() => [track] };
    getUserMedia = vi.fn();
    enumerateDevices = vi.fn().mockResolvedValue([{ kind: 'audioinput' }]);
    previousMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices } });
    const append = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation(element => {
      const result = append(element);
      if (element.tagName === 'IFRAME') {
        frame = element;
        Object.defineProperty(frame.contentWindow.navigator, 'mediaDevices', { value:{ getUserMedia } });
      }
      return result;
    });
    videoSdk.initPublisher.mockReset();
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    frame?.remove();
    if (previousMediaDevices) Object.defineProperty(navigator, 'mediaDevices', previousMediaDevices);
    else delete navigator.mediaDevices;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function startInterview() {
    wrapper = mount(VideoSessionRoom, { props:{
      applicationId:'11111111-1111-4111-8111-111111111111',
      sessionId:'synthetic-interview', token:'eyJ.test.token', interviewRoom:true, playJoinTone:false
    } });
    await flushPromises();
    await vi.dynamicImportSettled();
    videoSdk.connectCallback(null);
    await flushPromises();
  }

  it.each(['Leave', 'Timeout', 'Unmount'])('discards the permission document on %s and stops any late microphone track', async action => {
    vi.useFakeTimers();
    let allow;
    getUserMedia.mockImplementation(() => new Promise(resolve => { allow = resolve; }));
    await startInterview();
    const session = videoSdk.session;
    expect(frame.isConnected).toBe(true);
    expect(getUserMedia).toHaveBeenCalledWith({audio:expect.objectContaining({echoCancellation:true}),video:false});
    expect(videoSdk.initPublisher).not.toHaveBeenCalled();
    if (action === 'Leave') wrapper.vm.disconnect(false);
    else if (action === 'Timeout') await vi.advanceTimersByTimeAsync(30001);
    else { wrapper.unmount(); wrapper = null; }
    await flushPromises();
    expect(frame.isConnected).toBe(false);
    expect(session.disconnect).toHaveBeenCalledOnce();
    allow(stream);
    await flushPromises();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(videoSdk.initPublisher).not.toHaveBeenCalled();
    expect(session.publish).not.toHaveBeenCalled();
    expect(wrapper?.emitted('connected')).toBeUndefined();
  });

  function acceptPublisher(pub) {
    videoSdk.session.publish.mockImplementation((_publisher, published) => published(null));
    return pub;
  }

  it('publishes and meters the approved microphone on a computer without a camera', async () => {
    getUserMedia.mockResolvedValue(stream);
    const pub = {
      destroy: vi.fn(),
      on: vi.fn(),
      getAudioSource: () => track,
      publishAudio: vi.fn()
    };
    videoSdk.initPublisher.mockImplementation((_el, options, done) => {
      // Without the explicit null, the SDK tries default camera capture.
      done(options.videoSource === null ? null : new Error('Video and Audio was disabled, you need to enable at least one'));
      return acceptPublisher(pub);
    });
    await startInterview();
    expect(videoSdk.initPublisher).toHaveBeenCalledOnce();
    expect(videoSdk.initPublisher.mock.calls[0][1]).toMatchObject({
      audioSource: track, publishAudio: true, videoSource: null, publishVideo: false
    });
    expect(videoSdk.session.publish).toHaveBeenCalledWith(pub, expect.any(Function));
    expect(wrapper.emitted('connected')).toHaveLength(1);
    expect(wrapper.text()).toContain('Camera unavailable');

    const inputLevel = pub.on.mock.calls.find(([event]) => event === 'audioLevelUpdated')[1];
    inputLevel({ audioLevel: 0.5 });
    await flushPromises();
    expect(wrapper.get('meter[aria-label="Microphone input level"]').element.value).toBe(0.5);
    await wrapper.vm.toggleMic();
    expect(pub.publishAudio).toHaveBeenLastCalledWith(false);
    await wrapper.vm.toggleMic();
    expect(pub.publishAudio).toHaveBeenLastCalledWith(true);
    expect(getUserMedia).toHaveBeenCalledOnce();

    wrapper.vm.disconnect(false);
    expect(frame.isConnected).toBe(false);
    expect(track.stop).toHaveBeenCalled();
  });

  it('keeps the booked lesson connected and releases an unanswered microphone prompt after 15 seconds',async()=>{
    vi.useFakeTimers();
    let resolveCapture;
    getUserMedia.mockImplementation(()=>new Promise(resolve=>{resolveCapture=resolve;}));
    wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'booked-tutoring',token:'eyJ.test.token',renewCredentials:vi.fn(),playJoinTone:false}});
    await flushPromises();await vi.dynamicImportSettled();
    videoSdk.connectCallback(null);await flushPromises();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15001);await flushPromises();
    expect(frame.isConnected).toBe(false);
    expect(wrapper.text()).toContain('Your microphone is off');
    expect(wrapper.emitted('connected')).toBeTruthy();
    expect(wrapper.findAll('button').some(b=>b.text()==='Rejoin audio and video')).toBe(true);
    resolveCapture(stream);await flushPromises();
    expect(track.stop).toHaveBeenCalled();
  });

  it('joins as a listener when the mic is denied with no camera available', async () => {
    getUserMedia.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    await startInterview();
    expect(videoSdk.initPublisher).not.toHaveBeenCalled();
    expect(videoSdk.session.publish).not.toHaveBeenCalled();
    expect(videoSdk.session.disconnect).not.toHaveBeenCalled();
    expect(wrapper.emitted('connected')).toHaveLength(1);
    expect(frame.isConnected).toBe(false);
    expect(wrapper.text()).toContain('You joined in listen-only mode.');
    expect(wrapper.text()).toContain('leave and rejoin the interview');
    expect(wrapper.videoDOM.find('.vsr__error-actions').exists()).toBe(false);
    await wrapper.vm.toggleMic();
    expect(getUserMedia).toHaveBeenCalledOnce();
    wrapper.vm.disconnect(false);
    expect(videoSdk.session.disconnect).toHaveBeenCalledOnce();
  });

  it('retains the same mic track when a listed camera fails to start', async () => {
    getUserMedia.mockResolvedValue(stream);
    enumerateDevices.mockResolvedValue([{ kind: 'videoinput' }]);
    const first = { destroy: vi.fn() };
    const pub = { destroy: vi.fn(), on: vi.fn(), getAudioSource: () => track };
    videoSdk.initPublisher
      .mockImplementationOnce((_el, _options, done) => {
        done(Object.assign(new Error('Video and Audio was disabled, you need to enable at least one'), { name: 'OT_NO_VALID_CONSTRAINTS' }));
        return first;
      })
      .mockImplementationOnce((_el, _options, done) => {
        done(null);
        return acceptPublisher(pub);
      });

    await startInterview();
    expect(videoSdk.initPublisher.mock.calls[0][1]).toMatchObject({ audioSource: track, publishVideo: true });
    expect(videoSdk.initPublisher.mock.calls[1][1]).toMatchObject({ audioSource: track, videoSource: null, publishVideo: false });
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(track.stop).not.toHaveBeenCalled();
    expect(videoSdk.session.publish).toHaveBeenCalledWith(pub, expect.any(Function));
    expect(wrapper.emitted('connected')).toHaveLength(1);
  });

  it('can publish video when the mic is denied but the camera is available', async () => {
    getUserMedia.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    enumerateDevices.mockResolvedValue([{ kind: 'videoinput' }]);
    const pub = { destroy: vi.fn(), on: vi.fn(), getAudioSource: () => null };
    videoSdk.initPublisher.mockImplementation((_el, _options, done) => {
      done(null);
      return acceptPublisher(pub);
    });
    await startInterview();
    expect(videoSdk.initPublisher.mock.calls[0][1]).toMatchObject({ audioSource: null, publishAudio: false, publishVideo: true });
    expect(videoSdk.session.publish).toHaveBeenCalledWith(pub, expect.any(Function));
    expect(wrapper.emitted('connected')).toHaveLength(1);
    expect(wrapper.text()).toContain('Joined without a microphone.');
    expect(wrapper.text()).toContain('leave and rejoin the interview');
  });
});

it('requests new booked-session credentials before reconnecting after a timeout',async()=>{
 vi.useFakeTimers();
 let wrapper;
 const renewCredentials=vi.fn(async()=>{await wrapper.setProps({token:'eyJ.fresh.token'});});
 wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'booked-visit',token:'eyJ.expired.token',renewCredentials,playJoinTone:false}});
 try {
  await flushPromises();await vi.dynamicImportSettled();
  const first=videoSdk.session;
  await vi.advanceTimersByTimeAsync(30001);await flushPromises();
  await wrapper.videoDOM.findAll('button').find(b=>b.text()==='Retry').trigger('click');
  await flushPromises();await vi.dynamicImportSettled();
  expect(renewCredentials).toHaveBeenCalledTimes(1);
  expect(first.connect).toHaveBeenCalledTimes(1);
  expect(videoSdk.session.connect).toHaveBeenCalledWith('eyJ.fresh.token',expect.any(Function));
 } finally {wrapper.unmount();vi.useRealTimers();}
});

// The Learning Hub uses server-authored role data, unlike an unrestricted meeting.
it('ignores student-forged screen grants and clears a tutor grant when reconnecting',async()=>{const wrapper=mount(VideoSessionRoom,{props:{applicationId:'11111111-1111-4111-8111-111111111111',sessionId:'hub-permissions',token:'eyJ.test.token',screenShareMode:'restricted',screenShareHostRole:'provider',canShareScreen:false,playJoinTone:false}});await flushPromises();await vi.dynamicImportSettled();const signal=videoSdk.session._handlers['signal:screen_share_grant'];videoSdk.session.connection={connectionId:'student-self'};const id='student-self';signal({from:{data:JSON.stringify({grantId:'peer-grant',role:'client'})},data:JSON.stringify({connectionId:id,granted:true})});expect(wrapper.vm.effectiveCanShareScreen).toBe(false);signal({from:{data:JSON.stringify({grantId:'tutor-grant',role:'provider'})},data:JSON.stringify({connectionId:id,granted:true})});expect(wrapper.vm.effectiveCanShareScreen).toBe(true);wrapper.vm.disconnect(false);expect(wrapper.vm.effectiveCanShareScreen).toBe(false);wrapper.unmount();});
