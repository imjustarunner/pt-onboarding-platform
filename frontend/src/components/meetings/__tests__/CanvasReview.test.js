import {mount,flushPromises} from '@vue/test-utils';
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
 for(let i=0;i<10;i++){await btn(w,'Unit').trigger('click');await flushPromises();}
 expect(state.blocks).toHaveLength(10);expect(state.blocks.every(b=>b.value===1&&b.x>=75)).toBe(true);
 expect(btn(w,'Trade ten').element.disabled).toBe(false);
 await btn(w,'Trade ten').trigger('click');await flushPromises();
 expect(state.blocks).toHaveLength(1);expect(state.blocks[0].value).toBe(10);expect(w.get('output').text()).toBe('Total 10');
 for(let i=0;i<9;i++){await btn(w,'Rod').trigger('click');await flushPromises();}
 await btn(w,'Trade ten').trigger('click');await flushPromises();
 expect(state.blocks).toHaveLength(1);expect(state.blocks[0].value).toBe(100);expect(w.get('output').text()).toBe('Total 100');
});
it('filters existing tools by high-school course and nested skill without inventing approved activities',async()=>{
 const w=mount(ToolPicker,{props:{grade:11,actionLabel:'Insert'}});mounted.push(w);
 await btn(w,'All tools').trigger('click');
 const course=w.findAll('select').find(s=>s.element.parentElement.textContent.startsWith('Course'));
 await course.setValue('Geometry');
 expect(w.findAll('.results strong').map(e=>e.text())).toEqual(expect.arrayContaining(['Geoboard','Number line']));
 expect(w.findAll('.results strong').map(e=>e.text())).not.toContain('Sound boxes');
 await btn(w,'Phonemic awareness').trigger('click');
 expect(w.findAll('.results strong').map(e=>e.text())).toEqual(['Sound boxes']);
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
