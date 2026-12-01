import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),agencies:vi.fn(),profiles:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:m.agencies}}));
vi.mock('../publicAgencyServices.controller.js',()=>({listEnrolledProviders:m.profiles}));
vi.mock('../../utils/uploads.js',()=>({publicUploadsUrlFromStoredPath:value=>value || null}));
import {getStaffDirectory} from '../staff.controller.js';
let req,res,next;
beforeEach(()=>{
 vi.clearAllMocks();req={user:{id:1,role:'provider'},query:{agencyId:2}};
 res={status:vi.fn().mockReturnThis(),json:vi.fn()};next=vi.fn();
 m.agencies.mockResolvedValue([{id:2}]);m.profiles.mockImplementation(async(_id,service)=>service==='counseling'?[{id:7}]:[]);
 m.execute.mockImplementation(async(sql)=>{
  if(sql.startsWith('SELECT id,slug'))return [[{id:2,slug:'itsco'}]];
  if(sql.includes('SELECT DISTINCT u.id'))return [[{id:7,first_name:'Example',last_name:'Staff',work_phone:'303-555-0100',work_phone_extension:'Ext. Ext. 204',email:'private@example.test',personal_phone:'303-555-9999'}, {id:8,first_name:'Second',last_name:'Staff',email:'personal@example.test',personal_phone:'303-555-9998'}]];
  if(sql.includes('FROM user_office_locations'))return [[{user_id:7,is_primary:'0',name:'Secondary location'},{user_id:7,is_primary:1,name:'Denver'}]];
  throw new Error('Unexpected query');
 });
});
describe('professional staff directory',()=>{
 it('keeps demo accounts out of ordinary organization directories',async()=>{
  await getStaffDirectory(req,res,next);
  expect(m.execute.mock.calls.find(([sql])=>sql.includes('SELECT DISTINCT u.id'))[1].slice(0,2)).toEqual([2,0]);
 });
 it('includes demo staff only within the verified synthetic agency membership',async()=>{
  req.query.agencyId=450;m.agencies.mockResolvedValue([{id:450}]);
  const previous=m.execute.getMockImplementation();
  m.execute.mockImplementation(async(sql,params)=>sql.startsWith('SELECT id,slug')?[[{id:450,slug:'auricwell-qa-demo',feature_flags:{qaSandbox:{syntheticOnly:true}}}]]:previous(sql,params));
  await getStaffDirectory(req,res,next);
  expect(next).not.toHaveBeenCalled();
  expect(m.execute.mock.calls.find(([sql])=>sql.includes('SELECT DISTINCT u.id'))[1].slice(0,2)).toEqual([450,1]);
 });
 it('returns only professional contacts, primary locations and published profiles',async()=>{
  await getStaffDirectory(req,res,next);expect(next).not.toHaveBeenCalled();
  const {staff}=res.json.mock.calls[0][0];
  expect(staff[0]).toMatchObject({workPhone:'719-657-7444',extension:'204',workEmail:null,primaryLocation:'Denver',profileUrl:'https://www.itsco.health/providers/example-staff-7'});
  expect(staff[1]).toMatchObject({workPhone:'719-657-7444',workEmail:null,profileUrl:null});
  expect(staff[0]).not.toHaveProperty('assignedOffices');
  expect(m.execute.mock.calls.some(([sql])=>sql.includes('office_standing_assignments'))).toBe(false);
  expect(JSON.stringify(staff)).not.toMatch(/private@|personal@|555-999|personal_phone/);
 });
 it.each([[453,'nlu-qa-demo'],[454,'nlu-qa-learning']])('includes active retained QA staff in exact NLU organization %s',async(id,slug)=>{
  req.query.agencyId=id;m.agencies.mockResolvedValue([{id}]);const previous=m.execute.getMockImplementation();
  m.execute.mockImplementation(async(sql,params)=>sql.startsWith('SELECT id,slug')?[[{id,slug,feature_flags:{qaSandbox:{syntheticOnly:true,program:'tutoring'}}}]]:previous(sql,params));
  await getStaffDirectory(req,res,next);expect(next).not.toHaveBeenCalled();
  const [sql,args]=m.execute.mock.calls.find(([sql])=>sql.includes('SELECT DISTINCT u.id'));expect(args.slice(0,3)).toEqual([id,1,1]);expect(sql).toContain('ua.is_active=1');expect(sql).toContain('COALESCE(u.is_archived,0)=0');
 });
 it.each([[6,'nlu',{qaSandbox:{syntheticOnly:true,program:'tutoring'}}],[453,'other',{qaSandbox:{syntheticOnly:true,program:'tutoring'}}],[453,'nlu-qa-demo',{}]])('keeps fixture exceptions out of live/mismatched/unverified organizations (%s/%s)',async(id,slug,feature_flags)=>{
  req.query.agencyId=id;m.agencies.mockResolvedValue([{id}]);const previous=m.execute.getMockImplementation();
  m.execute.mockImplementation(async(sql,params)=>sql.startsWith('SELECT id,slug')?[[{id,slug,feature_flags}]]:previous(sql,params));
  await getStaffDirectory(req,res,next);expect(m.execute.mock.calls.find(([sql])=>sql.includes('SELECT DISTINCT u.id'))[1].slice(0,3)).toEqual([id,0,0]);
 });
 it.each(['client_guardian','school_staff','kiosk'])('denies %s accounts before querying directory data',async role=>{
  req.user.role=role;await getStaffDirectory(req,res,next);expect(res.status).toHaveBeenCalledWith(403);expect(m.execute).not.toHaveBeenCalled();
 });
 it('denies a different organization even when the user is staff',async()=>{
  req.query.agencyId=99;await getStaffDirectory(req,res,next);expect(next.mock.calls[0][0]).toMatchObject({status:403});expect(m.execute).not.toHaveBeenCalled();
 });
});

it('uses NLU’s main line for every employee in the selected organization',async()=>{
 const previous=m.execute.getMockImplementation();
 m.execute.mockImplementation(async(sql,params)=>sql.startsWith('SELECT id,slug')?[[{id:2,slug:'nlu'}]]:previous(sql,params));
 await getStaffDirectory(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(res.json.mock.calls[0][0].staff.map(person=>person.workPhone)).toEqual(['719-377-6577','719-377-6577']);
});
it('does not borrow a main line from ITSCO for another organization',async()=>{
 const previous=m.execute.getMockImplementation();
 m.execute.mockImplementation(async(sql,params)=>sql.startsWith('SELECT id,slug')?[[{id:2,slug:'other'}]]:previous(sql,params));
 await getStaffDirectory(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(res.json.mock.calls[0][0].staff.map(person=>person.workPhone)).toEqual(['303-555-0100',null]);
});

it('uses tenant staff roles and explicit provider access for schedule search and skips expensive profile and office lookups',async()=>{
 req.query.schedulePicker='true';await getStaffDirectory(req,res,next);
 expect(next).not.toHaveBeenCalled();expect(m.profiles).not.toHaveBeenCalled();
 expect(m.execute).toHaveBeenCalledTimes(2);
 const sql=m.execute.mock.calls[1][0];expect(sql).toContain("COALESCE(NULLIF(TRIM(ua.agency_role),''),u.role)");expect(sql).toContain('u.has_provider_access=1');
 expect(res.json.mock.calls[0][0].staff[0]).toEqual({id:7,displayName:'Example Staff',workEmail:null});
});
