import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import History from '../GuardianGoalHistory.vue';
it('retains historical goals, separates observer histories, and opens their associated plan',async()=>{
 const w=mount(History,{props:{history:[{id:'goal-1',goalText:'Coping',status:'achieved',startedOn:'2026-12-01',endedOn:'2026-12-06',versions:[{planId:3,title:'December plan'}],objectives:[{id:'objective-1',objectiveText:'Use coping',ratings:[{id:1,series:'clinician-9',raterKind:'clinician',scaleValue:8,target:8,planId:3,dateOfService:'2026-12-04'},{id:2,series:'client-5',raterKind:'client',scaleValue:6,target:8,planId:3},{id:3,series:'guardian-own',raterKind:'guardian',scaleValue:7,target:8,planId:3}]}]}],plans:[{id:3,title:'December plan',effectiveDate:'2026-12-01',goals:[{id:1,goalText:'Original signed goal',objectives:[]}]}]}});
 expect(w.text()).toContain('achieved');expect(w.findAll('details')).toHaveLength(3);expect(w.text()).toContain('Client ratings');expect(w.text()).toContain('Your guardian ratings');
 await w.get('a').trigger('click');expect(w.get('[aria-label="Associated plan version"]').text()).toContain('Original signed goal');
});
