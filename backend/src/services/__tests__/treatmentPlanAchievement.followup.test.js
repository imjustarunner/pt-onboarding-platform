import {it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {syncTreatmentPlanAchievementTasks} from '../treatmentPlanAchievement.service.js';
const original={id:11,objective_text:'Practice a coping skill',goal_text:'Improve functioning',scale_start:4,scale_target:8,scale_direction:'increase',measurement_method:'Self report',created_by_user_id:12};
async function sync(replacement,status='pending'){
 const metadata={agencyId:2,clientId:7,treatmentPlanId:10,goalId:4,objectiveId:11};
 const database={execute:vi.fn(async sql=>sql.startsWith('SELECT')?[[{id:81,status,metadata}]]:[{affectedRows:1}])};
 const clinical={execute:vi.fn().mockResolvedValueOnce([[original]]).mockResolvedValueOnce([replacement])};
 await syncTreatmentPlanAchievementTasks(12,{database,clinical});return database;
}
it('keeps an achieved-objective task open when no approved replacement exists',async()=>{
 const db=await sync([]);expect(db.execute).toHaveBeenCalledTimes(1);
});
it('does not complete the task merely because another part of the plan was revised',async()=>{
 const db=await sync([{...original,id:21}]);expect(db.execute).toHaveBeenCalledTimes(1);
});
it('closes the task when the approved replacement changes that achieved objective',async()=>{
 const db=await sync([{...original,id:21,objective_text:'Practice a broader coping routine'}]);expect(db.execute.mock.calls[1][1]).toEqual(['completed','completed',81]);
});
it('restores a prematurely completed task when its achieved objective remains unchanged',async()=>{
 const db=await sync([{...original,id:21}],'completed');expect(db.execute.mock.calls[1][1]).toEqual(['pending','pending',81]);
});

it.each([['scale_start',5],['scale_target',9],['scale_direction','decrease'],['measurement_method','Observed performance']])('closes the follow-up after an approved replacement changes %s',async(field,value)=>{
 const db=await sync([{...original,id:21,[field]:value}]);expect(db.execute.mock.calls[1][1]).toEqual(['completed','completed',81]);
});
it('keeps the follow-up open when only the latest rating changes',async()=>{
 const db=await sync([{...original,id:21,scale_current:8}]);expect(db.execute).toHaveBeenCalledTimes(1);
});
