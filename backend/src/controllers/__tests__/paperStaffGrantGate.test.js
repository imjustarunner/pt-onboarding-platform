import{beforeEach,expect,it,vi}from'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));vi.mock('../../models/Client.model.js',()=>({default:{findById:vi.fn(),update:vi.fn()}}));vi.mock('../../models/User.model.js',()=>({default:{getAgencies:vi.fn(),findById:vi.fn()}}));vi.mock('../../models/ClientSchoolStaffRoiAccess.model.js',()=>({default:{setAccessState:vi.fn()}}));
import Client from'../../models/Client.model.js';import User from'../../models/User.model.js';import Staff from'../../models/ClientSchoolStaffRoiAccess.model.js';import{updateClientSchoolRoiAccess}from'../clientSchoolRoiAccess.controller.js';import{paperStaffGrantNeedsProcessing}from'../../utils/paperStaffGrantReview.js';
let client;beforeEach(()=>{vi.clearAllMocks();client={id:4,agency_id:2,organization_id:3,client_type:'school',source:'SCHOOL_UPLOAD',onboarding_docs_json:{paperPacketSource:{documentId:9},paperProcessing:{documentId:9}}};Client.findById.mockResolvedValue(client);User.getAgencies.mockResolvedValue([{id:2}]);});
it('blocks direct staff grants on an unreviewed/replacement packet before any permission/date mutation',async()=>{const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await updateClientSchoolRoiAccess({user:{id:8,role:'support'},params:{id:'4',schoolStaffUserId:'99'},body:{nextState:'roi_docs'}},res,next);expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(409);expect(res.json).toHaveBeenCalledWith({error:expect.objectContaining({code:'PAPER_PACKET_REVIEW_REQUIRED',action:'process_paper_packet'})});expect(Staff.setAccessState).not.toHaveBeenCalled();expect(Client.update).not.toHaveBeenCalled();});
it('leaves completed historical and non-paper editor workflows intact but rejects a new source',()=>{expect(paperStaffGrantNeedsProcessing(client)).toBe(true);client.onboarding_docs_json.paperProcessing={documentId:9,signatureSourceDocumentId:9,processedAt:'2026-11-09'};expect(paperStaffGrantNeedsProcessing(client)).toBe(false);client.onboarding_docs_json.paperPacketSource.documentId=10;expect(paperStaffGrantNeedsProcessing(client)).toBe(true);client={...client,source:'DIGITAL',onboarding_docs_json:{}};expect(paperStaffGrantNeedsProcessing(client)).toBe(false);});

it('continues to block direct school-staff ROI grants when a paper packet was completed without a verified ROI signature',async()=>{
 client.onboarding_docs_json.paperProcessing={documentId:9,signatureSourceDocumentId:null,processedAt:'2026-12-11T00:00:00Z',roiAuthorizationVerified:false,consentReview:{roi:{evidenceState:'missing_signature'}}};
 expect(paperStaffGrantNeedsProcessing(client)).toBe(true);
 const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
 await updateClientSchoolRoiAccess({user:{id:8,role:'support'},params:{id:'4',schoolStaffUserId:'99'},body:{nextState:'roi_docs'}},res,next);
 expect(res.status).toHaveBeenCalledWith(409);
 expect(res.json).toHaveBeenCalledWith({error:expect.objectContaining({code:'PAPER_PACKET_REVIEW_REQUIRED'})});
 expect(Staff.setAccessState).not.toHaveBeenCalled();
});
