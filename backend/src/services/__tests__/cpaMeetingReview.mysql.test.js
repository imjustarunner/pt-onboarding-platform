import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {isolatedWorkflowMysql,recoveryMysqlEnabled} from './fixtures/isolatedWorkflowMysql.js';
import {SERVICE_CREDIT_POLICY_VERSION} from '../../utils/serviceCreditPolicy.js';
const fixture=vi.hoisted(()=>({reader:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>fixture.reader.execute(...args)}}));
vi.mock('../meetingClaimRate.service.js',()=>({meetingClaimHourlyRate:async()=>30}));
import {previewCpaCompensation} from '../meetingCompensationClaims.service.js';

describe.runIf(recoveryMysqlEnabled)('CPA preview with a read-only MySQL transaction',()=>{
 let schema;
 beforeAll(async()=>{
  schema=await isolatedWorkflowMysql('cpa_meeting_test');
  const tables={
    users:'id INT, role TEXT,credential TEXT,title TEXT,employment_type TEXT,preferred_name TEXT,first_name TEXT,last_name TEXT,email TEXT',
    provider_schedule_events:'id INT, agency_id INT,provider_id INT,kind TEXT,meeting_subtype TEXT,status TEXT,start_at DATETIME,end_at DATETIME,meeting_completed_at DATETIME,event_timezone TEXT',
    provider_schedule_event_attendees:'event_id INT,user_id INT',
    provider_schedule_event_attendance_segments:'id INT,event_id INT,user_id INT,started_at DATETIME,ended_at DATETIME',
    agency_meeting_attendance_rollups:'event_id INT,user_id INT,total_seconds INT',
    payroll_time_claims:'id INT,agency_id INT,user_id INT,claim_date DATE,status TEXT,claim_type TEXT,payload_json JSON',
    payroll_periods:'id INT,agency_id INT,period_start DATE,period_end DATE,status TEXT',
    tasks:'id INT,metadata JSON',signed_documents:'task_id INT,signed_pdf_path TEXT,audit_trail JSON',
    contract_generations:'id INT,task_id INT,agency_id INT,candidate_user_id INT,token_values_json JSON',
    payroll_salary_positions:'id INT,agency_id INT,user_id INT,effective_start DATE,effective_end DATE,salary_per_pay_period INT'
  };
  for(const [name,columns] of Object.entries(tables))await schema.db.query('CREATE TABLE '+name+' ('+columns+')');
  await schema.db.query("INSERT INTO users(id,role,credential,title) VALUES(1,'provider','LPC','Host'),(2,'provider','LPCC','Intern')");
  await schema.db.query("INSERT INTO provider_schedule_events VALUES(5,3,1,'HUDDLE','cpa','ACTIVE','2026-10-08 19:00','2026-10-08 20:00','2026-10-08 20:05','America/Denver')");
  await schema.db.query('INSERT INTO provider_schedule_event_attendees VALUES(5,2)');
  await schema.db.query('INSERT INTO agency_meeting_attendance_rollups VALUES(5,2,6318)');
  await schema.db.query("INSERT INTO provider_schedule_event_attendance_segments VALUES(1,5,2,'2026-10-08 19:00','2026-10-08 19:58:36'),(2,5,2,'2026-10-08 19:15','2026-10-08 19:30')");
  await schema.db.query("INSERT INTO tasks VALUES(1,JSON_OBJECT('employmentContract',true))");
  await schema.db.query("INSERT INTO signed_documents VALUES(1,'fixture.pdf',JSON_OBJECT('adminCountersign',JSON_OBJECT('signedAt','2026-09-30')))");
  await schema.db.execute('INSERT INTO contract_generations VALUES(1,1,3,2,?)',[JSON.stringify({effectiveDate:'2026-10-01',compensationPolicyVersion:SERVICE_CREDIT_POLICY_VERSION,employee:{userId:2,credential:'LPCC',title:'Clinician',employmentType:'part_time'}})]);
  await schema.db.query("INSERT INTO payroll_periods VALUES(1,3,'2026-10-01','2026-10-15','posted')");
  await schema.db.query("INSERT INTO payroll_time_claims VALUES(42,3,1,'2026-10-08','paid','meeting_training',JSON_OBJECT('source','manual','scheduleEventId',5))");
  fixture.reader=await schema.db.getConnection();
  await fixture.reader.query('START TRANSACTION READ ONLY');
 });
 afterAll(async()=>{if(fixture.reader){await fixture.reader.rollback();fixture.reader.release();}if(schema)await schema.close();});
 it('reconciles two devices, dated agreement, closed period and existing paid record without writing',async()=>{
  const result=await previewCpaCompensation(5,3);
  expect(result.ok,result.error).toBe(true);
  expect(result.results.find(r=>r.userId===2)).toMatchObject({minutes:58.6,effectiveOn:'2026-10-01',classification:'LPCC',error:'closed_period'});
  expect(result.results.find(r=>r.userId===1)).toMatchObject({claimId:42,error:'existing_paid_claim'});
  expect((await fixture.reader.query('SELECT COUNT(*) n FROM payroll_time_claims'))[0][0].n).toBe(1);
  expect((await previewCpaCompensation(5,7)).results).toEqual([]);
 });
});
