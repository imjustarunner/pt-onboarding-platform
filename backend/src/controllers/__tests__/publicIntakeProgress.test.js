import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../models/IntakeLink.model.js', () => ({ default: { findByPublicKey: vi.fn() } }));
vi.mock('../../models/IntakeSubmission.model.js', () => ({ default: { findBySessionToken: vi.fn(), updateById: vi.fn() } }));
vi.mock('../../services/clientRenewal.service.js', () => ({ findRenewalByPacketPublicKey: vi.fn(), findRenewalByDisclosurePublicKey: vi.fn() }));

import IntakeLink from '../../models/IntakeLink.model.js';
import IntakeSubmission from '../../models/IntakeSubmission.model.js';
import { savePublicIntakeProgress, getPublicIntakeProgress } from '../publicIntake.controller.js';

let submission, req, res, next;
beforeEach(() => {
  vi.resetAllMocks();
  submission = { id: 10, intake_link_id: 20, status: 'started', reminder_consent_status: 'agreed', intake_data: { existing: true } };
  IntakeLink.findByPublicKey.mockResolvedValue({ id: 20 });
  IntakeSubmission.findBySessionToken.mockImplementation(async () => submission);
  IntakeSubmission.updateById.mockResolvedValue({ id: 10 });
  req = { params: { publicKey: 'synthetic-link' }, query: { sessionToken: 'session-a' }, body: {
    sessionToken: 'session-a', step: 2, intakeData: { progressSnapshot: { sessionToken: 'session-a' },
      guardian: { email: ' Parent@Example.test ', firstName: ' Parent ' } }
  } };
  res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  next = vi.fn();
});

describe('public intake progress session isolation', () => {
  it('saves the matching session and updates consented reminder contact details', async () => {
    await savePublicIntakeProgress(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ ok: true, submissionId: 10 });
    const update = IntakeSubmission.updateById.mock.calls[0][1];
    expect(JSON.parse(update.intake_data)).toMatchObject({ existing: true, progressStep: 2, progressSnapshot: { sessionToken: 'session-a' } });
    expect(update).toMatchObject({ signer_email: 'parent@example.test', reminder_first_name: 'Parent' });
  });

  it('rejects another session snapshot without writing anything', async () => {
    req.body.intakeData.progressSnapshot.sessionToken = 'session-b';
    await savePublicIntakeProgress(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(IntakeSubmission.updateById).not.toHaveBeenCalled();
  });

  it('reports a lost guarded write as unsaved and acknowledges a concurrent final submission', async () => {
    submission.intake_data_hash = 'prior-hash';
    IntakeSubmission.updateById.mockResolvedValue(null);
    await savePublicIntakeProgress(req, res, next);
    expect(IntakeSubmission.updateById).toHaveBeenCalledWith(10, expect.any(Object), {
      draftSessionToken: 'session-a', expectedIntakeDataHash: 'prior-hash'
    });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).not.toHaveBeenCalledWith(expect.objectContaining({ ok: true }));

    IntakeSubmission.findBySessionToken.mockResolvedValueOnce(submission)
      .mockResolvedValueOnce({ ...submission, status: 'submitted' });
    await savePublicIntakeProgress(req, res, next);
    expect(res.json).toHaveBeenLastCalledWith({ ok: true, alreadyCompleted: true, submissionId: 10 });
  });

  it('does not return an already stored foreign snapshot', async () => {
    submission.intake_data = { progressSnapshot: { sessionToken: 'session-b' } };
    await getPublicIntakeProgress(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ intakeData: null }));
  });

  it.each([{}, { sessionToken: 'session-a' }])('allows legacy or matching snapshots: %j', async (snapshot) => {
    submission.intake_data = { progressSnapshot: snapshot };
    await getPublicIntakeProgress(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ intakeData: submission.intake_data }));
  });

  it('updates corrected signer email without granting reminder consent', async () => {
    submission.reminder_consent_status = 'declined';
    await savePublicIntakeProgress(req, res, next);
    expect(next).not.toHaveBeenCalled();
    const update = IntakeSubmission.updateById.mock.calls[0][1];
    expect(update.signer_email).toBe('parent@example.test');
    expect(update).not.toHaveProperty('reminder_first_name');
    expect(update).not.toHaveProperty('reminder_consent_status');
  });

  it('rejects a resume token belonging to another intake link', async () => {
    submission.intake_link_id = 99;
    await savePublicIntakeProgress(req, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(IntakeSubmission.updateById).not.toHaveBeenCalled();
  });

  it('never changes a completed submission', async () => {
    submission.status = 'submitted';
    await savePublicIntakeProgress(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(IntakeSubmission.updateById).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ alreadyCompleted: true }));
  });
});

vi.mock('../../services/coGuardianInvite.service.js', async importOriginal => ({
 ...(await importOriginal()), presentCoGuardianInvite: vi.fn(async row => ({ status: row.status, dependents: [{ id: 201 }] }))
}));
import pool from '../../config/database.js';
it('returns the second guardian context with the original saved agreements on a session-only return link', async () => {
 const token = 'second-parent-resume-session-123456789';
 submission.session_token = token; submission.co_guardian_invite_id = 18;
 req.query.sessionToken = token;
 IntakeLink.findByPublicKey.mockResolvedValue({ id: 20, agency_id: 2 });
 const snapshot = { sessionToken: token, embeddedSmartDisclosure: { signatureData: 'saved-signature' } };
 submission.intake_data = { progressSnapshot: snapshot };
 const invite = { id: 18, agency_id: 2, public_key: 'synthetic-link', status: 'pending', expires_at: new Date(Date.now()+86400000) };
 pool.execute.mockImplementation(async sql => [sql.includes('WHERE id = ?') ? [invite] : [{ id: 201 }]]);
 await getPublicIntakeProgress(req, res, next);
 expect(next).not.toHaveBeenCalled();
 expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ submissionId: 10, intakeData: { progressSnapshot: snapshot }, coGuardianInvite: { status: 'pending', dependents: [{ id: 201 }] } }));
 expect(IntakeSubmission.updateById).not.toHaveBeenCalled();
});
it('does not return a saved snapshot when the URL pairs it with another guardian invitation', async () => {
 submission.session_token = 'second-parent-resume-session-123456789'; submission.co_guardian_invite_id = 18;
 req.query.sessionToken = submission.session_token; req.query.coGuardianToken = 'different-invitation';
 IntakeLink.findByPublicKey.mockResolvedValue({ id: 20, agency_id: 2 });
 pool.execute.mockImplementation(async sql => [sql.includes('token_hash') ? [{ id: 19, agency_id: 2, public_key: 'synthetic-link', status: 'pending', expires_at: new Date(Date.now()+86400000) }] : []]);
 await getPublicIntakeProgress(req, res, next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
 expect(res.json).not.toHaveBeenCalled();
});

it('never restores a first-parent draft into a second-parent invitation URL', async () => {
 req.query.coGuardianToken = 'second-parent-invitation';
 await getPublicIntakeProgress(req, res, next);
 expect(res.status).toHaveBeenCalledWith(403);
 expect(res.json).toHaveBeenCalledWith({error:{message:'This saved enrollment does not belong to this guardian invitation.'}});
 expect(pool.execute).not.toHaveBeenCalled();
 expect(IntakeSubmission.updateById).not.toHaveBeenCalled();
});
