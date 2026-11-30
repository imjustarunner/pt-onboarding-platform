import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn(), getConnection: vi.fn() }, onTableWrite: vi.fn() }));
import { createAuricwellAgendaImporter } from '../auricwellAgendaImport.service.js';
import { parseAuricwellAgendaPaste, suggestAgendaLocation, matchAgendaClients } from '../../utils/auricwellAgendaPaste.js';
const actor = { id: 7, role: 'admin' };
const context = () => ({ agencyId: 2, providerId: 19, timeZone: 'America/Denver', provider: { id: 19, status: 'active' },
  services: [{ id: 8, name: 'Individual therapy', serviceCode: '90837', modality: 'TELEHEALTH' }],
  clients: [{ id: 41, full_name: 'Avery Hart', status: 'active', default_office_location_id: 91 }],
  locations: [
    { id: 6, name: 'Telehealth', place_of_service: '02', physical_office_location_id: 91, billing_office_location_id: 91 },
    { id: 7, name: "Telehealth - In Patient's Home", place_of_service: '10', physical_office_location_id: 90, billing_office_location_id: 90 },
    { id: 9, name: "Telehealth - In Patient's Home", place_of_service: '10', physical_office_location_id: 91, billing_office_location_id: 91 }
  ] });
let deps, service, saved;
beforeEach(() => {
  saved = new Map();
  deps = { loadContext: vi.fn(async () => context()), findExisting: vi.fn(async row => saved.get(row.source) || null), checkConflict: vi.fn(async () => {}),
    book: vi.fn(async ({ row }) => { const appointment = { id: saved.size + 100, source: row.source }; saved.set(row.source, appointment); return appointment; }),
    completeFacets: vi.fn(async ({ appointment }) => appointment), sameDay: vi.fn(async () => []), checkSchool: vi.fn(async () => ({ slotId: 11 })), linkSchool: vi.fn(async () => {}),
    lock: vi.fn(async (_, work) => work()), clientLock: vi.fn(async (_, work) => work()), sign: JSON.stringify, verify: JSON.parse, now: () => Date.parse('2026-11-30T08:00:00Z') };
  service = createAuricwellAgendaImporter(deps);
});
// Synthetic whole-page copy with the same preferred-name and link structure.
const linkedPaste = name => `[Print](https://example.test/agenda#)
- [Currently Displaying agenda view for Agenda](https://example.test/agenda#)
- [Agenda](https://example.test/agenda#)
- [Day](https://example.test/agenda#)
- [Week](https://example.test/agenda#)
- [Month](https://example.test/agenda#)
${['12/2', '12/9', '12/16', '12/23'].map(date => `
[**Wednesday ${date}**](https://example.test/agenda#)
**3:30 - 4:30PM**
[${name}](https://example.test/chart/synthetic): Therapy Session (90837) - Telehealth`).join('\n')}`;
const request = (name = 'Avery (Avery) Hart') => ({ agencyId: 2, providerId: 19, timeZone: 'America/Denver', weekStart: '2026-11-30', scheduleMode: 'recurring', untilDate: '2027-01-13', defaults: {}, text: linkedPaste(name) });

describe('linked agenda and preferred-name regression', () => {
  it('returns one weekly row with chart, service, home location and setting, stable through review, commit and retry', async () => {
    const input = request();
    const preview = await service.preview({ actor, input });
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0]).toMatchObject({ clientId: 41, clientInput: 'Avery (Avery) Hart', date: '2026-12-02', startTime: '15:30', endTime: '16:30',
      tenantServiceId: 8, serviceLocationId: 9, modality: 'TELEHEALTH', recurrence: 'WEEKLY', recurrenceSource: 'inferred',
      pastedDates: ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23'], errors: [] });
    expect(preview.rows[0].occurrenceDates).toHaveLength(7);
    expect(preview.summary).toMatchObject({ rows: 1, telehealthRows: 1, newAppointments: 7, blockedRows: 0 });
    const reviewed = await service.preview({ actor, input: { ...input, rows: preview.rows } });
    expect(reviewed.rows).toEqual(preview.rows);
    const commitInput = { ...input, rows: reviewed.rows, confirm: true, previewToken: reviewed.previewToken };
    let result;
    do { result = await service.commit({ actor, input: commitInput }); commitInput.previewToken = result.continuationToken; } while (result.hasMore);
    expect(result.complete).toBe(true);
    expect(deps.book).toHaveBeenCalledTimes(7);
    expect(deps.book.mock.calls.every(([{ row }]) => row.startAt.endsWith('22:30:00') && row.modality === 'TELEHEALTH')).toBe(true);
    expect((await service.preview({ actor, input })).summary).toMatchObject({ newAppointments: 0, existingAppointments: 7 });
  });
  it('groups the repeated source before chart matching and links the whole series after one choice', async () => {
    const ctx = context();
    deps.loadContext.mockResolvedValue({ ...ctx, clients: [...ctx.clients, { id: 42, full_name: 'Avery Hart', status: 'active' }] });
    const input = request();
    const preview = await service.preview({ actor, input });
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0]).toMatchObject({ clientId: null, tenantServiceId: 8, modality: 'TELEHEALTH', recurrence: 'WEEKLY', recurrenceSource: 'inferred' });
    expect(preview.previewToken).toBeNull();
    const resolved = await service.preview({ actor, input: { ...input, rows: preview.rows.map(row => ({ ...row, clientId: 41 })) } });
    expect(resolved.rows).toHaveLength(1);
    expect(resolved.rows[0]).toMatchObject({ recurrence: 'WEEKLY', serviceLocationId: 9, errors: [] });
  });
  it('shows one unlinked weekly row when the repeated source name is absent from the caseload', async () => {
    const input = request('Unmatched (Unmatched) Student');
    const preview = await service.preview({ actor, input });
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0]).toMatchObject({ clientId: null, clientCandidateIds: [], recurrence: 'WEEKLY', modality: 'TELEHEALTH', tenantServiceId: 8 });
    expect(preview.previewToken).toBeNull();
    expect(deps.book).not.toHaveBeenCalled();
    const linked = await service.preview({ actor, input: { ...input, rows: [{ ...preview.rows[0], clientId: 41 }] } });
    expect(linked.rows).toHaveLength(1);
    expect(linked.rows[0]).toMatchObject({ clientId: 41, recurrence: 'WEEKLY', serviceLocationId: 9, errors: [] });
  });
  it('recognizes an unmatched pattern even when another source name has a later appointment', async () => {
    const input = { ...request('Unknown Student'), text: `${linkedPaste('Unknown Student')}\nThursday 12/31\n3:30 - 4:30PM\nOther Student: Therapy Session (90837) - Telehealth` };
    const preview = await service.preview({ actor, input });
    expect(preview.rows).toHaveLength(2);
    expect(preview.rows[0]).toMatchObject({ clientId: null, recurrence: 'WEEKLY' });
    expect(preview.rows[1]).toMatchObject({ clientId: null, recurrence: 'ONCE' });
    expect(preview.previewToken).toBeNull();
  });
  it('keeps Once without recurring evidence and respects explicitly chosen Once', async () => {
    const input = { ...request(), text: 'Wednesday 12/2\n3:30 - 4:30PM\nAvery Hart: Therapy Session (90837) - Telehealth' };
    const preview = await service.preview({ actor, input });
    expect(preview.rows[0]).toMatchObject({ recurrence: 'ONCE', occurrenceDates: ['2026-12-02'], errors: [] });
    const manual = await service.preview({ actor, input: { ...request(), rows: ['2026-12-02', '2026-12-09'].map((date, i) => ({
      ...preview.rows[0], rowId: `manual-${i}`, date, recurrence: 'ONCE', recurrenceSource: 'manual' })) } });
    expect(manual.rows).toHaveLength(2);
    expect(manual.rows.every(row => row.recurrence === 'ONCE')).toBe(true);
  });
  it('keeps distinct time slots for the same client separate and preserves observed gaps', async () => {
    const rows = parseAuricwellAgendaPaste(linkedPaste('Avery Hart'), '2026-11-30');
    rows[2].startTime = '16:30'; rows[2].endTime = '17:30';
    rows[3].startTime = '16:30'; rows[3].endTime = '17:30';
    const result = await service.preview({ actor, input: { ...request(), rows: rows.map(row => ({ ...row, recurrenceSource: 'default' })) } });
    expect(result.rows).toHaveLength(3);
    expect(result.rows.filter(row => row.recurrence === 'WEEKLY')).toHaveLength(1);
  });
});

describe('client and service-location identity', () => {
  it('compares legal/preferred names without discarding demo qualifiers or resolving ambiguous charts', () => {
    const clients = [{ id: 1, full_name: 'Avery Hart' }, { id: 2, full_name: 'Avery Hart (DEMO)' }, { id: 3, full_name: 'Alex Hart' }];
    expect(matchAgendaClients(clients, 'Avery (Avery) Hart').map(c => c.id)).toEqual([1]);
    expect(matchAgendaClients(clients, 'Hart, Avery').map(c => c.id)).toEqual([1]);
    expect(matchAgendaClients(clients, 'Avery (Alex) Hart').map(c => c.id)).toEqual([1, 3]);
    expect(matchAgendaClients(clients, 'Avery Hart (DEMO)').map(c => c.id)).toEqual([2]);
    expect(matchAgendaClients(clients, 'Avery (QA) Hart')).toEqual([]);
    expect(matchAgendaClients([...clients, { id: 4, full_name: 'Avery Hart' }], 'Avery (Avery) Hart').map(c => c.id)).toEqual([1, 4]);
  });
  it('does not guess between different billing offices or modifiers, and preserves away-from-home POS', () => {
    const row = { locationInput: 'Telehealth' };
    const locations = [90, 91].map((office, index) => ({ id: 6 + index, name: 'Telehealth at home', place_of_service: '10', billing_office_location_id: office, physical_office_location_id: office }));
    expect(suggestAgendaLocation(row, locations, [])).toBeNull();
    expect(suggestAgendaLocation(row, locations, [], { preferredOfficeId: 91 }).id).toBe(7);
    expect(suggestAgendaLocation(row, locations, [], { preferredLocationId: 6 }).id).toBe(6);
    expect(suggestAgendaLocation(row, [locations[0], { ...locations[0], id: 8, default_modifiers: '["GT"]' }], [])).toBeNull();
    expect(suggestAgendaLocation(row, [{ id: 1, place_of_service: '02', name: 'Telehealth' }], [])).toBeNull();
    expect(suggestAgendaLocation({ locationInput: 'Telehealth - Away from home' }, [{ id: 1, place_of_service: '02' }], []).id).toBe(1);
  });
  it('allows a reviewed school correction and delegates missing affiliations to the confirmed import setup', async () => {
    const ctx = context();
    deps.loadContext.mockResolvedValue({ ...ctx, services: [{ id: 8, serviceCode: '90837', modality: 'EITHER' }],
      locations: [...ctx.locations, { id: 10, name: 'QA School', place_of_service: '03', school_organization_id: 70 }],
      schoolAssignments: [{ client_id: 41, organization_id: 70 }] });
    const input = { ...request(), scheduleMode: 'as_sent' };
    const preview = await service.preview({ actor, input });
    const row = { ...preview.rows[0], serviceLocationId: 10, locationOverride: true };
    const corrected = await service.preview({ actor, input: { ...input, rows: [row] } });
    expect(corrected.rows[0]).toMatchObject({ serviceLocationId: 10, modality: 'IN_PERSON', errors: [] });
    expect(corrected.rows[0].warnings.join(' ')).toContain('Reviewed location replaces');
    expect(corrected.summary.sameDayWarning).toBe(false);
    const notReviewed = await service.preview({ actor, input: { ...input, rows: [{ ...row, locationOverride: false, modality: 'IN_PERSON' }] } });
    expect(notReviewed.previewToken).toBeNull();
    deps.loadContext.mockResolvedValue({ ...await deps.loadContext(), schoolAssignments: [] });
    const unassigned = await service.preview({ actor, input: { ...input, rows: [row] } });
    expect(unassigned.rows[0].errors).toEqual([]);
    expect(deps.checkSchool).toHaveBeenLastCalledWith(expect.objectContaining({clientId:41,schoolId:70,allowImportSetup:true}));
  });
});
