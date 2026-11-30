import {mount,flushPromises} from '@vue/test-utils';
import {reactive} from 'vue';
import {afterEach,expect,it,vi} from 'vitest';
import Board from '../SharedTeachingBoard.vue';
import Studio from '../../tutoring/TutoringSessionStudio.vue';
import ToolPicker from '../../tutoring/tools/ToolPicker.vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import BaseTen from '../../tutoring/tools/BaseTenBlocks.vue';
import {createInstance,applyToolAction} from '../../../config/teachingTools/instances.js';
import {ids} from '../../../config/teachingTools/catalog.js';
import {placeObject,toolSize} from '../canvasLayout.js';
import {sessionEndWall,endMinutesForClock} from '../../../utils/sessionClockRange.js';
import {admitWithPresenceRetry} from '../../../utils/admitWithPresenceRetry.js';
const mounted=[];afterEach(()=>mounted.splice(0).forEach(w=>w.unmount()));
const btn=(w,text)=>w.findAll('button').find(b=>b.text()===text);
it('does not mount a private session note editor for a learner, even when a notes slot is supplied',async()=>{
 const privateEditorMounted=vi.fn();
 const router=createRouter({history:createMemoryHistory(),routes:[]});
 const w=mount(Studio,{props:{host:false,request:vi.fn().mockResolvedValue({materials:[]}),workspaceRequest:vi.fn().mockResolvedValue({artifacts:[]})},slots:{notes:{template:'<div>Private note editor</div>',mounted:privateEditorMounted}},global:{plugins:[router]}});mounted.push(w);
 await flushPromises();await w.vm.showNotes();
 expect(w.find('.summary-dialog').exists()).toBe(false);expect(privateEditorMounted).not.toHaveBeenCalled();
});
it('places different tools into vacant space and keeps a dropped object in bounds',()=>{
 const first=placeObject([],toolSize(ids.line));
 const second=placeObject([{payload:first}],toolSize(ids.pegs));
 expect(second.x>=first.x+first.width || second.y>=first.y+first.height).toBe(true);
 const edge=placeObject([],toolSize(ids.timer),{x:99,y:99});
 expect(edge.x+edge.width).toBe(100);expect(edge.y+edge.height).toBe(100);
});
it('trades ten unselected units in Ones for a rod without changing the total',async()=>{
 let state=createInstance(ids.blocks);
 const send=vi.fn(async(action,details)=>{state=applyToolAction(state,{revision:state.revision,action,...details},{host:true});await w.setProps({s:state});});
 const w=mount(BaseTen,{props:{s:state,host:true,enabled:true,send}});mounted.push(w);
 for(let i=0;i<10;i++){await w.get('[aria-label="Add Unit"]').trigger('click');await flushPromises();}
 expect(state.blocks).toHaveLength(10);expect(state.blocks.every(b=>b.value===1&&b.x>=75)).toBe(true);
 expect(w.get('[aria-label="Trade ten"]').element.disabled).toBe(false);
 await w.get('[aria-label="Trade ten"]').trigger('click');await flushPromises();
 expect(state.blocks).toHaveLength(1);expect(state.blocks[0].value).toBe(10);expect(w.get('output').text()).toBe('Total 10');
 for(let i=0;i<9;i++){await w.get('[aria-label="Add Rod"]').trigger('click');await flushPromises();}
 await w.get('[aria-label="Trade ten"]').trigger('click');await flushPromises();
 expect(state.blocks).toHaveLength(1);expect(state.blocks[0].value).toBe(100);expect(w.get('output').text()).toBe('Total 100');
});
it('filters existing tools by high-school course and nested skill without inventing approved activities',async()=>{
 const w=mount(ToolPicker,{props:{grade:11,actionLabel:'Insert'}});mounted.push(w);
 await btn(w,'All tools').trigger('click');
 const course=w.findAll('select').find(s=>s.element.parentElement.textContent.startsWith('Course'));
 await course.setValue('Geometry');
 expect(w.findAll('.results strong').map(e=>e.text())).toEqual(expect.arrayContaining(['Geoboard','Coordinate plane','Interactive diagram']));
 expect(w.findAll('.results strong').map(e=>e.text())).not.toContain('Sound boxes');
 await w.findAll('summary').find(summary=>summary.text()==='Reading').trigger('click');
 await w.findAll('button').find(button=>button.text().startsWith('Phonemic awareness')).trigger('click');
 expect(w.findAll('.results strong').map(e=>e.text())).toEqual(['Blending board']);
 await btn(w,'Org-approved').trigger('click');
 expect(w.findAll('.results article')).toHaveLength(0);expect(w.text()).toContain('No organization approval catalog is connected');
});
it('undoes and redoes an object move and insertion without rewriting original events',async()=>{
 const events=[{id:1,type:'share',payload:{mode:'whiteboard'}}];
 const save=vi.fn(async(type,payload)=>{const artifact={id:events.length+1,type,payload,actor:'tutor'};events.push(artifact);await w.setProps({events:[...events]});return {artifact};});
 const w=mount(Board,{props:{boardId:1,events:[...events],host:true,teachingTools:true,actor:'tutor',save}});mounted.push(w);
 await w.get('[aria-label="Add text box"]').trigger('click');await w.get('.composer textarea').setValue('Model');await w.get('.composer').trigger('submit');await flushPromises();
 const original=structuredClone(events[1]);
 await w.get('article').trigger('keydown',{key:'ArrowRight'});await flushPromises();
 expect(events.at(-1).type).toBe('board_move');
 await w.get('[aria-label="Undo"]').trigger('click');await flushPromises();
 expect(events.at(-1).payload).toMatchObject({targetId:2,x:original.payload.x,expectedMoveId:3});
 await w.get('[aria-label="Undo"]').trigger('click');await flushPromises();
 expect(events.at(-1).payload).toMatchObject({targetId:2,visible:false,expectedObjectEventId:4});expect(w.find('article').exists()).toBe(false);
 await w.get('[aria-label="Redo"]').trigger('click');await flushPromises();expect(w.find('article').exists()).toBe(true);
 await w.get('[aria-label="Redo"]').trigger('click');await flushPromises();expect(events.at(-1).payload.x).toBe(original.payload.x+2);
 expect(events[1]).toEqual(original);
});
it('never offers students page clearing, tool insertion or host object controls',async()=>{
 const events=[{id:1,type:'share',payload:{mode:'whiteboard'}},{id:2,type:'board_lock',payload:{shareId:1,locked:false}}];
 const w=mount(Board,{props:{boardId:1,events,actor:'student',teachingTools:true,save:vi.fn()}});mounted.push(w);
 expect(w.find('[aria-label="Eraser"]').exists()).toBe(true);expect(w.text()).not.toContain('Clear page');expect(w.find('[aria-label="Teaching tools"]').exists()).toBe(false);expect(w.find('.object-actions').exists()).toBe(false);
});
it('places the selected-object toolbar below a tool near the top so it cannot cover its learning content',async()=>{
 const events=[
  {id:1,type:'share',payload:{mode:'whiteboard'}},
  {id:2,type:'board_prompt',payload:{shareId:1,format:'example',prompt:'Sound boxes',x:3,y:3,width:64,height:42,teachingTool:createInstance(ids.sounds)}}
 ];
 const w=mount(Board,{props:{boardId:1,events,host:true,teachingTools:true,save:vi.fn()}});mounted.push(w);
 w.get('article').element.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:2}));await flushPromises();
 const toolbar=w.get('.object-actions').element;
 expect(toolbar.style.top).toBe('calc(100% + 8px)');
 expect(toolbar.style.bottom).toBe('auto');
});
it('rolls the end date across midnight only when the caller enables NLU overnight booking',()=>{
 expect(endMinutesForClock(1425,15,true)).toBe(1455);expect(sessionEndWall('2026-11-30',24,15)).toBe('2026-12-01T00:15:00');
 expect(endMinutesForClock(1425,15,false)).toBe(15);expect(endMinutesForClock(1425,0,false)).toBe(1440);
 expect(sessionEndWall('2026-12-31',25,30)).toBe('2027-01-01T01:30:00');
 expect(()=>sessionEndWall('2026-11-30',48,0)).toThrow();
});
it('retries only pending verified presence, bounded to three server-checked attempts',async()=>{
 const pending={response:{data:{error:{code:'PROVIDER_CONNECTION_PENDING'}}}};
 const admit=vi.fn().mockRejectedValueOnce(pending).mockResolvedValue({ok:true}),wait=vi.fn();
 expect(await admitWithPresenceRetry(admit,()=>true,wait)).toEqual({ok:true});expect(wait).toHaveBeenCalledWith(1500);
 const denied=vi.fn().mockRejectedValue({response:{status:403}});await expect(admitWithPresenceRetry(denied,()=>true,wait)).rejects.toBeDefined();expect(denied).toHaveBeenCalledTimes(1);
 const absent=vi.fn().mockRejectedValue(pending);await expect(admitWithPresenceRetry(absent,()=>true,wait)).rejects.toBe(pending);expect(absent).toHaveBeenCalledTimes(3);
 let current=true;const stopped=vi.fn().mockRejectedValue(pending);await expect(admitWithPresenceRetry(stopped,()=>current,async()=>{current=false;})).rejects.toHaveProperty('stale',true);expect(stopped).toHaveBeenCalledTimes(1);
});


it('keeps the teaching tool library open when the active board changes', async () => {
 const first = { id: 1, type: 'share', payload: { mode: 'whiteboard' } };
 const second = { id: 2, type: 'share', payload: { mode: 'whiteboard' } };
 const w = mount(Board, { props: { boardId: 1, events: [first], host: true, teachingTools: true, save: vi.fn() } });
 mounted.push(w);
 await w.get('[aria-label="Teaching tools"]').trigger('click');
 expect(w.get('.canvas-inspector header').text()).toContain('Teaching tools');
 await w.setProps({ events: [first, second], boardId: 2 });
 expect(w.get('.canvas-inspector header').text()).toContain('Teaching tools');
 expect(w.get('.canvas-footer').text()).toContain('Page 2 of 2');
});

it('keeps ink visible until it is saved and finishes a shape at the pointer-up location', async () => {
 const first = { id: 1, type: 'share', payload: { mode: 'whiteboard' } };
 let finishSave;
 const save = vi.fn(() => new Promise(resolve => { finishSave = resolve; }));
 const w = mount(Board, { props: { boardId: 1, events: [first], teachingTools: true, host: true, save } });
 mounted.push(w);
 const layer = w.get('.ink-layer');
 vi.spyOn(layer.element, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1000, height: 700 });
 await w.get('[aria-label="Shapes"]').trigger('click');
 layer.element.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 20, clientY: 30 }));
 layer.element.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 90, clientY: 100 }));
 await flushPromises();
 const points = [[20,30],[90,30],[90,100],[20,100],[20,30]];
 expect(save.mock.calls[0][1].points).toEqual(points);
 expect(layer.get('polyline').attributes('points')).toBe('20,30 90,30 90,100 20,100 20,30');
 const drawing = { id: 2, type: 'drawing', payload: save.mock.calls[0][1] };
 await w.setProps({ events: [first, drawing] });
 finishSave({ artifact: drawing });
 await flushPromises();
 expect(layer.findAll('polyline')).toHaveLength(1);
});

it('keeps a full-height resize inside the board geometry limit', async () => {
 const events = [
  { id: 1, type: 'share', payload: { mode: 'whiteboard' } },
  { id: 2, type: 'board_prompt', payload: { shareId: 1, format: 'example', prompt: 'Text', x: 0, y: 0, width: 55, height: 94 } }
 ];
 const save = vi.fn().mockResolvedValue(true);
 const w = mount(Board, { props: { boardId: 1, events, teachingTools: true, host: true, save } });
 mounted.push(w);
 w.get('article strong').element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 }));
 await flushPromises();
 await w.get('[aria-label="Resize selected object"]').trigger('keydown', { key: 'ArrowDown' });
 expect(save.mock.calls[0][1]).toMatchObject({ y: 0, height: 94 });
});

it('saves a tool action when the board event comes from Vue reactive workspace state', async () => {
 const events = reactive([
  { id: 1, type: 'share', payload: { mode: 'whiteboard' } },
  { id: 2, type: 'board_prompt', payload: { shareId: 1, format: 'example', prompt: 'Counters', x: 5, y: 5, width: 42, height: 34, teachingTool: createInstance(ids.counters) } }
 ]);
 const save = vi.fn().mockResolvedValue(true);
 const w = mount(Board, { props: { boardId: 1, events, teachingTools: true, host: true, save } });
 mounted.push(w);
 await vi.waitFor(() => expect(w.find('[aria-label="Counter 1"]').exists()).toBe(true));
 await w.get('[aria-label="Counter 1"]').trigger('click');
 expect(save).toHaveBeenCalledWith('board_tool_action', {
  shareId: 1, targetId: 2, revision: 0, action: 'flip', piece: 0
 }, expect.any(String));
});

it('inserts an activity from the linked approved goal with its saved grade and mode', async () => {
 const events = [{id: 1, type: 'share', payload: {mode: 'whiteboard'}}];
 const learningContext = {tracks: [{
  subject: {id: 12, subject_label: 'Mathematics', school_grade: '5'},
  bundle: {goals: [{id: 18, title: 'Multiply fractions accurately', metadata_json: {
   teachingActivities: [{day: 'Tuesday', toolId: ids.fractions, mode: 'practice', instructionalGrade: 4}]
  }}]}
 }]};
 const save = vi.fn();
 const refreshLearningContext = vi.fn();
 const wrapper = mount(Board, {props: {boardId: 1, events, host: true, teachingTools: true, save, learningContext, refreshLearningContext}});
 mounted.push(wrapper);
 await wrapper.get('[aria-label="Teaching tools"]').trigger('click');
 await flushPromises();
 expect(refreshLearningContext).toHaveBeenCalledOnce();
 await wrapper.get('.planned-tools button').trigger('click');
 expect(save).toHaveBeenCalledWith('board_prompt', expect.objectContaining({
  goalId: 18, grade: '4', skill: 'Multiply fractions accurately', teachingTool: expect.objectContaining({toolId: ids.fractions, mode: 'practice'})
 }), expect.any(String));
});

it('shows the tutor’s object lock immediately and leaves geometry out of the lock write', async () => {
 const events = [
  {id: 1, type: 'share', payload: {mode: 'whiteboard'}},
  {id: 2, type: 'board_prompt', payload: {shareId: 1, format: 'example', prompt: 'Text', x: 8, y: 10, width: 65, height: 25}}
 ];
 let rejectSave;
 const save = vi.fn(() => new Promise((resolve, reject) => { rejectSave = reject; }));
 const wrapper = mount(Board, {props: {boardId: 1, events, host: true, teachingTools: true, save}});
 mounted.push(wrapper);
 wrapper.get('article').element.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, button: 2}));
 await wrapper.vm.$nextTick();
 await wrapper.get('[title="Lock object"]').trigger('click');
 expect(save).toHaveBeenCalledWith('board_move', {shareId: 1, targetId: 2, locked: true}, expect.any(String));
 expect(wrapper.get('[title="Unlock object"]').attributes('aria-pressed')).toBe('true');
 expect(wrapper.find('[aria-label="Resize selected object"]').exists()).toBe(false);
 rejectSave(new Error('Request failed'));
 await flushPromises();
 expect(wrapper.get('[title="Lock object"]').attributes('aria-pressed')).toBe('false');
 expect(wrapper.find('[aria-label="Resize selected object"]').exists()).toBe(true);
});

it('erases several of the learner’s strokes with one drag and leaves the tutor’s ink', async () => {
 const drawing = (id, actor) => ({
  id, actor, type: 'drawing', payload: {shareId: 1, points: [[0, 0], [100, 100]], color: '#123456'}
 });
 const events = [
  {id: 1, type: 'share', payload: {mode: 'whiteboard'}},
  {id: 2, type: 'board_lock', payload: {shareId: 1, locked: false}},
  drawing(3, 'learner'), drawing(4, 'tutor'), drawing(5, 'learner')
 ];
 const save = vi.fn();
 const wrapper = mount(Board, {props: {boardId: 1, actor: 'learner', events, teachingTools: true, save}});
 mounted.push(wrapper);
 const layer = wrapper.get('.ink-layer');
 const strokes = layer.findAll('[data-stroke-id]').map(stroke => stroke.element);
 const descriptor = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
 Object.defineProperty(document, 'elementsFromPoint', {
  configurable: true, value: x => x === 10 ? strokes.slice(0, 2) : x === 20 ? strokes.slice(1) : []
 });
 try {
  await wrapper.get('[aria-label="Eraser"]').trigger('click');
  layer.element.dispatchEvent(new PointerEvent('pointerdown', {pointerId: 1, clientX: 0, clientY: 30}));
  layer.element.dispatchEvent(new PointerEvent('pointermove', {pointerId: 1, clientX: 20, clientY: 30}));
  layer.element.dispatchEvent(new PointerEvent('pointerup', {pointerId: 1, clientX: 20, clientY: 30}));
  expect(save.mock.calls.map(([type, payload]) => [type, payload.targetId])).toEqual([
   ['board_visibility', 3], ['board_visibility', 5]
  ]);
 } finally {
  if (descriptor) Object.defineProperty(document, 'elementsFromPoint', descriptor);
  else delete document.elementsFromPoint;
 }
});

it('reads a new timer event immediately after an in-flight workspace refresh', async () => {
 let finishFirstRead;
 const workspaceRequest = vi.fn()
  .mockImplementationOnce(() => new Promise(resolve => { finishFirstRead = resolve; }))
  .mockResolvedValueOnce({actor:'student',artifacts:[{
    id:2,type:'board_tool_action',payload:{targetId:1,action:'start',state:{startedAt:1000}}
  }],nextCursor:2});
 const router = createRouter({history:createMemoryHistory(),routes:[]});
 const wrapper = mount(Studio, {
  props:{host:false,request:vi.fn().mockResolvedValue({materials:[]}),workspaceRequest},
  global:{plugins:[router]}
 });
 mounted.push(wrapper);
 await wrapper.vm.refresh();
 expect(workspaceRequest).toHaveBeenCalledTimes(1);
 finishFirstRead({actor:'student',artifacts:[],nextCursor:1});
 await flushPromises();
 expect(workspaceRequest).toHaveBeenLastCalledWith('?afterId=1');
 expect(wrapper.vm.events[0].payload.action).toBe('start');
});
