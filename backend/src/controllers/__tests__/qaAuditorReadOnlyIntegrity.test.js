import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  reconcileBooked: vi.fn(async () => []),
  reconcileIntakePlan: vi.fn(async () => {}),
  listWorkQueue: vi.fn(async () => [{ id: 1 }]),
  h0002Pending: vi.fn(async () => []),
  logAudit: vi.fn(async () => {})
}));

vi.mock('../../services/bookedSessionWorkQueue.service.js', () => ({
  reconcileBookedSessionWork: mocks.reconcileBooked
}));
vi.mock('../../services/intakeTreatmentPlanWork.service.js', () => ({
  reconcileIntakeTreatmentPlanWork: mocks.reconcileIntakePlan
}));
vi.mock('../../models/NoteAidWorkQueueItem.model.js', () => ({
  default: { listForUser: mocks.listWorkQueue }
}));
vi.mock('../../services/h0002TaskAccess.service.js', () => ({
  h0002TaskAccess: { pending: mocks.h0002Pending }
}));
vi.mock('../../services/auditEvent.service.js', () => ({
  logAuditEvent: mocks.logAudit
}));

import { listNoteAidWorkQueue } from '../noteAidWorkQueue.controller.js';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
}

describe('QA Auditor read-only data integrity on GET endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does NOT mutate clinical work queue when QA Auditor opens GET /api/clinical-notes/work-queue', async () => {
    const req = {
      user: { id: 9001, role: 'qa_auditor' },
      qaAuditor: { agencyId: 450, readOnly: true },
      query: {}
    };
    const res = makeRes();
    await listNoteAidWorkQueue(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.items).toEqual([{ id: 1 }]);
    expect(mocks.reconcileBooked).not.toHaveBeenCalled();
    expect(mocks.reconcileIntakePlan).not.toHaveBeenCalled();
  });

  it('preserves existing work-queue reconciliation for ordinary clinicians (regression)', async () => {
    const req = {
      user: { id: 1433, role: 'provider' },
      query: {}
    };
    const res = makeRes();
    await listNoteAidWorkQueue(req, res);

    expect(res.statusCode).toBe(200);
    expect(mocks.reconcileBooked).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileIntakePlan).toHaveBeenCalledTimes(1);
  });
});
