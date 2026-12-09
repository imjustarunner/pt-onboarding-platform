import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../providerServiceOfferings.service.js',()=>({readProviderServices:vi.fn()}));
import {createTutoringWorkspaceService,descriptiveTutoringProfile} from '../tutoringWorkspace.service.js';
import {assertNonclinicalWorkspaceBoundary} from '../../middleware/nonclinicalWorkspace.middleware.js';
const user={id:1496,role:'provider'},agency={id:453,slug:'nlu-qa-demo',feature_flags:{qaSandbox:{program:'tutoring'}}};
let db,services,workspace;
beforeEach(()=>{db={execute:vi.fn(async sql=>sql.includes('FROM user_agencies')?[[agency]]:sql.includes('FROM provider_tutoring_profiles')?[[{subject_areas_json:['Math'],grade_levels_json:['5'],bio:'Hello',accepting_new_students:1,learning_settings_json:{tierId:'L4'}}]]:sql.includes('childcare_service_grants')?[[]]:sql.includes('agency_learning_catalogs')?[[{catalog_json:{rates:[],packages:[],tiers:[{id:'L4',name:'Advanced',fees:{virtual:5000,'in-person':5500},pay:{}}]}}]]:sql.startsWith('SELECT DISTINCT')?[[{id:17,full_name:'Synthetic student',default_pos:'10',default_location_id:42}]]:[{affectedRows:1}])};services=vi.fn(async()=>({careEligibility:{canProvideCare:true},services:[{serviceType:'tutoring',offered:true},{serviceType:'counseling',offered:false}]}));workspace=createTutoringWorkspaceService({db,services});});
const values={subjectAreas:['Math','Reading','Math'],gradeLevels:['3','5'],bio:' QA tutor ',acceptingNewStudents:true};
it('rejects another account, missing membership and a non-tutoring service before profile access',async()=>{await expect(workspace.profile({id:5,role:'guardian'},453)).rejects.toMatchObject({status:403});expect(db.execute).not.toHaveBeenCalled();db.execute.mockResolvedValue([[]]);await expect(workspace.profile(user,453)).rejects.toMatchObject({status:403});expect(services).not.toHaveBeenCalled();db.execute.mockResolvedValue([[agency]]);services.mockResolvedValue({careEligibility:{canProvideCare:true},services:[]});await expect(workspace.profile(user,453)).rejects.toMatchObject({status:403});});
it('returns assigned customer prices while self edits preserve every rate/approval column',async()=>{const saved=await workspace.save(user,453,values);expect(saved.profile.hourlyRates).toEqual({virtual:5000,'in-person':5500});const update=db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO provider_tutoring_profiles'));expect(update[0]).not.toMatch(/learning_settings_json|session_rate|payment_policy|min_session_package/);expect(update[1]).toEqual([1496,453,'["Math","Reading"]','["3","5"]','QA tutor',1]);expect(db.execute.mock.calls.some(([sql,args])=>sql.includes('user_activity_log')&&args[0]==='tutoring_profile_updated')).toBe(true);});
it.each(['userId','learning','sessionRateCents','paymentPolicy','agencyRole','rateOverrides'])('rejects self-editing protected field %s',key=>{expect(()=>descriptiveTutoringProfile({...values,[key]:1})).toThrow(/Only subjects/);});
it('scopes students to exact active tutoring enrollment or assigned academic subject',async()=>{expect((await workspace.students(user,453)).students).toEqual([{id:17,displayName:'Synthetic student',defaultPlaceOfService:'10',defaultServiceLocationId:42}]);const [sql,args]=db.execute.mock.calls.find(([sql])=>sql.startsWith('SELECT DISTINCT'));expect(sql).toContain("e.service_kind='tutoring' AND e.is_active=1");expect(sql).toContain('s.primary_tutor_user_id=?');expect(args).toEqual([453,453,453,453,453,1496,453,1496]);});
it('keeps mixed-service clinicians clinical while denying tutor-only clinical APIs',async()=>{const context=await workspace.context(user,453);expect(context.learningOnly).toBe(true);services.mockResolvedValue({careEligibility:{canProvideCare:true},services:[{serviceType:'tutoring',offered:true},{serviceType:'counseling',offered:true}]});expect((await workspace.context(user,453)).learningOnly).toBe(false);const read=vi.fn(async()=>({learningOnly:true}));await expect(assertNonclinicalWorkspaceBoundary({user:{...user,scopedAgencyId:453},originalUrl:'/api/clinical-notes/drafts',headers:{}},{context:read})).rejects.toMatchObject({status:403,code:'NONCLINICAL_WORKSPACE'});await expect(assertNonclinicalWorkspaceBoundary({user,originalUrl:'/api/payroll/me',headers:{}},{context:read})).resolves.toBeUndefined();expect(read).toHaveBeenCalledTimes(1);});
it.each(['/api/clients/17','/api/clients/17/intake-note','/api/clients/17/clinical-responses','/api/phi-documents/19/view','/api/clinical-forms/3','/api/assessment-deliverables/4','/api/medical-billing/notes'])('rejects a direct clinical target %s before its source handler',async path=>{const context=vi.fn(async()=>({learningOnly:true}));await expect(assertNonclinicalWorkspaceBoundary({user:{...user,scopedAgencyId:453},originalUrl:path},{context})).rejects.toMatchObject({status:403});expect(context).toHaveBeenCalledWith(expect.objectContaining({id:1496}),453);});


it('allows only the retained mixed QA provider without broadening Finley’s office exception',async()=>{
 const {allowNluQaProvider,allowNluQaTutor}=await import('../../utils/nluTutoringQaPolicy.js');
 const agency={id:453,slug:'nlu-qa-demo',feature_flags:{qaSandbox:{syntheticOnly:true,program:'tutoring',mixedServicesEnabled:true}}};
 const avery={id:1433,email:'qa.provider.auricwell@example.com',is_demo:1,role:'provider'};
 expect(allowNluQaProvider(agency,avery)).toBe(true);expect(allowNluQaTutor(agency,avery)).toBe(false);
 for(const patch of [{id:1434},{email:'someone@example.com'},{is_demo:0},{role:'staff'}])expect(allowNluQaProvider(agency,{...avery,...patch})).toBe(false);
 expect(allowNluQaProvider({...agency,id:6},avery)).toBe(false);
 expect(allowNluQaProvider({...agency,feature_flags:{qaSandbox:{syntheticOnly:true,program:'tutoring'}}},avery)).toBe(false);
});

it('opens the learning workspace with tutoring eligibility alone and keeps clinical routes scoped',async()=>{
 services.mockResolvedValue({careEligibility:{canProvideCare:false,canProvideTutoring:true},services:[{serviceType:'tutoring',offered:true}]});
 const tutor={...user,role:'tutor'};
 expect(await workspace.context(tutor,453)).toMatchObject({canTutor:true,canClinical:false,learningOnly:true});
 await expect(assertNonclinicalWorkspaceBoundary({user:tutor,originalUrl:'/api/clinical-data/sessions'})).rejects.toMatchObject({status:403});
});
