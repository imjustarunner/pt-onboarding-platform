import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),client:vi.fn(),scope:vi.fn(),supervises:vi.fn(),recordAccess:vi.fn(),artifacts:vi.fn(),documents:vi.fn(),assigned:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:m.client}}));
vi.mock('../../models/ClientPhiDocument.model.js',()=>({default:{findByClientId:m.documents}}));
vi.mock('../../services/clientRecordAccess.service.js',()=>({resolveClientRecordAccess:m.recordAccess,userHasClientScopeMembership:m.scope,providerHasAssignedClientAccess:m.assigned}));
vi.mock('../../utils/supervisorSchoolAccess.js',()=>({supervisorCanAccessClient:m.supervises}));
vi.mock('../../services/clientChartArtifacts.service.js',()=>({assembleClientChartArtifacts:m.artifacts,renderChartArtifactView:vi.fn()}));
import {listClientChartArtifacts,listEnrollmentReceipts} from '../phiDocuments.controller.js';
import {listClientAffiliations,listClientAgencyAffiliations} from '../client.controller.js';
const client={id:5,agency_id:2,organization_id:3};
const request=()=>({params:{id:'5',clientId:'5'},user:{id:8,role:'supervisor'},query:{}});
const response=()=>({json:vi.fn(),status:vi.fn().mockReturnThis()});
beforeEach(()=>{vi.clearAllMocks();m.client.mockResolvedValue(client);m.scope.mockResolvedValue(true);m.assigned.mockResolvedValue(false);m.recordAccess.mockResolvedValue({ok:true,client});m.supervises.mockResolvedValue(true);m.artifacts.mockResolvedValue({items:[]});m.documents.mockResolvedValue([]);m.execute.mockResolvedValue([[]]);});
it.each([listClientChartArtifacts,listEnrollmentReceipts,listClientAffiliations,listClientAgencyAffiliations])('allows only scoped assigned supervision for a chart read',async handler=>{
 const res=response(),next=vi.fn();await handler(request(),res,next);expect(next).not.toHaveBeenCalled();expect(res.status).not.toHaveBeenCalled();expect(res.json).toHaveBeenCalled();expect(m.supervises).toHaveBeenCalledWith({supervisorUserId:8,client});
});
it.each([listClientChartArtifacts,listEnrollmentReceipts,listClientAffiliations,listClientAgencyAffiliations])('rejects an unrelated supervisor without returning chart contents',async handler=>{
 m.supervises.mockResolvedValue(false);const res=response(),next=vi.fn();await handler(request(),res,next);expect(res.status).toHaveBeenCalledWith(403);expect(m.artifacts).not.toHaveBeenCalled();expect(m.documents).not.toHaveBeenCalled();expect(next).not.toHaveBeenCalled();
});
it.each([listClientChartArtifacts,listEnrollmentReceipts])('requires current scope membership as well as a supervisor assignment',async handler=>{
 m.scope.mockResolvedValue(false);const res=response();await handler(request(),res,vi.fn());expect(res.status).toHaveBeenCalledWith(403);expect(m.supervises).not.toHaveBeenCalled();
});
it.each([listClientAffiliations,listClientAgencyAffiliations])('preserves record scope denial on affiliation metadata',async handler=>{
 m.scope.mockResolvedValue(false);const res=response();await handler(request(),res,vi.fn());expect(res.status).toHaveBeenCalledWith(403);expect(m.supervises).not.toHaveBeenCalled();expect(m.execute).not.toHaveBeenCalled();
});

it.each([listClientChartArtifacts,listEnrollmentReceipts,listClientAffiliations,listClientAgencyAffiliations])('recognizes a provider with an assigned supervision relationship',async handler=>{const req=request();req.user.role='provider';const res=response(),next=vi.fn();await handler(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.status).not.toHaveBeenCalled();expect(res.json).toHaveBeenCalled();});
it.each([listClientAffiliations,listClientAgencyAffiliations])('lets an assigned provider read affiliations without granting assignment editing',async handler=>{m.supervises.mockResolvedValue(false);m.assigned.mockResolvedValue(true);const req=request();req.user.role='provider';const res=response(),next=vi.fn();await handler(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.status).not.toHaveBeenCalled();expect(res.json).toHaveBeenCalled();});
