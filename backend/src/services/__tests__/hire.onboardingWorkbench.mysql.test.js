// Real MySQL syntax/transaction checks against connection-local TEMPORARY tables.
// No production application rows are read or written by these tests.
import{beforeAll,beforeEach,afterAll,describe,it,expect,vi}from'vitest';import fs from'node:fs';import dotenv from'dotenv';import mysql from'mysql2/promise';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
// The native fixtures use QA companies with no guide sources. Exercise the
// real training-review SQL without importing private production guide assets.
vi.mock('../companyDocumentLearning.service.js',()=>({
 availableTrainingDefinitions:async()=>[],
 documentTrainingCourse:()=>{throw Error('QA companies have no guide sources.');}
}));
import{assertIsolatedMysqlPort}from'./fixtures/isolatedMysqlPort.mjs';
import{onboardingWorkbench,onboardingCollection,createOnboardingCollection,saveStandardPacket,candidateOnboardingReadiness}from'../onboardingWorkbench.service.js';
const isolatedCi=process.env.CI==='true'&&!!process.env.HIRING_ONBOARDING_TEST_MYSQL_PORT;
const socket=process.env.HIRING_ONBOARDING_TEST_MYSQL_SOCKET;
const enabled=isolatedCi||!!socket||!!process.env.HIRING_ONBOARDING_MYSQL_ENV_FILE;let connection,d,admin,owned=false;
const ciSchema=`hiring_onboarding_ci_${process.pid}_${Date.now()}`;
const input={actorUserId:3,agencyId:2,companyId:2};
describe.skipIf(!enabled)('onboarding workbench on MySQL temporary fixtures',()=>{
 beforeAll(async()=>{
  if(isolatedCi||socket){
   if(socket&&!/^\/private\/tmp\/hiring-onboarding-test\.[^/]+\/mysql\.sock$/.test(socket))throw Error('Use a disposable local hiring onboarding test socket.');
   const ciPort=Number(process.env.HIRING_ONBOARDING_TEST_MYSQL_PORT);if(isolatedCi)assertIsolatedMysqlPort({host:'127.0.0.1',port:ciPort,legacyPorts:[33316]});
   const options=socket?{socketPath:socket,user:'root',password:'',charset:'utf8mb4_unicode_ci'}:{host:'127.0.0.1',port:ciPort,user:'root',password:'',charset:'utf8mb4_unicode_ci'};
   admin=await mysql.createConnection(options);const[[version]]=await admin.query('SELECT VERSION() AS version');if(isolatedCi)expect(version.version).toMatch(/^8\.0\./);
   await admin.query(`CREATE DATABASE ${ciSchema} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);owned=true;
   connection=await mysql.createConnection({...options,database:ciSchema});
  }else{
   const env=dotenv.parse(fs.readFileSync(process.env.HIRING_ONBOARDING_MYSQL_ENV_FILE));connection=await mysql.createConnection({host:'127.0.0.1',port:Number(process.env.HIRING_ONBOARDING_MYSQL_PORT||3340),user:env.DB_USER,password:env.DB_PASSWORD,database:env.DB_NAME,charset:'utf8mb4_unicode_ci'});
  }
  const definitions={agencies:'id INT PRIMARY KEY,name TEXT,slug TEXT,prehire_settings JSON',users:'id INT PRIMARY KEY,first_name TEXT,last_name TEXT,role VARCHAR(40),status VARCHAR(40),is_active INT,is_archived INT,is_assistant_account INT,has_supervisor_privileges INT,work_email TEXT',user_agencies:'user_id INT,agency_id INT,agency_role VARCHAR(40),is_active INT',user_agency_access_profiles:'user_id INT,agency_id INT,effective_role VARCHAR(40),effective_permissions JSON',document_templates:'id INT PRIMARY KEY,name TEXT,description TEXT,agency_id INT,organization_id INT,is_user_specific INT,user_id INT,is_active INT,is_archived INT,document_type VARCHAR(40),document_stage VARCHAR(40),document_action_type VARCHAR(40),lifecycle_item_key VARCHAR(100),template_type VARCHAR(20),file_path TEXT,field_definitions JSON,html_content TEXT,version INT,updated_at TIMESTAMP',onboarding_packages:'id INT PRIMARY KEY AUTO_INCREMENT,name VARCHAR(255),description TEXT,agency_id INT,package_type VARCHAR(40),is_active INT,lifecycle_item_keys JSON,created_by_user_id INT',onboarding_package_documents:'package_id INT,document_template_id INT,order_index INT,action_type VARCHAR(40)',onboarding_package_modules:'package_id INT,module_id INT,order_index INT',onboarding_package_training_focuses:'package_id INT,track_id INT,order_index INT',modules:'id INT PRIMARY KEY,title TEXT,description TEXT,agency_id INT,publish_status VARCHAR(30),is_active INT,is_archived INT,updated_at TIMESTAMP,track_id INT,order_index INT',module_content:'id INT,module_id INT,title TEXT,content_type VARCHAR(30),content_data JSON,order_index INT',training_tracks:'id INT PRIMARY KEY,name TEXT,description TEXT,agency_id INT,is_active INT,is_archived INT',track_modules:'track_id INT,module_id INT,order_index INT',onboarding_package_checklist_items:'package_id INT,checklist_item_id INT,order_index INT',custom_checklist_items:'id INT,agency_id INT,item_label TEXT',onboarding_package_intake_links:'id INT,package_id INT,intake_link_id INT,order_index INT',user_activity_log:'id INT AUTO_INCREMENT PRIMARY KEY,action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON',tasks:'id INT PRIMARY KEY,status VARCHAR(40),description TEXT'};
  for(const[table,columns]of Object.entries(definitions))await connection.execute(`CREATE TEMPORARY TABLE ${table}(${columns})`);
  // Use the real online-form migration instead of inventing an agency_id column.
  const intakeDdl=fs.readFileSync(new URL('../../../../database/migrations/342_intake_links_and_submissions.sql',import.meta.url),'utf8').split(';')[0]
   .replace('CREATE TABLE IF NOT EXISTS intake_links','CREATE TEMPORARY TABLE intake_links')
   .replace(/^\s*FOREIGN KEY[^\n]*\n/gm,'').replace(/,\s*\)\s*$/, '\n)');
  await connection.execute(intakeDdl);
  const adapter={execute:(...args)=>connection.execute(...args),getConnection:async()=>({...adapter,beginTransaction:()=>connection.beginTransaction(),commit:()=>connection.commit(),rollback:()=>connection.rollback(),release:()=>{}})};
  d={db:adapter,companies:async()=>[{id:2}],guideCatalog:async()=>({courses:[]})};
 });
 beforeEach(async()=>{for(const table of ['agencies','users','user_agencies','user_agency_access_profiles','document_templates','onboarding_packages','onboarding_package_documents','onboarding_package_modules','onboarding_package_training_focuses','modules','module_content','training_tracks','track_modules','onboarding_package_checklist_items','custom_checklist_items','onboarding_package_intake_links','intake_links','user_activity_log','tasks'])await connection.execute('DELETE FROM '+table);
 await connection.execute("INSERT INTO agencies VALUES(2,'QA company','packet-qa',JSON_OBJECT('standard_onboarding_document_ids',JSON_ARRAY(7),'onboarding_training_review_required',TRUE)),(6,'Other QA','other-qa',JSON_OBJECT())");
 await connection.execute("INSERT INTO users(id,first_name,last_name,role,status,is_active,is_archived,is_assistant_account,has_supervisor_privileges,work_email) VALUES(3,'QA','Recruiter','staff','ACTIVE_EMPLOYEE',1,0,0,0,'qa-recruiter@example.com'),(9,'QA','Hire','staff','PREHIRE_REVIEW',1,0,0,0,'qa-hire@example.com')");
 await connection.execute("INSERT INTO user_agencies VALUES(3,2,'staff',1),(9,2,'staff',1)");
 await connection.execute("INSERT INTO document_templates(id,name,description,agency_id,organization_id,is_user_specific,is_active,is_archived,document_type,document_stage,document_action_type,lifecycle_item_key,template_type,file_path,field_definitions,version,updated_at) VALUES(7,'Packet notice','QA blank notice',2,NULL,0,1,0,'administrative','onboarding','review','qa_notice','pdf','templates/qa-blank.pdf',JSON_ARRAY(),1,'2026-12-01 12:00:00')");
 await connection.execute("INSERT INTO onboarding_packages(id,name,description,agency_id,package_type,is_active,created_by_user_id) VALUES(20,'Existing packet','QA fixture',2,'onboarding',1,3),(50,'Other private packet','Other company fixture',6,'onboarding',1,3)");
 await connection.execute("INSERT INTO onboarding_package_documents VALUES(20,7,0,'review')");await connection.execute("INSERT INTO tasks VALUES(77,'completed','Immutable existing completion')");
 });
 afterAll(async()=>{await connection?.end();if(admin){if(owned)await admin.query(`DROP DATABASE ${ciSchema}`);await admin.end();}});
 it('lists company-scoped forms, real review actions and held sources without returning credentials',async()=>{const result=await onboardingWorkbench(input,d);expect(result.standardDocuments).toMatchObject([{id:7,action:'review'}]);expect(result.templates.map(t=>t.id)).toEqual([7]);expect(result.packages.map(p=>p.id)).toEqual([20]);expect(JSON.stringify(result)).not.toContain('password');const packet=await onboardingCollection({...input,packageId:20},d);expect(packet.documents[0].action_type).toBe('review');expect(packet.revision).toHaveLength(64);});
 it('creates and edits future packet contents transactionally while preserving completed tasks and legacy checklists',async()=>{await connection.execute("INSERT INTO custom_checklist_items VALUES(4,2,'Meet People Operations')");await connection.execute('INSERT INTO onboarding_package_checklist_items VALUES(20,4,0)');let old=await onboardingCollection({...input,packageId:20},d);await createOnboardingCollection({...input,packageId:20,revision:old.revision,name:'Reviewed packet',documentIds:[7],training:{}},d);expect((await onboardingCollection({...input,packageId:20},d)).checklistItems).toEqual([{checklist_item_id:4,item_label:'Meet People Operations'}]);const[[task]]=await connection.execute('SELECT * FROM tasks WHERE id=77');expect(task).toMatchObject({status:'completed',description:'Immutable existing completion'});const created=await createOnboardingCollection({...input,name:'Forms only',documentIds:[7],training:{}},d);expect(created.id).toBeGreaterThan(50);});
 it('rejects stale standard-document edits and a foreign packet without changing either company',async()=>{const library=await onboardingWorkbench(input,d);await saveStandardPacket({...input,revision:library.standardsRevision,documentIds:[]},d);await expect(saveStandardPacket({...input,revision:library.standardsRevision,documentIds:[7]},d)).rejects.toMatchObject({status:409});await expect(createOnboardingCollection({...input,packageId:50,revision:'unknown',name:'Wrong scope',documentIds:[7]},d)).rejects.toMatchObject({status:404});const[[other]]=await connection.execute('SELECT name FROM onboarding_packages WHERE id=50');expect(other.name).toBe('Other private packet');});
 it('rejects a stale role-packet edit before removing any saved contents',async()=>{await expect(createOnboardingCollection({...input,packageId:20,revision:'old',name:'Changed',documentIds:[7]},d)).rejects.toMatchObject({status:409});expect((await onboardingCollection({...input,packageId:20},d)).name).toBe('Existing packet');});
 it('blocks broken or cross-company linked content instead of exposing its title',async()=>{await connection.execute("INSERT INTO modules(id,title,agency_id,is_active,is_archived,publish_status) VALUES(99,'Private foreign module',6,1,0,'published')");await connection.execute('INSERT INTO onboarding_package_modules VALUES(20,99,0)');await expect(onboardingCollection({...input,packageId:20},d)).rejects.toMatchObject({status:409});});
 it('allows hiring-scoped account readiness without lifecycle credentials and rejects guardian targets',async()=>{expect(await candidateOnboardingReadiness({...input,userId:9},d)).toEqual({workspaceEmail:'qa-hire@example.com',workUsernameReady:true,guideSetup:{courses:[]}});await connection.execute("UPDATE users SET role='guardian' WHERE id=9");await expect(candidateOnboardingReadiness({...input,userId:9},d)).rejects.toMatchObject({status:404});});
 it('loads the reported NLU agency 6 / packet 8 with only its own prepared documents',async()=>{
  await connection.execute("INSERT INTO onboarding_packages(id,name,agency_id,package_type,is_active,created_by_user_id) VALUES(8,'NLU standard employee packet',6,'onboarding',1,3)");
  await connection.execute("INSERT INTO document_templates(id,name,agency_id,is_user_specific,is_active,is_archived,document_type,document_stage,document_action_type,template_type,file_path,field_definitions) VALUES(214,'NLU employee notice',6,0,1,0,'administrative','onboarding','review','pdf','templates/qa-blank.pdf',JSON_ARRAY())");
  await connection.execute("INSERT INTO onboarding_package_documents VALUES(8,214,0,'review')");
  const packet=await onboardingCollection({...input,agencyId:6,companyId:6,packageId:8},{...d,companies:async()=>[{id:6}]});expect(packet.id).toBe(8);expect(packet.documents.map(doc=>doc.document_template_id)).toEqual([214]);expect(packet.intakeLinks).toEqual([]);
 });
 it('loads same-company agency-scoped online forms with the actual organization_id ownership column',async()=>{
  await connection.execute("INSERT INTO intake_links(id,public_key,organization_id,scope_type,title,is_active) VALUES(40,'qa-form-40',2,'agency','Employee details',1)");await connection.execute('INSERT INTO onboarding_package_intake_links VALUES(1,20,40,0)');
  const packet=await onboardingCollection({...input,packageId:20},d);expect(packet.intakeLinks).toEqual([{intake_link_id:40,title:'Employee details'}]);
 });
 it.each([{owner:6,scope:'agency',active:1},{owner:2,scope:'school',active:1},{owner:2,scope:'program',active:1},{owner:2,scope:'agency',active:0},{owner:null,scope:'agency',active:1}])('rejects restricted linked forms without exposing their titles: %j',async({owner,scope,active})=>{
  await connection.execute("INSERT INTO intake_links(id,public_key,organization_id,scope_type,title,is_active) VALUES(40,'qa-form-40',?,?,?,?)",[owner,scope,'Restricted form title',active]);await connection.execute('INSERT INTO onboarding_package_intake_links VALUES(1,20,40,0)');
  await expect(onboardingCollection({...input,packageId:20},d)).rejects.toMatchObject({status:409});
 });
 it('keeps personnel templates out of both approved and held-source libraries',async()=>{
  await connection.execute("INSERT INTO document_templates(id,name,agency_id,organization_id,is_user_specific,user_id,is_active,is_archived,document_stage) VALUES (8,'Generic held notice',2,NULL,0,NULL,0,0,'onboarding'),(9,'Private held source',2,NULL,0,9,0,0,'onboarding'),(10,'Private active source',2,NULL,0,9,1,0,'onboarding')");
  const result=await onboardingWorkbench(input,d);expect(result.heldDocuments.map(doc=>doc.id)).toEqual([8]);expect(result.templates.map(doc=>doc.id)).toEqual([7]);
 });
});
