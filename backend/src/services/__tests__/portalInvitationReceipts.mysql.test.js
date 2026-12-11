import {beforeAll,afterAll,describe,expect,it,vi} from 'vitest';
import {isolatedWorkflowMysql,recoveryMysqlEnabled} from './fixtures/isolatedWorkflowMysql.js';
vi.mock('../../config/database.js',()=>({default:{}}));
import {guardianAccountStatuses} from '../guardianAccountStatus.service.js';
describe.runIf(recoveryMysqlEnabled)('invitation receipts on an isolated database',()=>{
 let schema;
 beforeAll(async()=>{
  schema=await isolatedWorkflowMysql('portal_invite_test');
  const tables={clients:'id INT,agency_id INT',users:'id INT,email TEXT,password_hash TEXT,temporary_password_hash TEXT',
    client_guardians:'client_id INT,guardian_user_id INT,permissions_json JSON,relationship_type VARCHAR(20)',
    co_guardian_invites:'id INT,status TEXT,expires_at DATETIME,agency_id INT,accepted_user_id INT,invited_email TEXT',
    co_guardian_invite_clients:'invite_id INT,client_id INT',co_guardian_invite_deliveries:'id INT,invite_id INT,recipient_email TEXT,delivery_status TEXT,created_at DATETIME',
    user_communications:'id INT,agency_id INT,client_id INT,user_id INT,channel TEXT,recipient_address TEXT,template_type TEXT,delivery_status TEXT,generated_at DATETIME,sent_at DATETIME,metadata JSON'};
  for(const [name,columns] of Object.entries(tables))await schema.db.query('CREATE TABLE '+name+' ('+columns+')');
  await schema.db.query('INSERT INTO clients VALUES(5,2),(6,7)');
  await schema.db.query("INSERT INTO users VALUES(21,'fixture@example.invalid',NULL,NULL),(22,'fixture@example.invalid',NULL,NULL)");
  await schema.db.query("INSERT INTO client_guardians VALUES(5,21,'{}','self'),(5,22,JSON_OBJECT('coGuardianInviteId',4),'guardian')");
  await schema.db.query("INSERT INTO co_guardian_invites VALUES(4,'pending','2026-01-01',2,NULL,'fixture@example.invalid')");
  await schema.db.query('INSERT INTO co_guardian_invite_clients VALUES(4,5)');
  await schema.db.query("INSERT INTO co_guardian_invite_deliveries VALUES(7,4,'fixture@example.invalid','failed','2026-12-11')");
  for(const [id,agency,client,uid,template,status] of [[1,2,5,21,'hub_portal_invite','sent'],[2,2,5,21,'portal_migration_invite','pending'],[3,7,6,21,'hub_portal_invite','sent'],[4,2,5,21,'client_update','delivered']]){
    await schema.db.execute("INSERT INTO user_communications VALUES(?,?,?,?,'email','fixture@example.invalid',?,?,DATE_ADD('2026-12-01',INTERVAL ? DAY),NULL,'{}')",[id,agency,client,uid,template,status,id]);
  }
 });
 afterAll(async()=>{if(schema)await schema.close();});
 it('keeps the newest self setup attempt, guardian enrollment, other practice and assessment notice distinct',async()=>{
  const [self,guardian]=await guardianAccountStatuses({clientId:5,guardians:[{guardian_user_id:21},{guardian_user_id:22}],db:schema.db});
  expect(self.invitation_receipt.status).toBe('pending');
  expect(self.enrollment_status).toBeNull();
  expect(guardian).toMatchObject({invitation_receipt:{status:'failed'},enrollment_status:'expired'});
 });
});
