import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {enrollmentStatusFromFacts,reconcileClientEnrollmentStatus} from '../clientEnrollmentStatus.service.js';

it.each([
 [{status_key:'received',has_provider:1},'ready_to_schedule'],
 [{status_key:'prospective',has_provider:1,has_appointment:1},'scheduled'],
 [{status_key:'scheduled',has_provider:1,has_completed_care:1},'current'],
 [{status_key:'received',import_complete:1},'current'],
 [{status_key:'received',is_school:1,has_provider:1},'in_process'],
 [{status_key:'in_process',is_school:1,has_provider:1,intake_complete:1},'needs_day_assignment'],
 [{status_key:'needs_day_assignment',is_school:1,has_provider:1,intake_complete:1,has_day:1},'ready_to_schedule'],
 [{status_key:'ready_to_schedule',is_school:1,has_appointment:1},'scheduled'],
 [{status_key:'received',is_school:1,import_complete:1},'being_seen'],
 [{status_key:'current',is_school:1,has_provider:1},null],
 [{status_key:'scheduled',has_provider:1,has_appointment:0},'ready_to_schedule'],
 [{status_key:'ready_to_schedule',has_provider:0},'received']
])('advances from verified enrollment facts %j', (facts,expected)=>expect(enrollmentStatusFromFacts(facts)).toBe(expected));

it.each(['inactive','archived','terminated','waitlist','pending_corrections','not_returning','confirmation_pending'])('preserves a deliberate %s disposition',status_key=>{
 expect(enrollmentStatusFromFacts({status_key,has_provider:1,has_appointment:1,has_completed_care:1})).toBeNull();
});

it('writes one transition and history entry, then safely reuses the reconciled result',async()=>{
 let chart={id:5,agency_id:2,status:'PACKET',status_key:'received',client_status_id:10,has_provider:1};
 const db={execute:vi.fn(async(sql,args)=>{
  if(sql.includes('SELECT c.*'))return [[chart]];
  if(sql.startsWith('SELECT id FROM client_statuses'))return [[{id:11}]];
  if(sql.startsWith('UPDATE clients'))chart={...chart,status:'ACTIVE',status_key:'ready_to_schedule',client_status_id:args[0]};
  return [{affectedRows:1}];
 })};
 const clinical={execute:vi.fn(async()=>[[{has_completed_care:0}]])};
 expect(await reconcileClientEnrollmentStatus({clientId:5,agencyId:2,actorUserId:7},db,clinical)).toEqual({changed:true,statusKey:'ready_to_schedule'});
 expect(await reconcileClientEnrollmentStatus({clientId:5,agencyId:2,actorUserId:7},db,clinical)).toEqual({changed:false,statusKey:'ready_to_schedule'});
 const history=db.execute.mock.calls.filter(([sql])=>sql.includes('INSERT INTO client_status_history'));
 expect(history).toHaveLength(1);expect(history[0][1].slice(0,4)).toEqual([5,7,'10','11']);
});

it('leaves a chart outside the requested agency untouched',async()=>{
 const db={execute:vi.fn(async()=>[[]])},clinical={execute:vi.fn()};
 expect(await reconcileClientEnrollmentStatus({clientId:5,agencyId:6},db,clinical)).toEqual({changed:false});
 expect(clinical.execute).not.toHaveBeenCalled();
});
