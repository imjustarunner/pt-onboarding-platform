import { beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
const storage=vi.hoisted(() => ({ readObject:vi.fn(), readObjectBuffer:vi.fn() }));
vi.mock('../storage.service.js', () => ({default:storage}));
import { readIssuedAgreement } from '../hireIssuedAgreement.service.js';

const request={id:12,userId:8,agencyId:2,canReadSigned:true};
const bytes=Buffer.from('%PDF-1.7 retained fixture');
let rows, db;
beforeEach(() => {
  vi.clearAllMocks();
  rows={tasks:{id:12,title:'Assigned agreement',metadata:{contractGeneration:true},status:'pending',reference_id:44}};
  db={execute:vi.fn(async(sql,args)=>{
    const table=sql.match(/FROM (\w+)/)[1];
    expect(sql.trim().startsWith('SELECT')).toBe(true);
    if (table==='tasks') {
      expect(sql).toContain('assigned_to_user_id=? AND assigned_to_agency_id=?');
      if (args.join(',')!=='12,8,2') return [[]];
    }
    if(table==='contract_generations') expect(args).toEqual([12,8,2]);
    if(table==='user_documents') expect(args).toEqual([12,8,44]);
    if(table==='user_specific_documents') expect(args.slice(0,3)).toEqual([8,12,44]);
    return [[rows[table]].filter(Boolean)];
  })};
  storage.readObject.mockResolvedValue(bytes);storage.readObjectBuffer.mockResolvedValue(bytes);
});
it('reads the issued terms before the employee starts or a cosigner signs',async()=>{
  rows.user_specific_documents={template_type:'html',html_content:'<p>Issued terms v1</p>'};
  const result=await readIssuedAgreement(request,db);
  expect(JSON.parse(result.bytes)).toEqual({html:'<p>Issued terms v1</p>',copy:'issued'});
  expect(storage.readObject).not.toHaveBeenCalled();
});
it('recovers the exact saved generation when the document backlink is missing',async()=>{
  rows.contract_generations={rendered_html:'<p>Frozen generation 12</p>'};
  expect(JSON.parse((await readIssuedAgreement(request,db)).bytes).html).toContain('Frozen generation 12');
});
it('reads an already-issued personalized library PDF instead of opening a library template',async()=>{
  rows.tasks.metadata={employmentContract:true};
  rows.user_documents={personalized_file_path:'test/issued-12.pdf'};
  expect((await readIssuedAgreement(request,db)).bytes).toEqual(bytes);
  expect(storage.readObject).toHaveBeenCalledWith('test/issued-12.pdf');
  expect(db.execute.mock.calls.some(([sql])=>sql.includes('FROM document_templates'))).toBe(false);
});
it('returns the exact verified signed PDF even when the staff countersign is pending',async()=>{
  rows.signed_documents={user_id:8,pdf_hash:createHash('sha256').update(bytes).digest('hex'),signed_pdf_path:'test/signed.pdf',signed_at:'2026-01-01'};
  expect(await readIssuedAgreement(request,db)).toMatchObject({copy:'signed',bytes});
  rows.signed_documents.pdf_hash='0'.repeat(64);
  await expect(readIssuedAgreement(request,db)).rejects.toMatchObject({status:409});
});
it('limits issued-terms reviewers to the original and excludes the signed storage read',async()=>{
  rows.tasks.status='completed';rows.contract_generations={rendered_html:'<p>Original</p>'};
  expect(await readIssuedAgreement({...request,canReadSigned:false},db)).toMatchObject({copy:'issued-original'});
  expect(db.execute.mock.calls.some(([sql])=>sql.includes('FROM signed_documents'))).toBe(false);
});
it('keeps missing sources actionable and denies other people, companies and unrelated tasks',async()=>{
  await expect(readIssuedAgreement(request,db)).rejects.toMatchObject({status:409});
  for(const scope of [{userId:7},{agencyId:6},{id:99}]) expect(await readIssuedAgreement({...request,...scope},db)).toBeNull();
  rows.tasks.metadata={};expect(await readIssuedAgreement(request,db)).toBeNull();
});
