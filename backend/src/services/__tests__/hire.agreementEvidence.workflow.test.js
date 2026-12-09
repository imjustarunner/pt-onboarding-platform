import { beforeEach, describe, it, expect, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../storage.service.js', () => ({ default: {} }));
vi.mock('../hiringWorkspace.service.js', () => ({ hiringWorkspaceCompanies: vi.fn() }));
vi.mock('../guardianIntakeEncryption.service.js', () => ({
  encryptGuardianIntake: vi.fn((v) => ({ encrypted: v })),
  decryptGuardianIntake: vi.fn((v) => (typeof v === 'string' ? JSON.parse(v).encrypted : v.encrypted))
}));

import { recordHireAgreementEvidence, findActivePriorAgreementEvidence } from '../hireAgreementEvidence.service.js';

async function makePdf(label) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(label);
  pdf.addPage();
  return Buffer.from(await pdf.save());
}

describe('Workflow A — prior agreement attachment (versioning, idempotency, countersignature, pre-send)', () => {
  let db, d, state, user, submissions, adminDocs, docSeq;

  beforeEach(() => {
    submissions = new Map();
    adminDocs = [];
    docSeq = 100;
    user = { id: 7, role: 'provider', status: 'PROSPECTIVE', is_active: 1, is_archived: 0 };
    state = {
      agency: { id: 2 },
      workflow: {
        steps: {
          pre_hire: [
            { key: 'background', required: true, complete: false },
            { key: 'agreement', required: true, complete: false },
            { key: 'profile', required: true, complete: false }
          ]
        }
      },
      journey: {}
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
        if (sql.includes('SELECT first_name')) return [[{ first_name: 'Morgan', last_name: 'Reviewer' }]];
        if (sql.includes('SELECT step_key, encrypted_value FROM hire_portal_submissions') && sql.includes('FOR UPDATE')) {
          const row = submissions.get(params[1]);
          return [row ? [row] : []];
        }
        if (sql.includes('FROM hire_portal_submissions') && sql.includes('LIKE')) {
          return [[...submissions.values()]];
        }
        if (sql.includes('INSERT INTO user_admin_docs')) {
          const id = ++docSeq;
          adminDocs.push({ id, title: params[1], noteText: params[2], path: params[3], originalName: params[4] });
          return [{ insertId: id }];
        }
        if (sql.includes('INSERT INTO hire_portal_submissions')) {
          submissions.set(params[1], { step_key: params[1], encrypted_value: params[2], completed_at: new Date() });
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
      readFile: vi.fn(async () => Buffer.from('pdf'))
    };
  });

  it('A1 & A4 & A6: attaches prior agreement before send with checksum, version, date, uploader, time, without creating employee signature', async () => {
    const buffer = await makePdf('prior-v1');
    const res = await recordHireAgreementEvidence(
      {
        actorUserId: 3,
        agencyId: 2,
        userId: 7,
        reviewed: true,
        preSend: true,
        stepKey: 'agreement',
        templateId: 55,
        templateVersion: '2026-v1',
        signedDate: '2026-11-28',
        note: 'Signed before onboarding migration; verified complete PDF.',
        file: { buffer, mimetype: 'application/pdf', originalname: 'prior-v1.pdf' }
      },
      d
    );

    expect(res.ok).toBe(true);
    expect(res.signatureCreated).toBe(false);
    expect(res.evidence).toMatchObject({
      source: 'externally_signed',
      version: 1,
      templateId: 55,
      templateVersion: '2026-v1',
      signedDate: '2026-11-28',
      countersigned: false,
      uploaderUserId: 3,
      uploaderName: 'Morgan Reviewer',
      documentId: 101
    });
    expect(res.evidence.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(res.evidence.uploadedAt).toBeTruthy();

    // A4: only the agreement step has an override; other pre-hire steps remain untouched
    expect([...submissions.keys()]).toEqual(['staff-override:agreement']);

    // A6: no employee signature or acknowledgment created
    expect(db.execute.mock.calls.some(([sql]) => /INSERT INTO signed_documents|INSERT INTO document_acknowledgments|UPDATE tasks|UPDATE users/.test(sql))).toBe(false);

    // Active prior agreement evidence is discoverable for sendPreHire signature suppression
    const active = await findActivePriorAgreementEvidence({ userId: 7, agencyId: 2 }, d);
    expect(active?.evidence?.documentId).toBe(101);
  });

  it('A2: duplicate retry with the exact same PDF and issued binding is idempotent (no second doc or history)', async () => {
    const buffer = await makePdf('idempotent-pdf');
    const input = {
      actorUserId: 3,
      agencyId: 2,
      userId: 7,
      reviewed: true,
      preSend: true,
      templateId: 55,
      templateVersion: '2026-v1',
      signedDate: '2026-11-28',
      note: 'Reviewed complete prior agreement PDF.',
      file: { buffer, mimetype: 'application/pdf', originalname: 'same.pdf' }
    };

    const first = await recordHireAgreementEvidence(input, d);
    const second = await recordHireAgreementEvidence(input, d);

    expect(first.evidence.documentId).toBe(101);
    expect(second.ok).toBe(true);
    expect(second.idempotent).toBe(true);
    expect(second.duplicate).toBe(true);
    expect(second.evidence.documentId).toBe(101);
    expect(d.saveFile).toHaveBeenCalledTimes(1);
    expect(adminDocs).toHaveLength(1);

    const saved = JSON.parse(d.decrypt(JSON.parse(submissions.get('staff-override:agreement').encrypted_value)));
    expect(saved.history).toHaveLength(1);
    expect(saved.versions).toHaveLength(1);
  });

  it('A3 & A5: attaches a second agreement version while preserving prior version and recording explicit countersignature state', async () => {
    const pdf1 = await makePdf('v1');
    const pdf2 = await makePdf('v2-countersigned');

    const v1 = await recordHireAgreementEvidence(
      {
        actorUserId: 3,
        agencyId: 2,
        userId: 7,
        reviewed: true,
        preSend: true,
        templateId: 55,
        templateVersion: '2026-v1',
        signedDate: '2026-11-20',
        countersigned: false,
        note: 'Initial signed employment agreement copy.',
        file: { buffer: pdf1, mimetype: 'application/pdf', originalname: 'v1.pdf' }
      },
      d
    );
    expect(v1.evidence.version).toBe(1);
    expect(v1.evidence.countersigned).toBe(false);

    const v2 = await recordHireAgreementEvidence(
      {
        actorUserId: 3,
        agencyId: 2,
        userId: 7,
        reviewed: true,
        preSend: true,
        templateId: 55,
        templateVersion: '2026-v2',
        signedDate: '2026-12-01',
        countersigned: true,
        supersedeVersion: true,
        note: 'Updated countersigned employment agreement v2.',
        file: { buffer: pdf2, mimetype: 'application/pdf', originalname: 'v2.pdf' }
      },
      d
    );

    expect(v2.evidence.version).toBe(2);
    expect(v2.evidence.countersigned).toBe(true);
    expect(v2.versions).toHaveLength(2);
    expect(v2.versions[0].documentId).toBe(101);
    expect(v2.versions[1].documentId).toBe(102);
    expect(adminDocs).toHaveLength(2);

    const saved = JSON.parse(d.decrypt(JSON.parse(submissions.get('staff-override:agreement').encrypted_value)));
    expect(saved.history).toHaveLength(2);
    expect(saved.versions).toHaveLength(2);
  });
});
