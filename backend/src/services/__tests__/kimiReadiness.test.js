import { expect, it, vi } from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import { coachingPracticeSetup } from '../coachingPracticeSetup.service.js';
import { classifyClient } from '../clientChartTypes.service.js';
import { readAgencyAccess } from '../agencyAccessProfiles.service.js';
import { assertCoachingIntakeResponses } from '../../utils/coachingIntakeValidation.js';
import { notifyCoachingInquiry, recentCoachingInquiries } from '../coachingInquiry.service.js';
import Agency from '../../models/Agency.model.js';
import Notification from '../../models/Notification.model.js';

it('notifies the practice owner with a public-source actor and a scoped request link',async()=>{
  vi.spyOn(Agency,'findById').mockResolvedValue({id:432,slug:'kimi',organization_type:'life_coach',account_owner_user_id:532});
  vi.spyOn(Notification,'create').mockResolvedValue({id:1});
  await notifyCoachingInquiry({organization_id:432},{id:77});
  expect(Notification.create).toHaveBeenCalledWith(expect.objectContaining({userId:532,agencyId:432,actorUserId:null,actorSource:'Public coaching inquiry',relatedEntityType:'coaching_inquiry',relatedEntityId:77,audienceJson:{practiceSlug:'kimi'}}));
});

it('reads encrypted inquiry records through their model after selecting only this agency’s submissions',async()=>{
  const db={execute:vi.fn(async(sql,args)=>{expect(sql).toContain('l.organization_id=?');expect(args).toEqual([432]);return [[{id:77}]];})};
  const model={findById:vi.fn(async()=>({id:77,signer_name:'Sample Person',signer_email:'sample@example.com',signer_phone:'',intake_data:JSON.stringify({responses:{submission:{goals:'Build confidence',availability:'Monday afternoon',private_extra:'Do not expose'}}})}))};
  const [inquiry]=await recentCoachingInquiries(432,db,model);
  expect(model.findById).toHaveBeenCalledWith(77);expect(inquiry).toMatchObject({goals:'Build confidence',availability:'Monday afternoon',email:'sample@example.com'});expect(inquiry).not.toHaveProperty('private_extra');expect(inquiry).not.toHaveProperty('intake_data');
});

it('requires configured adult and coaching consent choices without weakening other intake scopes',()=>{
  const link={custom_messages:{serviceScope:'coaching'},intake_fields:[{key:'adult_confirmation',label:'Adult self enrollment',scope:'submission',type:'checkbox',required:true},{key:'coaching_scope',label:'Coaching scope',scope:'submission',type:'checkbox',required:true}]};
  expect(()=>assertCoachingIntakeResponses(link,{})).toThrow('Adult self enrollment');
  expect(()=>assertCoachingIntakeResponses(link,{responses:{submission:{adult_confirmation:true,coaching_scope:false}}})).toThrow('Coaching scope');
  expect(()=>assertCoachingIntakeResponses(link,{responses:{submission:{adult_confirmation:true,coaching_scope:true}}})).not.toThrow();
  expect(()=>assertCoachingIntakeResponses({...link,custom_messages:{}},{})).not.toThrow();
});

it('grants an active practice owner administrator access only in that exact practice',async()=>{
  const base={platform_role:'provider',status:'ACTIVE_EMPLOYEE',is_active:1,is_archived:0,membership_user_id:532,membership_active:1,
    agency_role:null,agency_active:1,agency_archived:0,organization_type:'life_coach',account_owner_user_id:532};
  const profile={role_baseline:'provider',permissions_baseline:{},permissions_overrides:{},revision:1};
  const db={execute:vi.fn(async sql=>{
    if(sql.includes('information_schema.TABLES'))return [[{count:1}]];
    if(sql.includes('user_agency_access_rollout'))return [[{enabled:1}]];
    if(sql.includes('FROM users u JOIN agencies'))return [[base]];
    throw Error(`Unexpected query: ${sql}`);
  })};
  const cached={defaults:null,managed:[],profiles:new Map([[432,profile],[6,profile]])};
  expect(await readAgencyAccess(532,432,db,cached)).toMatchObject({role:'admin',roleSource:'practice_owner',platformRole:'provider',agencyId:432});
  base.organization_type='agency';base.account_owner_user_id=null;
  expect(await readAgencyAccess(532,6,db,cached)).toMatchObject({role:'provider',agencyId:6});
  base.organization_type='life_coach';base.account_owner_user_id=999;
  expect((await readAgencyAccess(532,432,db,cached)).role).toBe('provider');
  base.account_owner_user_id=532;base.membership_active=0;
  expect(await readAgencyAccess(532,432,db,cached)).toBeNull();
  expect(db.execute.mock.calls.every(([sql])=>!/(INSERT|UPDATE|DELETE)\s/.test(sql))).toBe(true);
});

it('checks tenant configuration without claiming delivery or live availability is verified',async()=>{
  const db={execute:vi.fn(async(sql,args)=>{
    expect(args[0]).toBe(432);
    if(sql.includes('FROM agencies WHERE'))return [[{id:432,name:'Coaching Practice',slug:'kimi',organization_type:'life_coach',account_owner_user_id:532}]];
    if(sql.includes('agency_business_types'))return [[{business_type:'mental_health',is_enabled:1},{business_type:'learning',is_enabled:1},{business_type:'coaching',is_enabled:1}]];
    if(sql.includes('FROM intake_links'))return [[{public_key:'request',form_type:'public_form',is_active:1,create_client:0,custom_messages:{serviceScope:'coaching'}},
      {public_key:'enroll',form_type:'intake',is_active:1,create_client:1,custom_messages:'{"serviceScope":"coaching"}',allowed_document_template_ids:'[1,2,3]'}]];
    if(sql.includes('FROM document_templates'))return [[{id:1},{id:2},{id:3}]];
    if(sql.includes('agency_email_settings'))return [[]];
    if(sql.includes('provider_virtual_working_hours')){expect(args).toEqual([432,532]);return [[{count:0}]];}
    if(sql.includes('FROM intake_submissions'))return [[]];
    throw Error('Unexpected query');
  })};
  expect(await coachingPracticeSetup(432,db)).toMatchObject({serviceCategories:['clinical','learning','coaching'],inquiry:{configured:true,path:'/intake/request'},enrollment:{configured:true,agreementCount:3},
    sender:{configured:false,deliveryVerified:false},availability:{configured:false,liveOpeningsVerified:false},testInbox:'testing@itsco.health'});
});
it('does not treat clinical templates or incomplete enrollment documents as coaching readiness',async()=>{
  const db={execute:vi.fn(async(sql)=>{
    if(sql.includes('FROM agencies WHERE'))return [[{id:432,organization_type:'life_coach',account_owner_user_id:532}]];
    if(sql.includes('agency_business_types'))return [[{business_type:'coaching',is_enabled:1}]];
    if(sql.includes('FROM intake_links'))return [[{form_type:'intake',create_client:1,is_active:1,custom_messages:{serviceScope:'coaching'},allowed_document_template_ids:[1,2,3]}]];
    if(sql.includes('document_templates'))return [[{id:1}]];
    return [[]];
  })};
  const setup=await coachingPracticeSetup(432,db);expect(setup.inquiry.configured).toBe(false);expect(setup.enrollment.configured).toBe(false);
});
it('keeps coaching account information and classification separate from clinical and learning',()=>{
  const client={agency_id:432,status:'ACTIVE',client_status_key:'current',date_of_birth:'1990-01-01'};
  const classify=organizations=>classifyClient({client,agencyId:432,organizations,services:[],links:[],saved:null},'2026-11-29');
  expect(classify([{organization_type:'life_coach',name:'Coaching'}])).toMatchObject({types:['coaching'],portalSetup:null});
  expect(classify([{organization_type:'learning',name:'Learning'}])).toMatchObject({types:['learning'],portalSetup:null});
  expect(classify([{organization_type:'clinical',name:'Clinical'}])).toMatchObject({types:['clinical'],portalSetup:{portal:'auricwell'}});
});
