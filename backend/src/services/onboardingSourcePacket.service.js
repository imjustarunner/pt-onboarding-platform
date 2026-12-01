// Owner-supplied blank sources only. No employee data, signatures, invitations or
// completion records are created by this provisioner.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {hireFormDefinitions} from './hireFormDefinitions.service.js';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function healthElectionDraft(company){
 const pdf=await PDFDocument.create(),page=pdf.addPage([612,792]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const ink=rgb(.08,.23,.18);let y=745;
 const line=(text,size=10,strong=false)=>{const face=strong?bold:font,words=text.split(/\s+/);let row='';for(const word of words){if(face.widthOfTextAtSize(row+' '+word,size)>500){page.drawText(row,{x:54,y,size,font:face,color:ink});y-=16;row=word;}else row+=(row?' ':'')+word;}if(row){page.drawText(row,{x:54,y,size,font:face,color:ink});y-=20;}};
 line(company.name,18,true);line('Health insurance participation election',16,true);line('DRAFT - BENEFITS REVIEW REQUIRED BEFORE ASSIGNMENT',10,true);
 line('This draft adapts the supplied ITSCO election for this employer. People Operations must confirm the current carrier, coverage, eligibility and contribution terms before enabling it for new hires.');
 line('Supplied eligibility terms',12,true);line('Eligibility is based on billable hours per week (direct and indirect service credits or hours, whichever is greater). The supplied policy begins eligibility one month after the start date.');
 line('6-12 hours: employee pays 100%. 13-24 hours: employer pays 25%, employee pays 75%. 25 or more hours: employer pays 50%, employee pays 50%. Employee deductions are biweekly.');
 line('Enrollment requires the current insurer application. Final premiums and coverage must be supplied by People Operations; a 2022 benefits summary does not confirm current coverage.');
 line('Employee election',12,true);
 const fields=[];
 const field=(id,label,type,width=500)=>{line(label,10,true);const rect={id,label,type,required:true,x:54,y:y-12,width,height:22,page:1};page.drawRectangle({x:rect.x,y:rect.y,width,height:22,borderWidth:.7,borderColor:rgb(.6,.7,.65)});fields.push(rect);y-=48;};
 field('legal_name','Employee full legal name','text');field('election','Choose coverage: Opt in / Opt out','select');fields.at(-1).options=[{label:'Opt in',value:'in'},{label:'Opt out',value:'out'}];field('employee_signature','Employee signature','signature',340);field('signed_date','Date signed','date',160);fields.at(-1).autoToday=true;
 return{bytes:Buffer.from(await pdf.save()),fields};
}
export async function prepareOnboardingSources(company,{benefitsSource}={}){
 if(![2,6].includes(Number(company.id)))throw Error('This owner-approved packet setup is restricted to ITSCO 2 and NLU 6.');
 const base=new URL('../assets/hireOnboarding/',import.meta.url),load=file=>fs.readFile(new URL(file,base));
 const specs=[
  {file:'itsco/w4_2026.pdf',key:'w4',kind:'w4',name:'Form W-4 (2026)',action:'signature',standard:true},
  {file:'itsco/i9_2025.pdf',key:'i9',kind:'i9',name:'Form I-9 - Employee Section 1 (01/20/25)',action:'signature',standard:true},
  {file:'itsco/directdepositform.pdf',key:'direct_deposit_form',kind:'direct_deposit',name:'Direct deposit authorization',action:'signature',standard:true},
  {file:'itsco/COpregnancy.pdf',key:'colorado_pregnancy_notice',name:'Colorado pregnancy accommodation notice',action:'review',standard:true},
  {file:'current/FAMLI_Program_Notice_2026.pdf',key:'famli_program_notice_2026',name:'Colorado FAMLI program notice (2026)',action:'review',standard:true},
  {file:'current/DR_0004_2026.pdf',key:'colorado_withholding_optional',kind:'colorado_withholding',name:'Colorado DR 0004 (2026) - optional employee election',action:'signature',standard:false},
  {file:'current/Marketplace_coverage_notice_current.pdf',key:'marketplace_coverage_review',name:'Marketplace coverage notice - employer details need review',action:'review',hold:'People Operations must complete and confirm employer-specific coverage details before assignment.'},
  {file:'itsco/co_pfl_pc_stuffer.pdf',key:'famli_contribution_legacy_review',name:'FAMLI contribution sheet (legacy 2023) - review required',action:'review',hold:'Legacy sheet describes the program before benefits began; not approved for new-hire distribution.'}
 ];
 const result=[];for(const spec of specs){let bytes=await load(spec.file);if(spec.kind==='direct_deposit'){
   const pdf=await PDFDocument.load(bytes);const companyField=pdf.getForm().getFields().find(f=>/company name/i.test(f.getName()));if(companyField?.setText){companyField.setText(company.official_name||company.name);companyField.enableReadOnly();bytes=Buffer.from(await pdf.save());}
  }
  const pdf=await PDFDocument.load(bytes);if(!pdf.getPageCount())throw Error('Empty source PDF');
  result.push({...spec,bytes,fields:spec.kind?await hireFormDefinitions(bytes,spec.kind):[],sha256:digest(bytes)});
 }
 const draft=await healthElectionDraft(company);result.push({key:'health_election_review',name:`${company.name} health insurance election - benefits review required`,action:'signature',hold:'Melissa must confirm current employer benefits terms before this draft is enabled.',...draft,sha256:digest(draft.bytes)});
 if(benefitsSource){const bytes=await fs.readFile(benefitsSource);await PDFDocument.load(bytes);result.push({key:'anthem_summary_2022_review',name:'Anthem benefits summary (2022) - review required',action:'review',hold:'Source is labeled 2022. Awaiting Melissa’s current-plan review or replacement.',bytes,fields:[],sha256:digest(bytes)});}
 return result;
}
export async function provisionOnboardingSources({company,sources,actorUserId,requestId,db,store,cloudPrincipal}){
 if(![2,6].includes(Number(company.id))||!Number.isSafeInteger(actorUserId)||!requestId)throw Error('Invalid approved setup scope.');
 const receipt={agencyId:company.id,templateIds:[],standardDocumentIds:[],heldDocumentIds:[],requestId,automationRecordId:actorUserId};
 await db.beginTransaction();try{
  const[[agency]]=await db.execute('SELECT prehire_settings FROM agencies WHERE id=? FOR UPDATE',[company.id]);if(!agency)throw Error('Company not found');
  const[[actor]]=await db.execute('SELECT role,status,is_active,is_assistant_account,password_hash IS NULL AS no_password FROM users WHERE id=?',[actorUserId]);
  const[[membership]]=await db.execute('SELECT COUNT(*) AS total FROM user_agencies WHERE user_id=?',[actorUserId]);
  if(actor?.role!=='assistant'||actor.status!=='INACTIVE_EMPLOYEE'||Number(actor.is_active)||!Number(actor.is_assistant_account)||!Number(actor.no_password)||Number(membership.total))throw Error('Setup attribution record must remain disabled with no login or agency access.');
  const metadata=[];
  for(const spec of sources){
   let [[template]]=await db.execute('SELECT id,file_path,is_active FROM document_templates WHERE agency_id=? AND lifecycle_item_key=? AND organization_id IS NULL AND is_user_specific=0 AND user_id IS NULL ORDER BY id DESC LIMIT 1',[company.id,spec.key]);
   const reused=!!template;
   if(!template){const path=await store(spec,company.id);const[created]=await db.execute(`INSERT INTO document_templates(name,description,version,template_type,file_path,agency_id,created_by_user_id,document_type,document_action_type,is_active,field_definitions,document_stage,is_required,lifecycle_item_key)
     VALUES(?,?,1,'pdf',?,?,?,'administrative',?,?,?,'onboarding',?,?)`,[spec.name,spec.hold||`${company.name} employee onboarding source. ${spec.standard?'Included in every new employee packet.':'Optional; add only when applicable.'}`,path,company.id,actorUserId,spec.action,spec.hold?0:1,JSON.stringify(spec.fields||[]),spec.standard?1:0,spec.key]);template={id:created.insertId,is_active:spec.hold?0:1};}
   receipt.templateIds.push(template.id);if(spec.standard&&Number(template.is_active))receipt.standardDocumentIds.push(template.id);if(spec.hold)receipt.heldDocumentIds.push(template.id);
   metadata.push({id:template.id,key:spec.key,...(reused?{reused:true}:{sha256:spec.sha256}),held:!!spec.hold});
  }
  let [[pkg]]=await db.execute("SELECT id FROM onboarding_packages WHERE agency_id=? AND name='Standard employee onboarding - 2026' AND package_type='onboarding'",[company.id]);
  if(!pkg){const[created]=await db.execute("INSERT INTO onboarding_packages(name,description,agency_id,created_by_user_id,is_active,package_type) VALUES('Standard employee onboarding - 2026','Company forms and notices. Add approved learning and role profiles separately.',?,?,1,'onboarding')",[company.id,actorUserId]);pkg={id:created.insertId};
   for(const[index,id]of receipt.standardDocumentIds.entries())await db.execute('INSERT INTO onboarding_package_documents(package_id,document_template_id,order_index,action_type) SELECT ?,id,?,document_action_type FROM document_templates WHERE id=? AND agency_id=?',[pkg.id,index,id,company.id]);
  }
  const settings=typeof agency.prehire_settings==='string'?JSON.parse(agency.prehire_settings):(agency.prehire_settings||{});
  // Preserve existing defaults. This run fills the previously empty standard
  // packet and default collection; no assigned packet or job override is edited.
  if(!(settings.standard_onboarding_document_ids||[]).length)settings.standard_onboarding_document_ids=receipt.standardDocumentIds;
  if(!settings.default_onboarding_package_id)settings.default_onboarding_package_id=pkg.id;
  settings.onboarding_training_review_required=true;
  await db.execute('UPDATE agencies SET prehire_settings=? WHERE id=?',[JSON.stringify(settings),company.id]);
  await db.execute("INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES('onboarding_source_packet_configured',NULL,?,?)",[company.id,JSON.stringify({actorType:'automation',actorKey:'codex_scoped_operation',ownerApproval:'Owner requested supplied standard onboarding setup and explicitly approved disabled attribution record on 2026-12-01',cloudPrincipal,requestId,automationRecordId:actorUserId,templates:metadata,defaultPackageId:pkg.id,standardDocumentIds:settings.standard_onboarding_document_ids,existingEmployeeRecordsChanged:0,emailsSent:0})]);
  await db.commit();return{...receipt,defaultPackageId:pkg.id,trainingReviewRequired:true};
 }catch(e){await db.rollback();throw e;}
}
