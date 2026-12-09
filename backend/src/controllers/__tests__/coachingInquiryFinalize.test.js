import { beforeEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({findLink:vi.fn(),findSubmission:vi.fn(),update:vi.fn(),notify:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(async()=>[[]])},onTableWrite:vi.fn()}));
vi.mock('../../models/IntakeLink.model.js',()=>({default:{findByPublicKey:m.findLink,findById:m.findLink}}));
vi.mock('../../models/IntakeSubmission.model.js',()=>({default:{findById:m.findSubmission,updateById:m.update}}));
vi.mock('../../models/ClientSchoolRoiSigningLink.model.js',()=>({default:{findByPublicKey:vi.fn(async()=>null)}}));
vi.mock('../../services/coachingInquiry.service.js',()=>({notifyCoachingInquiry:m.notify}));
import { finalizePublicIntake, filterPacketDocumentTemplates } from '../publicIntake.controller.js';
import AgencyOfficeIntakeMaster from '../../models/AgencyOfficeIntakeMaster.model.js';
let req,res,next,submission;
beforeEach(()=>{
 vi.clearAllMocks();m.findLink.mockResolvedValue({id:20,organization_id:432,is_active:1,form_type:'public_form',scope_type:'agency',create_client:0,create_guardian:0,
   custom_messages:{serviceScope:'coaching'},intake_fields:[{key:'adult_confirmation',scope:'submission',type:'checkbox',required:true}],intake_steps:[],allowed_document_template_ids:[]});
 submission={id:10,intake_link_id:20,status:'consented',session_token:'synthetic-consultation-session',created_at:new Date(),signer_name:'Sample Person',signer_email:'sample@example.com'};
 m.findSubmission.mockImplementation(async()=>submission);m.update.mockImplementation(async(_id,patch)=>({...submission,...patch}));
 req={params:{publicKey:'request',submissionId:'10'},headers:{},get:()=>'',body:{sessionToken:submission.session_token,guardian:{firstName:'Sample',lastName:'Person',email:'sample@example.com'},intakeData:{responses:{submission:{adult_confirmation:true,goals:'Life goals'}}}}};
 res={status:vi.fn().mockReturnThis(),json:vi.fn()};next=vi.fn();
});
it('completes an inquiry without signatures, PDF generation or account creation',async()=>{
 await finalizePublicIntake(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(m.update).toHaveBeenCalledWith(10,expect.objectContaining({status:'submitted'}),expect.objectContaining({claimFinalization:true}));expect(m.notify).toHaveBeenCalledOnce();
 expect(res.json).toHaveBeenCalledWith({success:true,status:'submitted',submissionId:10,documentFreeSubmission:true});
});
it('returns an idempotent receipt without repeating notifications',async()=>{
 submission.status='submitted';await finalizePublicIntake(req,res,next);expect(next).not.toHaveBeenCalled();expect(m.update).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled();
 expect(res.json).toHaveBeenCalledWith(expect.objectContaining({documentFreeSubmission:true,submissionId:10}));
});
it('rejects a different browser session before returning or changing an inquiry',async()=>{
 req.body.sessionToken='wrong-session';await finalizePublicIntake(req,res,next);expect(res.status).toHaveBeenCalledWith(403);expect(m.update).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled();
});
it('never loads or creates a clinical master for a coaching packet with a stale inheritance flag',async()=>{
 const link=await m.findLink();
 m.findLink.mockResolvedValue({...link,form_type:'intake',inherits_office_master:1});
 const load=vi.spyOn(AgencyOfficeIntakeMaster,'getOrCreateForAgency').mockRejectedValue(Error('Clinical master must not be loaded'));
 try {await finalizePublicIntake(req,res,next);expect(load).not.toHaveBeenCalled();}
 finally {load.mockRestore();}
});
it('requires the same allowed documents for canonical, legacy and embedded references, without accepting foreign IDs',()=>{
 const templates=[187,188,189].map(id=>({id,name:`Coaching agreement ${id}`}));
 const link={custom_messages:{serviceScope:'coaching'},intake_steps:[
  {type:'document',templateId:187},{type:'document',template_id:'188'},
  {type:'document',template:{id:189}},{type:'document',templateId:999},
  {type:'document',templateId:187}
 ]};
 expect(filterPacketDocumentTemplates(link,templates,{responses:{submission:{}}}).map(t=>t.id)).toEqual([187,188,189]);
});
it('does not save an inquiry missing its required adult confirmation',async()=>{
 req.body.intakeData.responses.submission.adult_confirmation=false;await finalizePublicIntake(req,res,next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:400}));expect(m.update).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled();
});
it('keeps the durable request and receipt if the owner notification fails',async()=>{
 m.notify.mockRejectedValueOnce(Object.assign(new Error('Synthetic failure'),{code:'TEST_FAILURE'}));
 await finalizePublicIntake(req,res,next);expect(next).not.toHaveBeenCalled();expect(m.update).toHaveBeenCalled();expect(res.json).toHaveBeenCalledWith(expect.objectContaining({documentFreeSubmission:true}));
});
