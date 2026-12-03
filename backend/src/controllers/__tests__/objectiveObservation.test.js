import { beforeEach, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), create: vi.fn(), previous: vi.fn(), latest: vi.fn(), access: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../services/narrivaAccess.service.js',()=>({requireNarrivaClient:vi.fn(async()=>({id:7}))}));
vi.mock('../../models/ClinicalNoteDraft.model.js',()=>({default:{findByIdForUser:vi.fn(async()=>({client_id:7,agency_id:2}))}}));
vi.mock('../../services/clinicalEligibility.service.js', () => ({ default: { ensureAgencyAccess: m.access } }));
vi.mock('../../models/clinical/ClinicalTreatmentObjectiveRating.model.js', async original => ({ ...await original(), default: { create: m.create, findPreviousSession: m.previous, findLatestForDedupe: m.latest } }));
vi.mock('../../services/clinicalNoteCrypto.service.js', () => ({ maybeEncryptNotePayload: s => `encrypted:${s}`, maybeDecryptNotePayload: s => s?.replace(/^encrypted:/, '') }));
import { createObjectiveRating } from '../medicalBilling.controller.js';
const objective = { id: 9, agency_id: 2, client_id: 7, goal_id: 4, treatment_plan_id: 3, measurement_method: 'Alternate measure: weekly practice count' };
beforeEach(() => { vi.clearAllMocks(); m.execute.mockResolvedValue([[{ ...objective }]]); m.create.mockResolvedValue({ id: 17 }); m.previous.mockResolvedValue(null); m.latest.mockResolvedValue(null); });
async function save(body = {}) {
 const res = { status: vi.fn().mockReturnThis(), json: vi.fn() }, next = vi.fn();
 await createObjectiveRating({ user: { id: 12, role: 'provider' }, params: { objectiveId: 9 }, body: { agencyId: 2, clientId: 7, disposition: 'measured', notes: 'Practiced four times', ...body } }, res, next);
 return { res, next };
}
it('saves a measured observation encrypted without creating a scale or achievement', async () => {
 const { res, next } = await save(); expect(next).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(201);
 expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ notes: 'encrypted:Practiced four times', scaleValue: null, disposition: 'measured', progressLabel: null }));
 expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ suggestUpdateTreatmentPlan: false }));
});
it.each(['', 'x'.repeat(1001)])('rejects empty or oversized observations', async notes => { const { res } = await save({ notes }); expect(res.status).toHaveBeenCalledWith(400); expect(m.create).not.toHaveBeenCalled(); });
it('requires the objective to define an alternate measure', async () => { m.execute.mockResolvedValue([[{ ...objective, measurement_method: 'Scale 1–10', scale_start: 3, scale_target: 8 }]]); const { res } = await save(); expect(res.status).toHaveBeenCalledWith(400); expect(m.create).not.toHaveBeenCalled(); });
it('preserves client scope', async () => { const { res } = await save({ clientId: 8 }); expect(res.status).toHaveBeenCalledWith(403); expect(m.create).not.toHaveBeenCalled(); });
it('records changed observations but deduplicates identical retries', async () => {
 m.latest.mockResolvedValue({ id: 17, disposition: 'measured', notes: 'encrypted:Practiced twice' }); await save(); expect(m.create).toHaveBeenCalledTimes(1);
 m.create.mockClear(); m.latest.mockResolvedValue({ id: 18, disposition: 'measured', notes: 'encrypted:Practiced four times' }); const { res } = await save(); expect(res.status).toHaveBeenCalledWith(200); expect(m.create).not.toHaveBeenCalled();
});

it('binds corrected observations to the current author and unsigned draft',async()=>{
 m.execute.mockResolvedValueOnce([[objective]]).mockResolvedValueOnce([[]]);
 const {res,next}=await save({draftId:31});expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);
 expect(m.latest).toHaveBeenCalledWith(expect.objectContaining({draftId:31,ratedByUserId:12}));
});
it('rejects signed-draft edits even when the request omits its signed note id',async()=>{
 m.execute.mockResolvedValueOnce([[objective]]).mockResolvedValueOnce([[{id:41}]]);
 const {res}=await save({draftId:31});expect(res.status).toHaveBeenCalledWith(409);expect(m.create).not.toHaveBeenCalled();
});
