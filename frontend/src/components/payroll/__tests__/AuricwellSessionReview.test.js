import { flushPromises, mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import api from '../../../services/api';
import Review from '../AuricwellSessionReview.vue';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const draft = {
  sessionId: 11,
  clinicalStatus: 'Draft',
  providerName: 'Synthetic reviewer',
  userId: 45,
  clientId: 5,
  serviceDate: '2026-12-02',
  serviceCode: '90834',
  problems: [],
  otherPay: [],
  siblings: [],
  candidates: [],
  lastRevision: 0,
  evidence: 'version',
  documentedUnits: 4,
};
it('keeps a missing report visible, never prefills billable units as pay units, and saves an unpaid draft', async () => {
  const review = { enabled: true, items: [draft], exceptions: [], hasImport: false };
  api.get.mockResolvedValue({ data: review });
  api.post.mockResolvedValue({
    data: { ...review, items: [{ ...draft, decision: 'defer', lastRevision: 1 }] },
  });
  const w = mount(Review, { props: { periodId: 51 } });
  await flushPromises();
  expect(w.text()).toContain('Waiting for this employer');
  await w.get('form select').setValue('pay');
  expect(w.get('input[type=number]').element.value).toBe('');
  await w.get('form select').setValue('defer');
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith(
    '/payroll/periods/51/auricwell-sessions',
    expect.objectContaining({ sessionId: 11, disposition: 'defer', lastRevision: 0, evidence: 'version' }),
  );
  expect(w.text()).toContain('0 services need review');
  expect(w.find('form').exists()).toBe(false);
  expect(w.emitted('readiness').at(-1)[0]).toMatchObject({ periodId: 51, ready: true });
  w.unmount();
});
it('displays previously posted allocations read-only', async () => {
  api.get.mockResolvedValue({
    data: { enabled: true, locked: true, items: [{ ...draft, decision: 'pay' }], exceptions: [] },
  });
  const w = mount(Review, { props: { periodId: 52 } });
  await flushPromises();
  expect(w.text()).toContain('Posted AuricWell allocations');
  expect(w.find('form').exists()).toBe(false);
  w.unmount();
});

it('uses documented minutes for H0032 even when the billing unit count is one', async () => {
  const timed = {
    ...draft,
    minuteBased: true,
    serviceCode: 'H0032',
    documentedUnits: 1,
    documentedMinutes: 43,
  };
  api.get.mockResolvedValue({ data: { enabled: true, items: [timed], exceptions: [], hasImport: true } });
  const w = mount(Review, { props: { periodId: 53 } });
  await flushPromises();
  await w.get('form select').setValue('pay');
  expect(w.text()).toContain('43 payroll minutes');
  expect(w.text()).not.toContain('Verified payroll units');
  await w.get('form input[type=checkbox]').setValue(true);
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith(
    '/payroll/periods/53/auricwell-sessions',
    expect.objectContaining({ sessionId: 11, actualMinutes: 43, disposition: 'pay' }),
  );
  w.unmount();
});
it('shows the reason for an automatic skip and blocks a second payroll election', async () => {
  api.get.mockResolvedValue({
    data: {
      enabled: true,
      items: [{ ...draft, automaticMatch: true, decision: 'import' }],
      exceptions: [],
      hasImport: true,
    },
  });
  const w = mount(Review, { props: { periodId: 54 } });
  await flushPromises();
  expect(w.find('details').exists()).toBe(false);
  await w.get('input[type=checkbox]').setValue(true);
  expect(w.text()).toContain('Covered by finalized TherapyNotes service');
  expect(w.find('form').exists()).toBe(false);
  w.unmount();
});
it('opens a coded service report with all three status counts and filters claim-linked services', async () => {
  api.get
    .mockResolvedValueOnce({ data: { enabled: true, items: [], exceptions: [], hasImport: true } })
    .mockResolvedValueOnce({
      data: {
        enabled: true,
        hasImport: true,
        start: '2026-11-30',
        end: '2026-12-04',
        billingRows: [],
        exceptions: [],
        details: [
          { ...draft, sessionId: 1, provider: 'Provider A', noteStatus: 'Draft', hasClaim: true },
          { ...draft, sessionId: 2, provider: 'Provider A', noteStatus: 'Finalized', hasClaim: false },
        ],
      },
    });
  const w = mount(Review, { props: { periodId: 55 } });
  await flushPromises();
  await w
    .findAll('button')
    .find((b) => b.text() === 'View service report')
    .trigger('click');
  await flushPromises();
  const cells = () =>
    w
      .findAll('table')[0]
      .findAll('tbody tr')
      .map((row) =>
        row
          .findAll('td')
          .slice(-2)
          .map((td) => td.text()),
      );
  expect(cells()).toEqual([
    ['No note', '0'],
    ['Draft', '1'],
    ['Finalized', '1'],
  ]);
  await w.get('input[type=checkbox]').setValue(true);
  expect(cells().at(-1)).toEqual(['Finalized', '0']);
  w.unmount();
});

it('shows patient-safe match evidence only on the unresolved services and previews a separate payroll', async () => {
  const matched = {
    ...draft,
    decision: null,
    needsAttention: true,
    candidates: [
      {
        id: 77,
        sourceRow: 4,
        clientReference: 'Client unconfirmed',
        providerName: 'Synthetic reviewer',
        serviceDate: '2026-12-02',
        code: '90834',
        units: 1,
        payable: true,
        status: 'FINALIZED',
        periodStatus: 'current',
      },
    ],
  };
  api.get
    .mockResolvedValueOnce({
      data: {
        enabled: true,
        items: [matched, { ...draft, sessionId: 12, decision: 'defer' }],
        exceptions: [],
        hasImport: true,
        noNoteServices: [{ ...draft, sessionId: 13, clinicalStatus: 'No note', decision: 'unpaid' }],
      },
    })
    .mockResolvedValueOnce({
      data: { enabled: true, baselineImportId: 7, hasImport: true, rows: [{ outcome: 'Held unpaid' }] },
    });
  const w = mount(Review, { props: { periodId: 55 } });
  await flushPromises();
  expect(w.findAll('details > summary').filter((s) => s.text().includes('Synthetic reviewer'))).toHaveLength(
    1,
  );
  expect(w.text()).toContain('Verify client identity');
  expect(w.text()).toContain('No note 1');
  expect(w.text()).toContain('File line 4');
  await w
    .findAll('button')
    .find((b) => b.text() === 'Preview supplemental services')
    .trigger('click');
  await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/payroll/periods/55/auricwell-service-report', {
    params: { view: 'supplemental' },
  });
  expect(w.text()).toContain('Download comparison CSV');
  expect(w.text()).toContain('Held unpaid');
  w.unmount();
});

it('lets payroll hold a finalized multi-note encounter or verify one visit after comparing the notes', async () => {
  const note = { id: 21, userId: draft.userId, type: 'PROGRESS_NOTE', status: 'Finalized',
    serviceDate: draft.serviceDate, serviceCode: draft.serviceCode };
  const item = { ...draft, clinicalStatus: 'Finalized', decision: null, needsAttention: true, canHoldForReview: true,
    noteReview: { canVerifyOneVisit: true, notes: [note, { ...note, id: 22 }] },
    otherPay: [{ kind: 'carryover', service_code: '90834', quantity: 8 }] };
  const result = { enabled: true, items: [item], exceptions: [], hasImport: true };
  api.get.mockResolvedValue({ data: result });
  api.post.mockResolvedValue({ data: { ...result, items: [{ ...item, decision: 'defer', needsAttention: false,
    serviceContext: { payrollHoldReason: 'service_review' } }] } });
  const w = mount(Review, { props: { periodId: 91 } });
  await flushPromises();
  const select = w.get('form select');
  expect(w.text()).toContain('Note #22');
  await select.setValue('pay');
  expect(w.get('form input[type=number]').element.value).toBe('1');
  expect(w.get('form input[type=number]').element.readOnly).toBe(true);
  const acknowledgments = w.findAll('form input[type=checkbox]');
  expect(acknowledgments).toHaveLength(2);
  await Promise.all(acknowledgments.map(box => box.setValue(true)));
  await select.setValue('defer');
  const confirmHold = w.get('form input[type=checkbox]');
  expect(confirmHold.element.checked).toBe(false);
  await confirmHold.setValue(true);
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/payroll/periods/91/auricwell-sessions',
    expect.objectContaining({ disposition: 'defer', confirmOneVisit: false, confirmDistinct: true }));
  expect(w.emitted('readiness').at(-1)[0]).toMatchObject({ ready: true, pendingCount: 0 });
  w.unmount();
});
