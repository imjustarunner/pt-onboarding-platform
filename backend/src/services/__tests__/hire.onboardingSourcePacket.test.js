import{describe,it,expect,vi}from'vitest';import{PDFDocument}from'pdf-lib';import{PDFParse}from'pdf-parse';
import{prepareOnboardingSources,healthElectionDraft,provisionOnboardingSources}from'../onboardingSourcePacket.service.js';
describe('actual blank onboarding sources',()=>{
 it.each([{id:2,name:'ITSCO'},{id:6,name:'Next Level Up'}])('prepares the standard packet and holds unsupported benefits terms for $name',async company=>{
  const sources=await prepareOnboardingSources(company);expect(sources.filter(s=>s.standard).map(s=>s.key)).toEqual(['w4','i9','direct_deposit_form','colorado_pregnancy_notice','famli_program_notice_2026']);
  expect(sources.find(s=>s.key==='colorado_withholding_optional').standard).toBe(false);expect(sources.filter(s=>s.hold).map(s=>s.key)).toContain('health_election_review');
  for(const spec of sources){const pdf=await PDFDocument.load(spec.bytes);for(const field of spec.fields.filter(f=>f.x!=null)){const page=pdf.getPage(field.page-1);expect(field.x).toBeGreaterThanOrEqual(0);expect(field.y).toBeGreaterThanOrEqual(0);expect(field.x+field.width).toBeLessThanOrEqual(page.getWidth()+1);expect(field.y+field.height).toBeLessThanOrEqual(page.getHeight()+1);}}
  expect(sources.find(s=>s.key==='i9').fields.map(f=>f.label).join(' ')).not.toMatch(/Employer|Preparer/);
 });
 it('brands the NLU election as a review draft and never prints a signed employer attestation',async()=>{
  const draft=await healthElectionDraft({id:6,name:'Next Level Up'}),parser=new PDFParse({data:draft.bytes});try{const{text}=await parser.getText();expect(text).toContain('Next Level Up');expect(text).toContain('BENEFITS REVIEW REQUIRED');expect(text).not.toMatch(/ITSCO/i);expect(text).not.toContain('Melissa');}finally{await parser.destroy();}
  expect(draft.fields.some(f=>f.type==='signature')).toBe(true);
 });
 it('uses NLU’s own employer identity on the shared direct deposit source while retaining editable employee fields',async()=>{
  const company={id:6,name:'Next Level Up',official_name:'Next Level Up LLC'};
  const sources=await prepareOnboardingSources(company),deposit=sources.find(s=>s.key==='direct_deposit_form');
  const pdf=await PDFDocument.load(deposit.bytes),form=pdf.getForm();expect(form.getTextField('Company Name').getText()).toBe('Next Level Up LLC');
  expect(form.getTextField('Company Name').isReadOnly()).toBe(true);expect(form.getTextField('Legal Name').isReadOnly()).toBe(false);
  expect(deposit.fields.filter(f=>f.type==='signature')).toHaveLength(1);
 });
 it('rejects an unrelated company before any storage or database operation',async()=>{await expect(prepareOnboardingSources({id:463,name:'Other company'})).rejects.toThrow('restricted');});
 it.each([{role:'admin',status:'ACTIVE_EMPLOYEE',is_active:1,is_assistant_account:0,no_password:0},{role:'assistant',status:'INACTIVE_EMPLOYEE',is_active:0,is_assistant_account:1,no_password:1,memberships:1}])('rejects a human or access-enabled creator record',async actor=>{
  const db={beginTransaction:vi.fn(),rollback:vi.fn(),commit:vi.fn(),execute:vi.fn(async sql=>sql.includes('FROM agencies')?[[{prehire_settings:{}}]]:sql.includes('FROM users')?[[actor]]:sql.includes('COUNT(*)')?[[{total:actor.memberships||0}]]:[[]])},store=vi.fn();
  await expect(provisionOnboardingSources({company:{id:2},sources:[],actorUserId:3,requestId:'test',db,store})).rejects.toThrow('disabled');expect(store).not.toHaveBeenCalled();expect(db.commit).not.toHaveBeenCalled();expect(db.rollback).toHaveBeenCalled();
 });
});
