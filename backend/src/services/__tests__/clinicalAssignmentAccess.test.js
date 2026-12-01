import { beforeAll, afterAll, beforeEach, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import mysql from 'mysql2/promise';
import { schema } from './fixtures/clinicalAssignments.js';

const m = vi.hoisted(() => ({ execute:vi.fn(), client:vi.fn(), user:vi.fn(), memberships:vi.fn(), latest:vi.fn(), documents:vi.fn(), care:vi.fn() }));
vi.mock('../../config/database.js', () => ({ default:{execute:m.execute}, onTableWrite:vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default:{execute:vi.fn(async()=>[[]])} }));
vi.mock('../../models/Client.model.js', () => ({ default:{findById:m.client} }));
vi.mock('../../models/User.model.js', () => ({ default:{findById:m.user,getAgencies:vi.fn(async()=>[{id:2},{id:20}])} }));
vi.mock('../hubPeopleAccess.service.js', () => ({ canAccessHubClient:vi.fn(async()=>false) }));
vi.mock('../../utils/supervisorSchoolAccess.js', () => ({ supervisorCanAccessClient:vi.fn(async()=>false),getSupervisorSuperviseeIds:vi.fn(async()=>[]) }));
vi.mock('../clinicalEligibility.service.js', () => ({ default:{ensureAgencyAccess:vi.fn(),assertAgencyHasClinicalOrg:vi.fn()} }));
vi.mock('../../utils/noteAidClientAgency.js', () => ({ listClientAgencyMembershipIds:m.memberships }));
vi.mock('../agencyAccessProfiles.service.js', () => ({ readAgencyAccess:vi.fn(async(userId,agencyId)=>({userId,agencyId,role:'provider',permissions:{has_provider_access:true},membership:true})) }));
vi.mock('../../middleware/nonclinicalWorkspace.middleware.js', () => ({ assertNonclinicalWorkspaceBoundary:vi.fn() }));
vi.mock('../clinicalNoteSigningToken.service.js', () => ({ CLINICAL_SIGNER_ROLES:new Set(['provider','admin']) }));
vi.mock('../../models/ClientIntakeNoteDraft.model.js', () => ({ default:{latestForClient:m.latest,listSummariesForClient:vi.fn(async()=>[])} }));
vi.mock('../../models/ClientPhiDocument.model.js', () => ({ default:{findByClientId:m.documents} }));
vi.mock('../staffCareEligibility.service.js', () => ({ readStaffCareEligibility:m.care }));
vi.mock('../../controllers/publicIntake.controller.js', () => ({ buildClinicalSummaryText:vi.fn(),buildIntakeAnswersText:vi.fn() }));
vi.mock('../../models/OrganizationAffiliation.model.js', () => ({ default:{agencyHasClinicalOrg:vi.fn(async()=>true)} }));
vi.mock('../../models/SupervisorAssignment.model.js', () => ({ default:{hasSupervisees:vi.fn(async()=>false)} }));
vi.mock('../clinicalNoteVersion.service.js', async original => ({ ...await original(),listPendingRevisionWork:vi.fn(async()=>[]) }));
import { isAssignedProvider, getClientOnboardingChecklist } from '../clientOnboardingChecklist.service.js';
import { providerHasAssignedClient } from '../billingReportAccess.service.js';
import { getClinicalNotesEligible } from '../../controllers/notesToSign.controller.js';
import { requireNarrivaClient } from '../narrivaAccess.service.js';
import { authorizedMobileClientCards } from '../mobileClinicalPrivacy.service.js';
import { createMobileClientDirectory } from '../mobile/clientDirectory.service.js';
import { providerHasAssignedClientAccess } from '../clientRecordAccess.service.js';
import { requireClientChartImportAccess } from '../clientChartImportAccess.service.js';
import { getClientIntakeNote, generateClientIntakeNote } from '../../controllers/clientIntakeNote.controller.js';
import { listClientPhiDocuments } from '../../controllers/phiDocuments.controller.js';

// The same production queries run with no app database or real account involved.
const native = process.env.ASSIGNMENT_ACCESS_MYSQL_TEST === '1';
const sqlite = String.raw`
import sqlite3,json,sys
r=json.load(sys.stdin);db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row
# Match MySQL's 1-based LOCATE for the actual paginated directory query.
db.create_function('LOCATE',2,lambda needle,text: (text or '').find(needle)+1)
db.executescript(r['schema']);db.executescript(r['changes'])
print(json.dumps([dict(row) for row in db.execute(r['sql'],r['params'])]))
`;
let changes='', admin, db;
const databaseName=`clinical_assignment_synthetic_${process.pid}`;
async function query(sql,params=[]) {
  if(native) return (await db.execute(sql,params))[0];
  const result=spawnSync('python3',['-c',sqlite],{input:JSON.stringify({schema,changes,sql,params}),encoding:'utf8'});
  if(result.status!==0)throw Error(result.stderr);
  return JSON.parse(result.stdout);
}
async function change(sql) { if(native)await db.query(sql);else changes+=sql+';'; }
beforeAll(async()=>{
  if(!native)return;
  // Only an explicit disposable local socket or loopback CI port is accepted.
  // Never use application DB settings or connect to a remote database.
  const socketPath=process.env.ASSIGNMENT_ACCESS_MYSQL_SOCKET;
  const port=Number(process.env.ASSIGNMENT_ACCESS_MYSQL_PORT);
  if(socketPath && !['/private/tmp/','/tmp/'].some(prefix=>socketPath.startsWith(prefix)))throw Error('Use a disposable local MySQL socket.');
  if(!socketPath && (!Number.isInteger(port)||port<1||port>65535))throw Error('An explicit local MySQL test port is required.');
  const options={...(socketPath?{socketPath}:{host:'127.0.0.1',port}),user:'root',password:process.env.ASSIGNMENT_ACCESS_MYSQL_PASSWORD||'',multipleStatements:true};
  admin=await mysql.createConnection(options);
  await admin.query(`CREATE DATABASE ${databaseName}`);
  db=await mysql.createConnection({...options,database:databaseName});
});
afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE ${databaseName}`);await admin.end();}});
beforeEach(async()=>{
  vi.clearAllMocks();changes='';
  if(native){
    const [tables]=await db.query('SHOW TABLES');
    for(const row of tables)await db.query(`DROP TABLE ${Object.values(row)[0]}`);
    await db.query(schema);
  }
  m.execute.mockImplementation(async(sql,params=[])=>[await query(sql,params)]);
  m.client.mockImplementation(async id=>(await query('SELECT * FROM clients WHERE id=?',[id]))[0]);
  m.user.mockImplementation(async id=>({id,role:'provider',is_active:1,status:'ACTIVE'}));
  m.memberships.mockImplementation(async id=>(await query('SELECT agency_id FROM clients WHERE id=? UNION SELECT agency_id FROM client_agency_assignments WHERE client_id=? AND is_active=1',[id,id])).map(r=>Number(r.agency_id)));
  m.latest.mockResolvedValue(null);m.documents.mockResolvedValue([]);
});
const actor=(id=7)=>({id,role:'provider'});
const invoke=async(handler,clientId)=>{
  const req={params:{id:String(clientId),clientId:String(clientId)},query:{},user:actor(),body:{}};
  const res={status:vi.fn().mockReturnThis(),json:vi.fn().mockReturnThis()},next=vi.fn();
  await handler(req,res,next);return {res,next};
};

it('opens the note workspace for either active counseling provider without primary/day assignments',async()=>{
  for(const id of [7,8])expect(await requireNarrivaClient(actor(id),2,1)).toMatchObject({id:1,provider_id:null});
});
it.each([2,3,4,9])('rejects learning-only, inactive, completed and unrelated service evidence (client %i)',async clientId=>{
  await expect(requireNarrivaClient(actor(),2,clientId)).rejects.toMatchObject({status:403});
});
it('requires an active provider membership and a clinical client type',async()=>{
  await expect(requireNarrivaClient(actor(10),2,8)).rejects.toMatchObject({status:403});
  await expect(requireNarrivaClient(actor(),2,10)).rejects.toMatchObject({status:403});
});
it('allows linked clients only through counseling assigned in the selected practice',async()=>{
  await expect(requireNarrivaClient(actor(),2,5)).resolves.toMatchObject({id:5,agency_id:20});
  await expect(requireNarrivaClient(actor(),20,5)).rejects.toMatchObject({status:403});
  await expect(requireNarrivaClient(actor(),20,1)).rejects.toMatchObject({status:403});
  await expect(requireNarrivaClient(actor(),20,9)).rejects.toMatchObject({status:404});
});
it('recognizes reassignment immediately and denies the previous service provider',async()=>{
  await requireNarrivaClient(actor(),2,1);
  await change('UPDATE client_service_enrollments SET provider_user_id=9 WHERE id=1');
  await expect(requireNarrivaClient(actor(),2,1)).rejects.toMatchObject({status:403});
  await expect(requireNarrivaClient(actor(9),2,1)).resolves.toMatchObject({id:1});
});
it('denies a service-only assignment after its service or provider membership ends',async()=>{
  await change('UPDATE client_service_enrollments SET is_active=0 WHERE id=1');
  await expect(requireNarrivaClient(actor(),2,1)).rejects.toMatchObject({status:403});
  await change('UPDATE client_service_enrollments SET is_active=1 WHERE id=1');
  await change('UPDATE user_agencies SET is_active=0 WHERE user_id=7 AND agency_id=2');
  await expect(requireNarrivaClient(actor(),2,1)).rejects.toMatchObject({status:403});
});
it('preserves existing primary and provider/day assignments',async()=>{
  for(const id of [6,7])await expect(requireNarrivaClient(actor(),2,id)).resolves.toMatchObject({id});
});
it('uses service assignments for masked mobile cards without leaking other client details',async()=>{
  const cards=await authorizedMobileClientCards(actor(),2,[1,2,3,4,5,6,7,8,9,10]);
  expect([...cards.keys()]).toEqual([1,5,6,7]);
  expect(cards.get(1).maskedName).toBe('Syn* Ser*');
  expect(JSON.stringify([...cards.values()])).not.toMatch(/Synthetic|2000-01-01|provider_id/);
});
it('includes counseling assignments before personal mobile directory pagination',async()=>{
  const run=createMobileClientDirectory({db:{execute:m.execute},findUser:m.user,listAgencies:async()=>({agencies:[{id:2,name:'Synthetic Practice A'}]}),getActor:async u=>u,canView:async(u,c)=>providerHasAssignedClientAccess({userId:u.id,clientId:c.id,client:c})});
  const result=await run({quickView:{userId:7,mobileDeviceSessionId:1},query:{agencyId:'2'}});
  expect(result.clients.map(c=>c.id)).toEqual([10,7,6,5,1]);
  expect(result.clients.find(c=>c.id===10).summaryAvailable).toBe(false);
  expect(JSON.stringify(result)).not.toContain('Synthetic Service');
});
it('opens the actual intake and clinical-document endpoints for a service-only clinician',async()=>{
  for(const handler of [getClientIntakeNote,listClientPhiDocuments]){
    const {res,next}=await invoke(handler,1);
    expect(next).not.toHaveBeenCalled();expect(res.status).not.toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalled();
  }
  expect(m.latest).toHaveBeenCalled();expect(m.documents).toHaveBeenCalledWith(1);
});
it('keeps unassigned providers out of intake and clinical-document endpoints',async()=>{
  for(const handler of [getClientIntakeNote,listClientPhiDocuments]){
    const {res,next}=await invoke(handler,2);
    expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(403);
  }
  expect(m.latest).not.toHaveBeenCalled();expect(m.documents).not.toHaveBeenCalled();
});
it('resolves an intake-generation clinician from the service when older assignment fields are empty',async()=>{
  m.care.mockRejectedValueOnce(Error('Synthetic eligibility boundary reached'));
  const {res,next}=await invoke(generateClientIntakeNote,1);
  expect(m.care).toHaveBeenCalledWith(7,2);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({message:'Synthetic eligibility boundary reached'}));
  expect(res.status).not.toHaveBeenCalledWith(400);
});
it('allows chart imports for an active counseling provider but denies tutoring-only providers',async()=>{
  await expect(requireClientChartImportAccess(actor(),1,2)).resolves.toEqual({clientId:1,agencyId:2});
  for(const id of [2,3,4,8,9])await expect(requireClientChartImportAccess(actor(),id,2)).rejects.toMatchObject({status:403});
  await expect(requireClientChartImportAccess(actor(),1,20)).rejects.toMatchObject({status:403});
});

it('recognizes service assignments for onboarding authorization and imported medical records',async()=>{
  for(const clientId of [1,5]){
    expect(await isAssignedProvider(7,clientId)).toBe(true);
    expect(await providerHasAssignedClient({userId:7,clientId,agencyId:2})).toBe(true);
  }
  for(const clientId of [2,3,4,8,9]){
    expect(await isAssignedProvider(7,clientId)).toBe(false);
    expect(await providerHasAssignedClient({userId:7,clientId,agencyId:2})).toBe(false);
  }
});
it('marks the onboarding provider assignment complete for service-only clinical care',async()=>{
  const checklist=await getClientOnboardingChecklist(1);
  expect(checklist).toMatchObject({provider_user_id:7});
  expect(checklist.staff_items).toContainEqual(expect.objectContaining({key:'provider_assigned',done:true}));
});
it('shows the notes entry point for service-only caseloads and hides it after the last assignment ends',async()=>{
  await change('UPDATE clients SET provider_id=NULL');
  await change('UPDATE client_provider_assignments SET is_active=0');
  await change('UPDATE client_service_enrollments SET is_active=0 WHERE id<>1');
  const req={user:actor(),query:{agencyId:'2'}},res={json:vi.fn(),status:vi.fn().mockReturnThis()},next=vi.fn();
  await getClinicalNotesEligible(req,res,next);
  expect(next).not.toHaveBeenCalled();expect(res.json).toHaveBeenLastCalledWith({eligible:true});
  await change('UPDATE client_service_enrollments SET is_active=0 WHERE id=1');
  await getClinicalNotesEligible(req,res,next);
  expect(next).not.toHaveBeenCalled();expect(res.json).toHaveBeenLastCalledWith({eligible:false});
});
