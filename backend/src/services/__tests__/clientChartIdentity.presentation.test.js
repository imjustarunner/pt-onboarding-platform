import { expect,it,vi } from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import database from '../../config/database.js';
import {attachCaseloadIdentities} from '../clientChartIdentity.service.js';
it('attaches reviewed identity to guardian-safe rows only and never adds an unrequested chart',async()=>{
 database.execute.mockResolvedValue([[{client_id:1,identity_id:'reviewed'},{client_id:2,identity_id:'reviewed'},{client_id:3,identity_id:'reviewed'}]]);
 const profiles=[{client_id:1,no_view:true},{client_id:2,no_view:false}];
 const result=await attachCaseloadIdentities(profiles,{idKey:'client_id'});
 expect(result).toEqual([{client_id:1,no_view:true,caseload_identity:'reviewed'},{client_id:2,no_view:false,caseload_identity:'reviewed'}]);
 expect(database.execute.mock.calls[0][1]).toEqual([1,2]);expect(result).toHaveLength(2);
});
it('does not group unreviewed namesakes or alter the original chart IDs',async()=>{
 database.execute.mockResolvedValue([[]]);const profiles=[{id:5,full_name:'QA Child'},{id:6,full_name:'QA Child'}];
 expect(await attachCaseloadIdentities(profiles)).toEqual(profiles);
});
