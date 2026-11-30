import {it,expect,vi,afterEach} from 'vitest';
import {mount} from '@vue/test-utils';
import {defineComponent} from 'vue';
vi.mock('../../video/VideoSessionRoom.vue',()=>({default:{name:'VideoSessionRoom',props:['screenShareMode','screenShareHostRole','canShareScreen','canGrantScreenShare','stageWaitingLabel'],template:'<div data-media>Video</div>'}}));
vi.mock('../TutoringSessionStudio.vue',()=>({default:{name:'TutoringSessionStudio',template:'<div data-studio>Shared lesson<slot name="notes"/></div>'}}));
import Hub from '../TutoringSessionHub.vue';
const state={host:true,sessionId:600,appointmentId:481,studentName:'Parker QA',title:'Math tutoring',startAt:'2099-11-21T18:00:00Z',endAt:'2099-11-21T19:00:00Z',available:true,visits:[]};
const render=extra=>mount(Hub,{props:{state,brand:'Next Level Up QA',goals:[],...extra},global:{stubs:{RouterLink:{template:'<a><slot/></a>'}}},slots:{notes:'PRIVATE TUTOR NOTES'}});
it('shows the same central lesson before virtual video starts',()=>{const w=render();expect(w.find('[data-studio]').exists()).toBe(true);expect(w.find('[data-media]').exists()).toBe(false);expect(w.text()).toContain('Learning Hub');expect(w.text()).not.toContain('Teaching workspace');});
it('requires an explicit in-person attendance start and keeps the board available',async()=>{const w=render({inPerson:true});expect(w.find('[data-studio]').exists()).toBe(true);await w.findAll('button').find(b=>b.text()==='Start in-person session').trigger('click');expect(w.emitted('start')).toHaveLength(1);expect(w.emitted('join')).toBeUndefined();});
it('admits only after the host has connected to this appointment',async()=>{const w=render({state:{...state,visits:[{id:5,status:'waiting',displayName:'Morgan QA'}]}});const button=()=>w.findAll('button').find(b=>b.text()==='Admit');expect(button().attributes('disabled')).toBeDefined();await w.setProps({connected:true});await button().trigger('click');expect(w.emitted('admit')[0]).toEqual([5]);});
it('does not expose the lesson to an unadmitted invitation',()=>{const w=render({state:{...state,host:false,visit:{status:'waiting'}},guest:true,wantsJoin:true});expect(w.find('[data-studio]').exists()).toBe(false);expect(w.text()).not.toContain('PRIVATE TUTOR NOTES');expect(w.text()).not.toContain('my portal');expect(w.text()).toContain('waiting room');});
it('keeps admitted family controls distinct from the tutor’s end and admission controls',()=>{const w=render({state:{...state,host:false,visit:{status:'admitted'},startedAt:'2026-11-21T18:00:00Z'},guest:true,video:{sessionId:'media'}});expect(w.text()).toContain('Leave session');expect(w.text()).not.toContain('End session');expect(w.text()).not.toContain('Copy family session invitation');});
it('requires a recipient choice when the tutor copies invitations for linked families',async()=>{const w=render({joinRecipients:[{id:1759,name:'Morgan QA'},{id:1785,name:'Rene QA'}],selectedRecipient:''});await w.get('select').setValue('1785');expect(w.emitted('select-recipient')[0]).toEqual(['1785']);});

it('hides disconnected stale waiting entries and does not label permission as connected attendance',()=>{const w=render({state:{...state,visits:[{id:4,status:'waiting',displayName:'Stale visitor',present:false},{id:5,status:'admitted',displayName:'Rene QA',mediaDurationSeconds:null}]}});expect(w.findAll('button').some(b=>b.text()==='Admit')).toBe(false);expect(w.text()).toContain('waiting for video connection');expect(w.text()).toContain('no connected attendance yet');w.unmount();});
it('warns at the scheduled end and offers review after the grace window closes',async()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2099-11-21T18:56:00Z'));const w=render({state:{...state,closesAt:'2099-11-21T19:30:00Z'}});expect(w.text()).toContain('ends in 4 minutes');await vi.advanceTimersByTimeAsync(4*60000);expect(w.text()).toContain('scheduled session time has ended');await w.setProps({closed:true,state:{...state,needsCompletion:true}});expect(w.text()).toContain('Review & complete session');w.unmount();vi.useRealTimers();});

it('restricts student screen sharing to an assigned tutor grant and keeps the end review visible',async()=>{const w=render({state:{...state,host:false,visit:{status:'admitted'}},video:{sessionId:'test-media'}});const media=w.findComponent({name:'VideoSessionRoom'});expect(media.props()).toMatchObject({screenShareMode:'restricted',screenShareHostRole:'provider',canShareScreen:false,canGrantScreenShare:false});await w.setProps({state:{...state,status:'completed'},closed:true,reviewOnEnd:true,video:null});expect(w.text()).toContain('Review, sign and share');expect(w.text()).toContain('does not sign a note or send a summary');w.unmount();});
it('asks who is joining without changing the invitation owner or admission',async()=>{const w=render({state:{...state,host:false,visit:{status:'waiting'}},guest:true,wantsJoin:true});await w.find('select').setValue('student');expect(w.emitted('select-participant')[0]).toEqual(['student']);expect(w.text()).toContain('waiting room');expect(w.find('[data-studio]').exists()).toBe(false);w.unmount();});

it('confirms who is joining after the waiting-room visit reflects the saved choice', async () => {
  const visit = { status: 'waiting', participantKind: 'unspecified' };
  const w = render({ state: { ...state, host: false, visit }, guest: true, wantsJoin: true, participantKind: 'student' });
  try {
    const confirm = () => w.findAll('button').find(button => button.text() === 'Confirm who is joining');
    await confirm().trigger('click');
    expect(w.emitted('join')).toHaveLength(1);
    expect(w.text()).not.toContain('Participant confirmed');
    await w.setProps({ state: { ...state, host: false, visit: { ...visit, participantKind: 'student' } } });
    expect(w.text()).toContain('Participant confirmed');
    expect(confirm()).toBeUndefined();
    await w.setProps({ participantKind: 'student_and_guardian' });
    expect(w.text()).not.toContain('Participant confirmed');
    expect(confirm().element.disabled).toBe(false);
  } finally {
    w.unmount();
  }
});

it('reports admitted learners as connecting and keeps their attendance pending video', async () => {
  const visit = {id:5,status:'admitted',present:true,displayName:'Synthetic learner',mediaDurationSeconds:null};
  const wrapper = render({state:{...state,visits:[visit]},video:{sessionId:'synthetic-media'}});
  try {
    const media = wrapper.findComponent({name:'VideoSessionRoom'});
    expect(media.props('stageWaitingLabel')).toBe('Learner admitted · connecting to video…');
    expect(wrapper.text()).toContain('Admission permitted · no connected attendance yet');
    await wrapper.setProps({state:{...state,visits:[{...visit,present:false}]}});
    expect(media.props('stageWaitingLabel')).toBeUndefined();
  } finally {
    wrapper.unmount();
  }
});
