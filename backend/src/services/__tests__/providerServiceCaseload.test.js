import { beforeEach, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:vi.fn(async()=>[{id:2}])}}));
vi.mock('../hubPeopleAccess.service.js',()=>({canAccessHubClient:vi.fn(async()=>false)}));
import pool from '../../config/database.js';
import Client from '../../models/Client.model.js';
import User from '../../models/User.model.js';
import { getClients } from '../../controllers/client.controller.js';
import { listUserVirtualSessionClients } from '../../controllers/user.controller.js';
import { providerHasAssignedClientAccess } from '../clientRecordAccess.service.js';
import { clientServiceAssignments } from '../../utils/clientServiceAssignments.js';

// Execute the production SQL against disposable fictional records. No app DB is used.
const fixture = String.raw`
import sqlite3,json,sys,re
request=json.load(sys.stdin);db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row
db.create_function('REGEXP',2,lambda pattern,value: bool(re.search(pattern.replace('[[:space:]]',r'\s'),value)))
db.create_function('CONCAT',-1,lambda *parts: ''.join('' if part is None else str(part) for part in parts))
db.create_function('CONCAT_WS',-1,lambda sep,*parts: sep.join(str(part) for part in parts if part is not None))
schema='''
CREATE TABLE clients(id INTEGER,agency_id INTEGER,provider_id INTEGER,organization_id INTEGER,client_status_id INTEGER,paperwork_status_id INTEGER,insurance_type_id INTEGER,paperwork_delivery_method_id INTEGER,compliance_archived_at TEXT,submission_date TEXT,created_at TEXT,initials TEXT,full_name TEXT,status TEXT,client_type TEXT,identifier_code TEXT);
CREATE TABLE agencies(id INTEGER,name TEXT,slug TEXT,organization_type TEXT);
CREATE TABLE users(id INTEGER,first_name TEXT,last_name TEXT);
CREATE TABLE client_statuses(id INTEGER,label TEXT,status_key TEXT);
CREATE TABLE paperwork_statuses(id INTEGER,label TEXT,status_key TEXT);
CREATE TABLE insurance_types(id INTEGER,label TEXT,insurance_key TEXT);
CREATE TABLE paperwork_delivery_methods(id INTEGER,label TEXT,method_key TEXT);
CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER,is_active INTEGER);
CREATE TABLE client_organization_assignments(client_id INTEGER,organization_id INTEGER,is_active INTEGER);
CREATE TABLE organization_affiliations(agency_id INTEGER,organization_id INTEGER,is_active INTEGER);
CREATE TABLE agency_schools(agency_id INTEGER,school_organization_id INTEGER,is_active INTEGER);
CREATE TABLE client_chart_type_selections(client_id INTEGER,agency_id INTEGER,selected_types TEXT);
CREATE TABLE client_chart_identity_members(client_id INTEGER PRIMARY KEY,identity_id TEXT NOT NULL);
CREATE TABLE client_agency_assignments(client_id INTEGER,agency_id INTEGER,is_active INTEGER);
CREATE TABLE client_service_enrollments(id INTEGER,client_id INTEGER,agency_id INTEGER,provider_user_id INTEGER,service_kind TEXT,is_active INTEGER,service_status TEXT,organization_id INTEGER,label TEXT);
CREATE TABLE client_provider_assignments(client_id INTEGER,provider_user_id INTEGER,is_active INTEGER);
CREATE TABLE client_status_history(id INTEGER,client_id INTEGER,field_changed TEXT,changed_at TEXT,changed_by_user_id INTEGER,to_value TEXT);
INSERT INTO users VALUES(8,'Michael','Synthetic'),(9,'Other','Synthetic'),(10,'Inactive','Synthetic');
INSERT INTO agencies VALUES(2,'Practice A','practice-a','agency'),(3,'Practice B','practice-b','agency'),(30,'Student Support','support','program'),(31,'Counseling and Therapy','counseling','clinical');
INSERT INTO user_agencies VALUES(8,2,1),(8,3,1),(9,2,1),(10,2,0);
INSERT INTO client_agency_assignments VALUES(6,2,1),(8,3,1);
INSERT INTO client_service_enrollments VALUES
(20,2,2,8,'counseling',1,'active',30,'Counseling'),
(21,2,2,8,'counseling',1,'active',31,'Counseling'),
(22,3,2,8,'tutoring',1,'active',30,'Tutoring'),
(23,4,2,8,'counseling',0,'completed',30,'Counseling'),
(24,5,3,8,'counseling',1,'active',30,'Counseling'),
(25,6,2,8,'counseling',1,'active',30,'Counseling'),
(26,7,2,9,'counseling',1,'active',30,'Counseling'),
(27,8,3,8,'counseling',1,'active',30,'Counseling'),
(28,9,2,10,'counseling',1,'active',30,'Counseling');
'''
db.executescript(schema)
db.executescript('''
ALTER TABLE agencies ADD is_active INTEGER DEFAULT 1;
ALTER TABLE agencies ADD is_archived INTEGER DEFAULT 0;
CREATE TABLE client_guardians(client_id INTEGER,guardian_user_id INTEGER);
ALTER TABLE clients ADD email TEXT;
ALTER TABLE clients ADD contact_phone TEXT;
ALTER TABLE clients ADD date_of_birth TEXT;
ALTER TABLE users ADD email TEXT;
ALTER TABLE users ADD phone_number TEXT;
ALTER TABLE users ADD personal_phone TEXT;
ALTER TABLE users ADD work_phone TEXT;
ALTER TABLE clients ADD default_service_location_id INTEGER;
ALTER TABLE clients ADD default_place_of_service TEXT;
CREATE TABLE agency_service_locations(id INTEGER, agency_id INTEGER, place_of_service TEXT);
ALTER TABLE clients ADD is_demo INTEGER DEFAULT 0;
ALTER TABLE clients ADD created_via_dev_fill INTEGER DEFAULT 0;
ALTER TABLE clients ADD termination_reason TEXT;
ALTER TABLE client_agency_assignments ADD default_service_location_id INTEGER;
ALTER TABLE client_agency_assignments ADD default_place_of_service TEXT;
''')
for i in range(1,10):db.execute("INSERT INTO clients(id,agency_id,provider_id,organization_id,initials,status,client_type) VALUES(?,?,?,?,?,'ACTIVE','clinical')",(i,3 if i in (5,6) else 2,8 if i==1 else None,30,'F'+str(i)))
db.executescript(request.get('seed',''))
print(json.dumps([dict(r) for r in db.execute(request['sql'],request['params'])]))
`;
let extraSeed='';
function query(sql,params=[]){
 const result=spawnSync('python3',['-c',fixture],{input:JSON.stringify({sql,params,seed:extraSeed}),encoding:'utf8'});
 if(result.status!==0)throw Error(result.stderr);
 return JSON.parse(result.stdout);
}
beforeEach(()=>{
 vi.clearAllMocks();extraSeed='';
 pool.execute.mockImplementation(async(sql,params=[])=>sql.toLowerCase().includes('information_schema')?[[]]:[query(sql,params)]);
});
const ids=rows=>rows.map(row=>row.id).sort((a,b)=>a-b);
it('includes active counseling assignments, deduplicates programs, and respects the selected agency',async()=>{
 expect(ids(await Client.findByAgencyId(2,{provider_id:8}))).toEqual([1,2,6]);
 expect(ids(await Client.findByAgencyId(3,{provider_id:8}))).toEqual([5,8]);
});
it('does not put ended services, other providers or inactive provider memberships on the caseload',async()=>{
 expect(ids(await Client.findByAgencyId(2,{provider_id:9}))).toEqual([7]);
 expect(await Client.findByAgencyId(2,{provider_id:10})).toEqual([]);
});
it('keeps a service-only client in the actual provider Clients endpoint, including its service detail',async()=>{
 extraSeed = "INSERT INTO agencies(id,name,organization_type) VALUES(35,'Pine Elementary','school'),(36,'Private Academy','school'); INSERT INTO client_organization_assignments VALUES(2,35,1),(1,36,1); INSERT INTO agency_schools VALUES(2,35,1),(3,36,1);";
 const req={query:{agency_id:'2',provider_id:'8',includeServiceContext:'1'},user:{id:8,role:'provider'}};
 const res={json:vi.fn(),status:vi.fn().mockReturnThis()},next=vi.fn();
 await getClients(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(ids(res.json.mock.calls[0][0])).toEqual([1,2,6]);
 expect(res.json.mock.calls[0][0].find(row=>row.id===2).roster_organization_types).toEqual(['school']);
 expect(res.json.mock.calls[0][0].find(row=>row.id===1).roster_organization_types).toEqual([]);
 expect(res.json.mock.calls[0][0].find(row=>row.id===2).service_contexts).toEqual(expect.arrayContaining([expect.objectContaining({service_kind:'counseling',agency_id:2})]));
});
it('marks linked charts across the provider’s visible caseload without adding clients outside that caseload', async () => {
  User.getAgencies.mockResolvedValueOnce([{ id: 2 }, { id: 3 }]);
  extraSeed = "INSERT INTO client_chart_identity_members VALUES(2,'shared-chart'),(5,'shared-chart'),(7,'shared-chart');";

  const req = { query: { provider_id: '8', includeServiceContext: '1' }, user: { id: 8, role: 'provider' } };
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis() }, next = vi.fn();
  await getClients(req, res, next);

  expect(next).not.toHaveBeenCalled();
  const rows = res.json.mock.calls[0][0];
  expect(ids(rows)).toEqual([1, 2, 5, 6, 8]);
  expect(ids(rows.filter(row => row.caseload_identity === 'shared-chart'))).toEqual([2, 5]);
});
it('opens the assigned counseling chart while a tutoring-only or ended service does not grant clinical chart access',async()=>{
 expect(await providerHasAssignedClientAccess({userId:8,clientId:2,client:{id:2,agency_id:2}})).toBe(true);
 for(const clientId of [3,4,7])expect(await providerHasAssignedClientAccess({userId:8,clientId,client:{id:clientId,agency_id:2}})).toBe(false);
});
it('allows two different services in one program without merging them',()=>{
 const rows=[{id:1,client_id:2,agency_id:2,provider_user_id:8,service_kind:'counseling',organization_id:30,is_active:1},{id:2,client_id:2,agency_id:2,provider_user_id:8,service_kind:'tutoring',organization_id:30,is_active:1}];
 const services=clientServiceAssignments(rows);expect(services.map(s=>s.service_kind)).toEqual(['counseling','tutoring']);expect(services.map(s=>s.organization_id)).toEqual([30,30]);
});

it('includes the counseling service assignment in the actual appointment client picker with the same agency scope',async()=>{
 const req={params:{id:'8'},query:{agencyId:'2'},user:{id:8,role:'provider'}};const res={json:vi.fn(),status:vi.fn().mockReturnThis()},next=vi.fn();
 await listUserVirtualSessionClients(req,res,next);expect(next).not.toHaveBeenCalled();expect(ids(res.json.mock.calls[0][0].clients)).toEqual([1,2,6]);
});

it('uses the selected agency’s saved booking location for a linked chart',async()=>{
 extraSeed = `UPDATE clients SET default_service_location_id=101 WHERE id=1;
   UPDATE clients SET default_service_location_id=303 WHERE id=6;
   UPDATE client_agency_assignments SET default_service_location_id=206 WHERE client_id=6 AND agency_id=2;`;
 const req={params:{id:'8'},query:{agencyId:'2'},user:{id:8,role:'provider'}};
 const res={json:vi.fn(),status:vi.fn().mockReturnThis()},next=vi.fn();
 await listUserVirtualSessionClients(req,res,next);
 expect(next).not.toHaveBeenCalled();
 const clients=res.json.mock.calls[0][0].clients;
 expect(clients.find(client=>client.id===1).defaultServiceLocationId).toBe(101);
 expect(clients.find(client=>client.id===6).defaultServiceLocationId).toBe(206);
});


it('shows the service provider in paginated client directory records even when the legacy provider is empty',async()=>{
 const page=await Client.findAll({agency_ids:[2],directoryProviderAgencyId:2,directoryPage:{page:1,perPage:50,sort:'provider_name',order:'asc'}});
 expect(page.items.find(row=>row.id===2)).toMatchObject({provider_id:null,directory_provider_id:8,assigned_service_id:20,provider_name:'Michael Synthetic'});
 expect(page.items.filter(row=>row.id===2)).toHaveLength(1);
});

it('returns the service assignment through the main paginated client endpoint',async()=>{
 const req={query:{agency_id:'2',paginate:'true',search:'F2',sort:'provider_name'},user:{id:17,role:'support'}};
 const res={json:vi.fn(),status:vi.fn().mockReturnThis()},next=vi.fn();
 await getClients(req,res,next);
 expect(next).not.toHaveBeenCalled();
 expect(res.json.mock.calls[0][0].items).toEqual([expect.objectContaining({id:2,provider_name:'Michael Synthetic',directory_provider_id:8,assigned_service_id:20})]);
});

it('uses service assignments for provider search and sorting before selecting a directory page',async()=>{
 const page=await Client.findAll({agency_ids:[2],search:'Michael',directoryPage:{page:1,perPage:50,sort:'provider_name',order:'asc'}});
 expect(ids(page.items)).toEqual([1,2,3]);
 expect(page.total).toBe(3);
 expect(page.items.every(row=>row.provider_name==='Michael Synthetic')).toBe(true);
});

it('replaces a stale directory owner and never revives a legacy owner for an ended or explicitly unassigned service',async()=>{
 extraSeed=`UPDATE clients SET provider_id=9 WHERE id=2; UPDATE clients SET provider_id=8 WHERE id=4;
 INSERT INTO client_service_enrollments VALUES(29,1,2,0,'counseling',1,'active',0,'Counseling');`;
 const rows=await Client.findByAgencyId(2,{directoryAssignments:true});
 expect(rows.find(row=>row.id===2)).toMatchObject({provider_id:9,directory_provider_id:8,provider_name:'Michael Synthetic'});
 for(const id of [1,4])expect(rows.find(row=>row.id===id)).toMatchObject({directory_provider_id:null,provider_name:null});
});

it('reads the service for the selected agency and does not borrow a linked agency’s provider',async()=>{
 extraSeed=`INSERT INTO client_service_enrollments VALUES(29,6,3,9,'counseling',1,'active',0,'Counseling');`;
 expect((await Client.findByAgencyId(2,{directoryAssignments:true})).find(row=>row.id===6)).toMatchObject({directory_provider_id:8,provider_name:'Michael Synthetic'});
 expect((await Client.findByAgencyId(3,{directoryAssignments:true})).find(row=>row.id===6)).toMatchObject({directory_provider_id:9,provider_name:'Other Synthetic'});
});

it('includes only real inactive charts in the paginated directory and keeps them out of current totals',async()=>{
 extraSeed=`
  INSERT INTO client_statuses VALUES (1,'Current','current'),(2,'Terminated','terminated');
  UPDATE clients SET client_status_id=1 WHERE id=1;
  UPDATE clients SET status='ARCHIVED',client_status_id=2 WHERE id IN (2,3,4,5,6,7);
  UPDATE clients SET is_demo=1 WHERE id=3;
  UPDATE clients SET compliance_archived_at='2026-01-01' WHERE id=4;
  UPDATE clients SET termination_reason='fake client' WHERE id=6;
  UPDATE clients SET client_status_id=1 WHERE id=7;
 `;
 const scope={agency_ids:[2],directoryPage:{page:1,perPage:50}};
 const included=await Client.findAll({...scope,includeInactive:true});
 expect(ids(included.items)).toEqual([1,2,8,9]);
 expect(included.summary).toMatchObject({total:4,completed:3,attention:0,pending:0});
 const excluded=await Client.findAll({...scope,hideInactive:true});
 expect(ids(excluded.items)).toEqual([1,8,9]);
});


it('adds the assigned tutoring roster without exposing clinical fields and retains clients assigned to both services', async () => {
  extraSeed = `INSERT INTO client_service_enrollments VALUES(31,2,2,8,'tutoring',1,'active',30,'Tutoring');
    INSERT INTO agency_service_locations VALUES(40,2,'10');
    UPDATE clients SET default_service_location_id=40,email='private@example.test' WHERE id=3;`;
  const req = { query: { agency_id: '2', provider_id: '8', includeServiceContext: '1', learningRoster: '1' }, user: { id: 8, role: 'provider' } };
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis() };
  const next = vi.fn();
  await getClients(req, res, next);
  expect(next).not.toHaveBeenCalled();
  const rows = res.json.mock.calls[0][0];
  expect(ids(rows)).toEqual([1, 2, 3, 6]);
  expect(rows.find(row => row.id === 2).service_contexts.map(service => service.service_kind)).toEqual(expect.arrayContaining(['counseling', 'tutoring']));
  const tutoringOnly = rows.find(row => row.id === 3);
  expect(tutoringOnly).toMatchObject({ learning_roster_only: true, service_contexts: [
    expect.objectContaining({ agency_id: 2, service_kind: 'tutoring', default_place_of_service: '10' })
  ] });
  expect(tutoringOnly).not.toHaveProperty('email');
});
