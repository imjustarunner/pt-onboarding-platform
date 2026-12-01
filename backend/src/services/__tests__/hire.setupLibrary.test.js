import { DatabaseSync } from 'node:sqlite';
import { beforeEach,afterEach,expect,it,vi } from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../hiringWorkspace.service.js',()=>({hiringWorkspaceCompanies:vi.fn()}));
import { loadHiringSetupLibrary,loadHiringSetupCollection } from '../hiringSetupLibrary.service.js';
let sqlite,db;
const input={actorUserId:3,agencyId:2};
const companies=vi.fn(async()=>[{id:2}]);
beforeEach(()=>{
  companies.mockResolvedValue([{id:2}]);sqlite=new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE onboarding_packages(id INT,name TEXT,description TEXT,agency_id INT,package_type TEXT,is_active INT,lifecycle_item_keys TEXT);
    CREATE TABLE document_templates(id INT,name TEXT,description TEXT,agency_id INT,organization_id INT,is_user_specific INT,is_active INT,is_archived INT,
      document_type TEXT,document_stage TEXT,document_action_type TEXT,lifecycle_item_key TEXT,template_type TEXT);
    CREATE TABLE onboarding_package_documents(package_id INT,document_template_id INT,order_index INT,action_type TEXT);
    CREATE TABLE users(id INT,first_name TEXT,last_name TEXT,role TEXT,status TEXT,is_active INT,is_archived INT,is_assistant_account INT,has_supervisor_privileges INT,email TEXT);
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT,agency_role TEXT);
    CREATE TABLE user_agency_access_profiles(user_id INT,agency_id INT,effective_role TEXT,effective_permissions TEXT);
    INSERT INTO onboarding_packages VALUES(8,'Prehire QA',NULL,2,'pre_hire',1,NULL),(9,'PRIVATE',NULL,6,'pre_hire',1,NULL),(10,'Closed',NULL,2,'pre_hire',0,NULL);
    INSERT INTO document_templates VALUES(20,'QA release',NULL,2,NULL,0,1,0,'authorization','pre_hire','signature',NULL,'pdf'),
      (21,'PRIVATE employee form',NULL,2,NULL,1,1,0,'agreement','pre_hire','signature',NULL,'pdf'),
      (22,'PRIVATE other company',NULL,6,NULL,0,1,0,'agreement','pre_hire','signature',NULL,'pdf'),
      (23,'PRIVATE clinical template',NULL,2,NULL,0,1,0,'consent',NULL,'signature',NULL,'pdf'),
      (24,'PRIVATE school template',NULL,2,451,0,1,0,'administrative','pre_hire','signature',NULL,'pdf');
    INSERT INTO onboarding_package_documents VALUES(8,20,1,NULL);
    INSERT INTO users VALUES(50,'QA','Supervisor','provider','ACTIVE_EMPLOYEE',1,0,0,1,'PRIVATE_EMAIL'),(51,'PRIVATE','Guardian','client_guardian','ACTIVE_EMPLOYEE',1,0,0,0,'PRIVATE');
    INSERT INTO user_agencies VALUES(50,2,1,NULL),(51,2,1,NULL);`);
  sqlite.exec('ALTER TABLE document_templates ADD COLUMN user_id INT');
  db={execute:vi.fn(async(sql,params=[])=>[sqlite.prepare(sql).all(...params)])};
});
afterEach(()=>sqlite.close());
const deps=()=>({db,companies});
it('lets hiring staff assemble a packet from company-scoped metadata without general admin or personnel access',async()=>{
  const result=await loadHiringSetupLibrary(input,deps());expect(result.packages.map(p=>p.id)).toEqual([8]);expect(result.templates.map(t=>t.id)).toEqual([20]);
  expect(result.staff).toEqual([{id:50,first_name:'QA',last_name:'Supervisor',role:'provider',has_supervisor_privileges:1}]);
  expect(JSON.stringify(result)).not.toContain('PRIVATE');expect(result.templates[0]).not.toHaveProperty('html_content');
});
it('loads exact collection document metadata for preview without broad library reads',async()=>{
  expect(await loadHiringSetupCollection({...input,packageId:8},deps())).toMatchObject({id:8,documents:[{document_template_id:20,document_name:'QA release'}]});
});
it.each([9,10,999])('denies direct access to an unavailable collection %s',async packageId=>{
  await expect(loadHiringSetupCollection({...input,packageId},deps())).rejects.toMatchObject({status:404});
});
it('fails instead of silently omitting a restricted required document from a saved collection',async()=>{
  sqlite.exec('INSERT INTO onboarding_package_documents VALUES(8,21,2,NULL)');
  await expect(loadHiringSetupCollection({...input,packageId:8},deps())).rejects.toMatchObject({status:409});
});
it('requires fresh company hiring access before library reads',async()=>{
  companies.mockResolvedValue([]);await expect(loadHiringSetupLibrary(input,deps())).rejects.toMatchObject({status:403});expect(db.execute).not.toHaveBeenCalled();
});
it('keeps the standalone company lock on the setup dependency',async()=>{
  await expect(loadHiringSetupLibrary({...input,companyId:6},deps())).rejects.toMatchObject({status:403});expect(db.execute).not.toHaveBeenCalled();
});
