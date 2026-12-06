import {expect,it} from 'vitest';
import {treatmentPlanGoalHistory} from '../treatmentPlanGoalHistory.service.js';
import {treatmentGoalIdentity} from '../../../../frontend/src/utils/treatmentGoalIdentity.js';
const goal=(id,text='Improve coping from 4 to 8',objective='Use coping skills from 4 to 8')=>({id,goal_text:text,objectives:[{id:id+1,objective_text:objective,scale_start:4,scale_target:8,scale_direction:'increase'}]});
const plan=(id,goals)=>({id,agency_id:2,client_id:5,created_by_user_id:9,title:`Plan ${id}`,effective_date:`2026-12-0${id}`,created_at:`2026-12-0${id}T12:00:00Z`,goals});
it('continues clinical identities through scale edits and keeps every plan version and observer series',()=>{
 const plans=[plan(1,[goal(10)]),plan(2,[goal(20,'Improve coping from 6 to 9','Use coping skills from 6 to 9')])];
 const ratings=[{id:1,objective_id:11,rater_kind:'clinician',rated_by_user_id:9,scale_value:6,scale_target_at_rating:8,date_of_service:'2026-12-01'},
  {id:2,objective_id:21,rater_kind:'client',scale_value:5},
  {id:3,objective_id:21,rater_kind:'other',rater_label:'guardian:7',scale_value:4},
  {id:4,objective_id:21,rater_kind:'other',rater_label:'guardian:99',scale_value:1,notes:'private'}];
 const result=treatmentPlanGoalHistory(plans,ratings,7);
 expect(result).toHaveLength(1);expect(result[0]).toMatchObject({id:'goal-10',startedOn:'2026-12-01',endedOn:null});
 expect(result[0].objectives).toHaveLength(1);expect(result[0].objectives[0].versions).toHaveLength(2);
 expect(result[0].objectives[0].ratings.map(r=>r.raterKind)).toEqual(['client','guardian','clinician']);
 expect(JSON.stringify(result)).not.toContain('private');expect(JSON.stringify(result)).not.toContain('guardian:99');
 expect(result[0].objectives[0].ratings.find(r=>r.id===1).target).toBe(8);
});
it('records removal and starts a new identity when clinical text changes or work returns after a gap',()=>{
 const result=treatmentPlanGoalHistory([plan(1,[goal(10)]),plan(2,[goal(20,'Develop social skills')]),plan(3,[goal(30)])]);
 expect(result.map(g=>g.id)).toEqual(['goal-10','goal-20','goal-30']);
 expect(result[0]).toMatchObject({endedOn:'2026-12-02',status:'removed'});expect(result[0].objectives[0].endedOn).toBe('2026-12-02');
});
it('keeps substantive numbers and separates provider care streams',()=>{
 expect(treatmentGoalIdentity('Practice 3 times weekly')).not.toBe(treatmentGoalIdentity('Practice 5 times weekly'));
 const result=treatmentPlanGoalHistory([plan(1,[goal(10)]),{...plan(2,[goal(20)]),created_by_user_id:90}]);expect(result).toHaveLength(2);
});
it('marks target achievement from clinician evidence, preserves it, and starts replacement work separately',()=>{
 const first=plan(1,[goal(10)]),second=plan(2,[goal(20,'Maintain independent coping')]);
 const observations=[{id:1,objective_id:11,rater_kind:'client',scale_value:9}, {id:2,objective_id:11,rater_kind:'clinician',scale_value:8,date_of_service:'2026-12-01'}];
 expect(treatmentPlanGoalHistory([first],[observations[0]])[0].status).toBe('active');
 const result=treatmentPlanGoalHistory([first,second],observations);expect(result[0].status).toBe('achieved');expect(result[0].objectives[0].status).toBe('achieved');
 expect(result[1].status).toBe('active');
});
it('preserves an achieved identity through an unrelated plan update or a target-only edit',()=>{
 const first=plan(1,[goal(10)]),second=plan(2,[goal(20,'Improve coping from 6 to 9','Use coping skills from 6 to 9')]);
 const result=treatmentPlanGoalHistory([first,second],[{id:1,objective_id:11,rater_kind:'clinician',scale_value:8,date_of_service:'2026-12-01'}]);
 expect(result).toHaveLength(1);expect(result[0]).toMatchObject({id:'goal-10',status:'achieved',achievedOn:'2026-12-01'});expect(result[0].objectives).toHaveLength(1);
});
it('dates achievement from the first target-reaching observation rather than the latest entry or rating creation time',()=>{
 const result=treatmentPlanGoalHistory([plan(1,[goal(10)])],[{id:2,objective_id:11,rater_kind:'clinician',scale_value:9,date_of_service:'2026-12-05'},
  {id:1,objective_id:11,rater_kind:'clinician',scale_value:8,date_of_service:'2026-12-02',rated_at:'2026-12-06'}]);
 expect(result[0].achievedOn).toBe('2026-12-02');
});
