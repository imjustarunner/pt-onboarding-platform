import { beforeEach, describe, it, expect, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../storage.service.js', () => ({ default: {} }));
vi.mock('../hiringWorkspace.service.js', () => ({ hiringWorkspaceCompanies: vi.fn() }));
vi.mock('../guardianIntakeEncryption.service.js', () => ({
  encryptGuardianIntake: vi.fn((v) => ({ encrypted: v })),
  decryptGuardianIntake: vi.fn((v) => (typeof v === 'string' ? JSON.parse(v).encrypted : v.encrypted))
}));

import {
  attachOnboardingStepEvidence,
  markOnboardingStepComplete,
  overrideOnboardingStep,
  readOnboardingStepEvidence
} from '../hireOnboardingStepActions.service.js';
import { applyOnboardingStepActions } from '../../utils/hireOnboardingStepActions.js';

async function makePdf(label) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(label);
  pdf.addPage();
  return Buffer.from(await pdf.save());
}

describe('Workflow B — onboarding step actions (Attach evidence, Mark complete, Override/waive)', () => {
  let db, d, user, journey, state, submissions, adminDocs, docSeq;

  beforeEach(() => {
    submissions = new Map();
    adminDocs = new Map();
    docSeq = 200;
    user = { id: 12, role: 'provider', status: 'ONBOARDING', is_active: 1, is_archived: 0 };
    journey = { onboarding_completed_at: null };
    state = {
      agency: { id: 2 },
      candidate: { status: 'ONBOARDING' },
      journey: {},
      workflow: {
        steps: {
          onboarding: [
            { key: 'task-401', required: true, title: 'Colorado FAMLI program notice (2026)', complete: false },
            { key: 'handbook', required: true, title: 'Review the workplace handbook', complete: false },
            { key: 'work-email', required: true, title: 'Choose your work username', complete: false }
          ]
        }
      }
    };

    db = {
      getConnection: vi.fn(async () => db),
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async (sql, params = []) => {
        if (sql.includes('JOIN user_agencies')) return [[{ role: 'provider', is_assistant_account: 0 }]];
        if (sql.includes('FOR UPDATE') && sql.includes('FROM users')) return [[user]];
        if (sql.includes('FROM hire_journeys')) return [[journey]];
        if (sql.includes('SELECT first_name')) return [[{ first_name: 'Taylor', last_name: 'Ops' }]];
        if (sql.includes('SELECT encrypted_value, completed_at FROM hire_portal_submissions')) {
          const row = submissions.get(params[1]);
          return [row ? [row] : []];
        }
        if (sql.includes('INSERT INTO user_admin_docs')) {
          const id = ++docSeq;
          adminDocs.set(id, { id, storage_path: params[3], note_text: params[2], original_name: params[4], user_id: params[0] });
          return [{ insertId: id }];
        }
        if (sql.includes("FROM user_admin_docs WHERE id = ? AND user_id = ? AND doc_type = 'onboarding_step_evidence'")) {
          const doc = adminDocs.get(Number(params[0]));
          return [doc && Number(doc.user_id) === Number(params[1]) ? [doc] : []];
        }
        if (sql.includes('INSERT INTO hire_portal_submissions')) {
          submissions.set(params[1], { encrypted_value: params[2], completed_at: params[3] });
          return [{ affectedRows: 1 }];
        }
        return [[]];
      })
    };

    d = {
      db,
      companies: vi.fn(async () => [{ id: 2 }]),
      state: vi.fn(async () => state),
      encrypt: (v) => ({ encrypted: v }),
      decrypt: (v) => (typeof v === 'string' ? JSON.parse(v).encrypted : v.encrypted),
      saveFile: vi.fn(async (_, name) => ({ relativePath: `admin_docs/${name}` })),
      deleteFile: vi.fn(),
      readFile: vi.fn(async () => Buffer.from('%PDF-1.5 evidence'))
    };
  });

  it('B1: attaches PDF evidence with checksum, actor, time, and history without marking complete or writing employee signature', async () => {
    const buffer = await makePdf('evidence-1');
    const res = await attachOnboardingStepEvidence(
      {
        actorUserId: 9,
        agencyId: 2,
        userId: 12,
        stepKey: 'task-401',
        reason: 'Verified physical copy signed during in-person orientation.',
        file: { buffer, mimetype: 'application/pdf', originalname: 'famli-copy.pdf' }
      },
      d
    );

    expect(res.ok).toBe(true);
    expect(res.action).toBe('attach_evidence');
    expect(res.signatureCreated).toBe(false);
    expect(res.acknowledgmentCreated).toBe(false);
    expect(res.evidence).toMatchObject({ documentId: 201, originalName: 'famli-copy.pdf', actorUserId: 9, actorName: 'Taylor Ops' });
    expect(res.evidence.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(res.history).toHaveLength(1);
    expect(res.history[0].type).toBe('staff_onboarding_evidence');

    // Applying evidence alone does NOT fabricate completion
    const saved = JSON.parse(d.decrypt(JSON.parse(submissions.get('staff-onboarding-action:task-401').encrypted_value)));
    const applied = applyOnboardingStepActions(state.workflow.steps.onboarding, {
      'onboarding:staff-onboarding-action:task-401': { completedAt: null, value: saved }
    });
    const target = applied.find((s) => s.key === 'task-401');
    expect(target.complete).toBe(false);
    expect(target.staffEvidence).toHaveLength(1);

    // Readable with exact agency ownership; rejected for wrong agency
    const pdf = await readOnboardingStepEvidence({ actorUserId: 9, agencyId: 2, userId: 12, documentId: 201 }, d);
    expect(pdf.filename).toBe('famli-copy.pdf');
    d.companies.mockResolvedValue([{ id: 6 }]);
    await expect(readOnboardingStepEvidence({ actorUserId: 9, agencyId: 6, userId: 12, documentId: 201 }, d)).rejects.toMatchObject({ status: 404 });
  });

  it('B2: marks an onboarding step complete with reason, actor, time, and history without writing employee acknowledgment', async () => {
    const res = await markOnboardingStepComplete(
      {
        actorUserId: 9,
        agencyId: 2,
        userId: 12,
        stepKey: 'handbook',
        reason: 'Reviewed signed handbook receipt archived in personnel file.'
      },
      d
    );

    expect(res.ok).toBe(true);
    expect(res.action).toBe('mark_complete');
    expect(res.decision).toMatchObject({ type: 'staff_onboarding_complete', active: true, actorUserId: 9, actorName: 'Taylor Ops' });
    expect(res.signatureCreated).toBe(false);
    expect(res.acknowledgmentCreated).toBe(false);
    expect(db.execute.mock.calls.some(([sql]) => /INSERT INTO signed_documents|INSERT INTO document_acknowledgments/.test(sql))).toBe(false);

    const saved = JSON.parse(d.decrypt(JSON.parse(submissions.get('staff-onboarding-action:handbook').encrypted_value)));
    const applied = applyOnboardingStepActions(state.workflow.steps.onboarding, {
      'onboarding:staff-onboarding-action:handbook': { completedAt: new Date(), value: saved }
    });
    expect(applied.find((s) => s.key === 'handbook').complete).toBe(true);
    expect(applied.find((s) => s.key === 'handbook').actualComplete).toBe(false);
  });

  it('B3: overrides/waives an onboarding step and revoking appends history without deleting prior events', async () => {
    const waived = await overrideOnboardingStep(
      {
        actorUserId: 9,
        agencyId: 2,
        userId: 12,
        stepKey: 'task-401',
        reason: 'Waived per HR policy for out-of-state remote contractor.'
      },
      d
    );
    expect(waived.decision).toMatchObject({ type: 'staff_onboarding_waiver', active: true });
    expect(waived.history).toHaveLength(1);

    const revoked = await overrideOnboardingStep(
      {
        actorUserId: 9,
        agencyId: 2,
        userId: 12,
        stepKey: 'task-401',
        reason: 'Employee relocated to Colorado; notice is now required.',
        revoke: true
      },
      d
    );
    expect(revoked.decision).toBeNull();
    expect(revoked.history).toHaveLength(2);
    expect(revoked.history[0].type).toBe('staff_onboarding_waiver');
    expect(revoked.history[1].type).toBe('staff_onboarding_waiver_revoked');

    const saved = JSON.parse(d.decrypt(JSON.parse(submissions.get('staff-onboarding-action:task-401').encrypted_value)));
    const applied = applyOnboardingStepActions(state.workflow.steps.onboarding, {
      'onboarding:staff-onboarding-action:task-401': { completedAt: null, value: saved }
    });
    expect(applied.find((s) => s.key === 'task-401').complete).toBe(false);
  });

  it('B4 & B5: rejects cross-company actor and unauthorized role with 403 and no write', async () => {
    d.companies.mockResolvedValue([{ id: 6 }]);
    await expect(
      markOnboardingStepComplete({ actorUserId: 9, agencyId: 2, userId: 12, stepKey: 'task-401', reason: 'Unauthorized company attempt.' }, d)
    ).rejects.toMatchObject({ status: 403 });

    d.companies.mockResolvedValue([{ id: 2 }]);
    await expect(
      overrideOnboardingStep({ actorUserId: 9, agencyId: 2, companyId: 6, userId: 12, stepKey: 'task-401', reason: 'Mismatched tenant company.' }, d)
    ).rejects.toMatchObject({ status: 403 });
    expect(db.getConnection).not.toHaveBeenCalled();
  });

  it('B6: rejects missing or too-short reason with 400 and no write', async () => {
    await expect(
      markOnboardingStepComplete({ actorUserId: 9, agencyId: 2, userId: 12, stepKey: 'task-401', reason: 'short' }, d)
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      overrideOnboardingStep({ actorUserId: 9, agencyId: 2, userId: 12, stepKey: 'task-401', reason: '' }, d)
    ).rejects.toMatchObject({ status: 400 });
    expect(db.getConnection).not.toHaveBeenCalled();
  });

  it('B7: refuses closed/completed onboarding package with 409 and no overwrite', async () => {
    journey.onboarding_completed_at = '2026-12-01 10:00:00';
    await expect(
      markOnboardingStepComplete({ actorUserId: 9, agencyId: 2, userId: 12, stepKey: 'task-401', reason: 'Attempting edit after close.' }, d)
    ).rejects.toMatchObject({ status: 409 });
    expect(submissions.size).toBe(0);

    journey.onboarding_completed_at = null;
    user.status = 'ACTIVE_EMPLOYEE';
    await expect(
      overrideOnboardingStep({ actorUserId: 9, agencyId: 2, userId: 12, stepKey: 'task-401', reason: 'Attempting edit on active employee.' }, d)
    ).rejects.toMatchObject({ status: 409 });
    expect(submissions.size).toBe(0);
  });
});
