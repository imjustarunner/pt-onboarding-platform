import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../models/Client.model.js',()=>({default:{}}));
import { classifySchoolSupportingDocument } from '../schoolDocumentClassification.service.js';

let connection,db,client,document;
beforeEach(()=>{
  client={id:5,agency_id:2,organization_id:8,onboarding_docs_json:{
    paperPacketSource:{documentId:40,draftId:30},paperProcessing:{documentId:40,completedSteps:['demographics']},
    otherEvidence:{retained:true}
  }};
  document={id:40,draft_id:30,document_type:'full_paper_enrollment',scan_status:'clean'};
  connection={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async sql=>{
    if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
    if(sql.startsWith('SELECT id,agency_id'))return [[client].filter(Boolean)];
    if(sql.startsWith('SELECT p.id,p.document_type'))return [[document].filter(Boolean)];
    if(sql.startsWith('SELECT id FROM tasks'))return [[{id:55}]];
    return [[]];
  })};
  db={getConnection:vi.fn(async()=>connection)};
});
const run=()=>classifySchoolSupportingDocument({clientId:5,agencyId:2,documentId:40,actorId:9},db);
it('retains the file, draft and previous review, and records the correction and task override',async()=>{
  await expect(run()).resolves.toEqual({ok:true,documentId:40});
  const calls=connection.execute.mock.calls;
  const saved=JSON.parse(calls.find(([sql])=>sql.startsWith('UPDATE clients'))[1][0]);
  expect(saved).toMatchObject({otherEvidence:{retained:true},paperProcessing:client.onboarding_docs_json.paperProcessing,
    paperPacketSource:{documentId:40,draftId:30,classification:'supporting_document',classifiedByUserId:9}});
  expect(calls.find(([sql])=>sql.startsWith('UPDATE client_phi_documents'))[1]).toEqual(['school_supporting_document',40,5,2]);
  expect(calls.some(([sql])=>sql.includes('INSERT INTO task_audit_log'))).toBe(true);
  expect(calls.some(([sql])=>sql.includes('INSERT INTO client_status_history'))).toBe(true);
  expect(calls.some(([sql])=>/DELETE FROM|UPDATE referral_packet|roi_expires_at|signature_received/.test(sql))).toBe(false);
  expect(connection.commit).toHaveBeenCalledOnce();expect(connection.release).toHaveBeenCalledOnce();
});
it.each(['client','document','stale','processed'])('rejects %s changes before modifying the upload',async mode=>{
  if(mode==='client')client=null;
  if(mode==='document')document=null;
  if(mode==='stale')client.onboarding_docs_json.paperPacketSource.documentId=41;
  if(mode==='processed')client.onboarding_docs_json.paperProcessing.processedAt='2026-12-01T00:00:00Z';
  await expect(run()).rejects.toHaveProperty('status',mode==='client'||mode==='document'?404:409);
  expect(connection.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
  expect(connection.rollback).toHaveBeenCalledOnce();expect(connection.release).toHaveBeenCalledOnce();
});
it('makes a repeated classification a no-op',async()=>{
  document.document_type='school_supporting_document';
  await expect(run()).resolves.toMatchObject({alreadyClassified:true});
  expect(connection.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
});
it('rolls back every change if its append-only history cannot be written',async()=>{
  const execute=connection.execute.getMockImplementation();
  connection.execute.mockImplementation(async(...args)=>{if(args[0].includes('INSERT INTO client_status_history'))throw Error('history unavailable');return execute(...args);});
  await expect(run()).rejects.toThrow('history unavailable');
  expect(connection.commit).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalledOnce();
});

it.each(['pending','infected',null])('retains file-check protections for a %s upload',async scan=>{
 document.scan_status=scan;await expect(run()).rejects.toMatchObject({status:409});
 expect(connection.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
});
