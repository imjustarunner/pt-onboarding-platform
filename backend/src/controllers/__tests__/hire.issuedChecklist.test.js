import {beforeEach, it, expect, vi} from 'vitest';
const m=vi.hoisted(()=>({auth:vi.fn(), agency:vi.fn(), user:vi.fn(), execute:vi.fn(), workflow:vi.fn(), extras:vi.fn(), tasks:vi.fn(), invites:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/User.model.js',()=>({default:{findById:m.user}}));
vi.mock('../prehirePortal.controller.js',()=>({findHirePortalAgency:m.agency}));
vi.mock('../../services/hireAgreementEvidence.service.js',()=>({authorizeHireEvidence:m.auth}));
vi.mock('../../services/hirePortalWorkflow.service.js',()=>({buildPortalWorkflow:m.workflow}));
vi.mock('../../services/hirePortalExtras.service.js',()=>({loadPortalPrehireExtras:m.extras}));
vi.mock('../../services/hireJourney.service.js',()=>({journeyTasks:m.tasks}));
vi.mock('../../services/hiringCandidateStage.service.js',()=>({getHireInvitations:m.invites}));
import { previewIssuedChecklist, recordPortalInteraction } from '../hireRecordPreview.controller.js';
const req={user:{id:3},params:{userId:'8'},query:{agencyId:'2'}};
let res,next;
beforeEach(()=>{
  vi.resetAllMocks();
  res={set:vi.fn().mockReturnThis(),json:vi.fn(),sendStatus:vi.fn()}; next=vi.fn();
  m.agency.mockResolvedValue({id:2});m.user.mockResolvedValue({id:8,status:'ONBOARDING'});
  m.tasks.mockResolvedValue([]);m.extras.mockResolvedValue({});m.invites.mockResolvedValue({});
  m.execute.mockImplementation(async sql=>[sql.includes('SUM(t.seconds)')?[{id:12,seconds:34}]:[]]);
  m.workflow.mockResolvedValue({progress:{onboarding:{completed:1,total:2}},steps:{onboarding:[
    {key:'guide',title:'Guide',learningId:12,complete:true,submission:{private:'employee only'}},
    {key:'doc',title:'Notice',task:{taskType:'document',id:15,status:'pending'}}]}});
});
it('previews the issued phase using read-only lookups and excludes employee submission values',async()=>{
  await previewIssuedChecklist(req,res,next);
  expect(next).not.toHaveBeenCalled();
  expect(m.extras).toHaveBeenCalledWith(expect.objectContaining({readOnly:true}));
  expect(res.json.mock.calls[0][0].items).toEqual([expect.objectContaining({activeSeconds:34,status:'Completed'}),expect.objectContaining({documentTaskId:15,activeSeconds:null,status:'Outstanding'})]);
  expect(JSON.stringify(res.json.mock.calls[0])).not.toContain('employee only');
  expect(m.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
it('rejects another portal company before fetching any workflow or activity',async()=>{
  m.agency.mockResolvedValue({id:9});await previewIssuedChecklist(req,res,next);
  expect(res.sendStatus).toHaveBeenCalledWith(404);expect(m.workflow).not.toHaveBeenCalled();expect(m.execute).not.toHaveBeenCalled();
});
it('writes employee interaction with the authorized portal subject and resolved company',async()=>{
  await recordPortalInteraction({portalUser:{id:8,status:'ONBOARDING'},hireAgencyId:2},res,next);
  expect(m.execute.mock.calls[0][1]).toEqual([8,2,JSON.stringify({surface:'hire_portal_interaction',stage:'ONBOARDING'})]);
  expect(res.sendStatus).toHaveBeenCalledWith(204);
});
