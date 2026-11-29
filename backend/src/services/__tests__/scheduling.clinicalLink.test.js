vi.mock('../clientEnrollmentStatus.service.js',()=>({reconcileClientEnrollmentStatus:vi.fn(async()=>({changed:false})),reconcileAppointmentEnrollmentStatuses:vi.fn()}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/Appointment.model.js', () => ({ default: { findById: vi.fn(), getBilling: vi.fn(), listParticipants: vi.fn(), update: vi.fn() } }));
vi.mock('../../models/Client.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../../models/clinical/ClinicalSession.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../appointmentContext.service.js', () => ({ ensureAppointmentContext: vi.fn() }));
vi.mock('../../models/AgencyServiceLocation.model.js', () => ({ default: { findById: vi.fn() } }));
import AgencyServiceLocation from '../../models/AgencyServiceLocation.model.js';
import pool from '../../config/database.js';
import clinicalPool from '../../config/clinicalDatabase.js';
import Appointment from '../../models/Appointment.model.js';
import Client from '../../models/Client.model.js';
import ClinicalSession from '../../models/clinical/ClinicalSession.model.js';
import { ensureAppointmentContext } from '../appointmentContext.service.js';
import { ensureAppointmentClinicalLink, assertAppointmentClients } from '../appointmentClinicalLink.service.js';
describe('appointment clinical linkage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Appointment.getBilling.mockResolvedValue(null);
    Appointment.findById.mockResolvedValue({ id: 3, agencyId: 1, providerUserId: 9, modality: 'TELEHEALTH',
      startAt: '2026-09-01 18:00:00', endAt: '2026-09-01 19:00:00', serviceCode: '90837' });
    Appointment.listParticipants.mockResolvedValue([{ clientId: 2, role: 'client' }]);
    Client.findById.mockResolvedValue({ id: 2, agency_id: 1, client_type: 'clinical' });
    pool.execute.mockResolvedValue([[]]);
    clinicalPool.execute.mockImplementation(async (sql, params) => sql.includes('SELECT *')
      ? [[{ id: 20 + params[1], client_id: params[1] }]] : [{ affectedRows: 1 }]);
  });
  it('creates a clinical session without requiring an office reservation', async () => {
    expect(await ensureAppointmentClinicalLink(3, 9)).toEqual([{ id: 22, client_id: 2 }]);
    expect(Appointment.update).toHaveBeenCalledWith(3, { clinicalSessionId: 22 });
    expect(clinicalPool.execute.mock.calls[0][0]).toContain('ON DUPLICATE KEY UPDATE');
  });
  it('blocks a completed import receipt until its encounter belongs to the same client, practice and appointment', async () => {
    await expect(ensureAppointmentClinicalLink(3,9,{requiredClientId:2})).rejects.toMatchObject({status:409});
    clinicalPool.execute.mockImplementation(async sql=>sql.includes('SELECT *')?[[{id:22,client_id:2,agency_id:1,appointment_id:3,provider_user_id:9}]]:[{}]);
    await expect(ensureAppointmentClinicalLink(3,9,{requiredClientId:2})).resolves.toMatchObject([{id:22}]);
  });
  it('keeps self-pay-only clinical notes linked with insurance claims blocked from insertion', async () => {
    Appointment.getBilling.mockResolvedValue({ settlementMode: 'self_pay_only' });
    await ensureAppointmentClinicalLink(3, 9);
    const [sql, values] = clinicalPool.execute.mock.calls[0];
    expect(sql).toContain('claim_blocked_reason');
    expect(values.at(-2)).toMatch(/^SELF_PAY_ONLY:/);
    expect(sql.match(/\?/g).length).toBe(values.length);
    expect(Appointment.update).toHaveBeenCalledWith(3, { clinicalSessionId: 22 });
  });
  it('blocks claims for office sessions that do not yet carry appointment_id', async () => {
    Appointment.findById.mockResolvedValue({ id: 3, agencyId: 1, providerUserId: 9, officeEventId: 7 });
    Appointment.getBilling.mockResolvedValue({ settlementMode: 'self_pay_only' });
    ensureAppointmentContext.mockResolvedValue({ ensured: true, context: { clinicalSessionId: 22 } });
    ClinicalSession.findById.mockResolvedValue({ id: 22, appointment_id: 3, office_event_id: 7, agency_id: 1, client_id: 2, provider_user_id: 9 });
    await ensureAppointmentClinicalLink(3, 9);
    expect(clinicalPool.execute).toHaveBeenCalledWith('UPDATE clinical_sessions SET claim_blocked_reason = ? WHERE id = ? AND agency_id = ?', [expect.stringMatching(/^SELF_PAY_ONLY:/), 22, 1]);
  });
  it('retains clinical documentation for a prepaid counseling package and blocks insurance', async () => {
    const appointment = await Appointment.findById();
    Appointment.findById.mockResolvedValue({ ...appointment, businessType: 'mental_health', packageEntitlementId: 6 });
    Appointment.getBilling.mockResolvedValue({ settlementMode: 'package' });
    await ensureAppointmentClinicalLink(3, 9);
    expect(Appointment.update).toHaveBeenCalledWith(3, { clinicalSessionId: 22 });
    expect(clinicalPool.execute.mock.calls[0][1].at(-2)).toMatch(/Prepaid package/);
  });
  it('creates separate client contexts for a group', async () => {
    Appointment.listParticipants.mockResolvedValue([{ clientId: 2, role: 'client' }, { clientId: 4, role: 'client' }]);
    expect((await ensureAppointmentClinicalLink(3, 9)).map((row) => row.client_id)).toEqual([2, 4]);
  });
  it('preserves the selected school location and its billing address', async () => {
    const appointment = await Appointment.findById();
    Appointment.findById.mockResolvedValue({ ...appointment, serviceLocationId: 6, sourceTimezone: 'America/Chicago' });
    AgencyServiceLocation.findById.mockResolvedValue({ id: 6, agency_id: 1, place_of_service: '03', billing_office_location_id: 7 });
    await ensureAppointmentClinicalLink(3, 9);
    const [sql, values] = clinicalPool.execute.mock.calls[0];
    expect(values[5]).toBe('America/Chicago');
    expect(values.slice(-5)).toEqual([6, 7, '03', null, 0]);
    expect(sql.match(/\?/g).length).toBe(values.length);
  });
  it('carries scheduled audio-only delivery into a new or refreshed clinical note', async () => {
    const appointment = await Appointment.findById();
    Appointment.findById.mockResolvedValue({ ...appointment, audioOnly: true, serviceLocationId: 6 });
    AgencyServiceLocation.findById.mockResolvedValue({ id: 6, agency_id: 1, place_of_service: '10', billing_office_location_id: 7 });
    await ensureAppointmentClinicalLink(3, 9);
    const [sql, values] = clinicalPool.execute.mock.calls[0];
    expect(JSON.parse(values[12])).toMatchObject({ scheduledAudioOnly: true });
    expect(sql).toContain("'$.scheduledAudioOnly', ?");
    expect(values.slice(-5)).toEqual([6, 7, '10', null, 1]);
  });
  it('rejects a location belonging to another agency', async () => {
    const appointment = await Appointment.findById();
    Appointment.findById.mockResolvedValue({ ...appointment, serviceLocationId: 6 });
    AgencyServiceLocation.findById.mockResolvedValue({ id: 6, agency_id: 99 });
    await expect(ensureAppointmentClinicalLink(3, 9)).rejects.toThrow('does not belong');
    expect(clinicalPool.execute).not.toHaveBeenCalled();
  });
  it('rejects clients outside the appointment agency before creating records', async () => {
    Client.findById.mockResolvedValue({ id: 2, agency_id: 99, client_type: 'clinical' });
    await expect(ensureAppointmentClinicalLink(3, 9)).rejects.toThrow('not assigned');
    expect(clinicalPool.execute).not.toHaveBeenCalled();
  });
  it('does not create medical billing records for a tutoring package', async () => {
    Appointment.findById.mockResolvedValue({ id: 3, agencyId: 1, packageEntitlementId: 7, businessType: 'tutoring' });
    expect(await ensureAppointmentClinicalLink(3, 9)).toEqual([]);
    expect(clinicalPool.execute).not.toHaveBeenCalled();
  });
  it.each(['school', 'clinical'])('allows an assigned %s client at an office, virtually, and at their school', async clientType => {
    Client.findById.mockResolvedValue({ id: 2, agency_id: 1, provider_id: 9, client_type: clientType });
    for (const location of [null, { id: 6, agency_id: 1, place_of_service: '11' }, { id: 7, agency_id: 1, place_of_service: '10' }]) {
      AgencyServiceLocation.findById.mockResolvedValue(location);
      await expect(assertAppointmentClients(1, [{ clientId: 2 }], { providerUserId: 9, serviceLocationId: location?.id })).resolves.toHaveLength(1);
    }
    expect(pool.execute).not.toHaveBeenCalled();
    AgencyServiceLocation.findById.mockResolvedValue({ id: 8, agency_id: 1, school_organization_id: 30, place_of_service: '03' });
    pool.execute.mockResolvedValue([[{ allowed: 1 }]]);
    await expect(assertAppointmentClients(1, [{ clientId: 2 }], { providerUserId: 9, serviceLocationId: 8 })).resolves.toHaveLength(1);
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('client_organization_assignments'), [2, 30]);
  });
  it('accepts active additional provider assignments across settings', async () => {
    Client.findById.mockResolvedValue({ id: 2, agency_id: 1, provider_id: 8, client_type: 'school' });
    pool.execute.mockResolvedValue([[{ allowed: 1 }]]);
    await expect(assertAppointmentClients(1, [{ clientId: 2 }], { providerUserId: 9 })).resolves.toHaveLength(1);
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('is_active = TRUE'), [2, 9]);
  });
  it('accepts a provider assigned through an active service enrollment in this agency', async () => {
    pool.execute.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ allowed: 1 }]]);
    await expect(assertAppointmentClients(1, [{ clientId: 2 }], { providerUserId: 9 })).resolves.toHaveLength(1);
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('client_service_enrollments'), [2, 1, 9]);
  });
  it.each([null, 6, 7])('rejects an unassigned provider regardless of location %s', async serviceLocationId => {
    AgencyServiceLocation.findById.mockResolvedValue({ agency_id: 1, place_of_service: serviceLocationId === 7 ? '10' : '11' });
    await expect(assertAppointmentClients(1, [{ clientId: 2 }], { providerUserId: 99, serviceLocationId })).rejects.toThrow('not assigned to this provider');
  });
  it('rejects an unrelated school even for the assigned provider and checks every group participant', async () => {
    Client.findById.mockResolvedValue({ id: 2, agency_id: 1, provider_id: 9, client_type: 'school' });
    AgencyServiceLocation.findById.mockResolvedValue({ agency_id: 1, school_organization_id: 30, place_of_service: '03' });
    await expect(assertAppointmentClients(1, [{ clientId: 2 }], { providerUserId: 9, serviceLocationId: 8 })).rejects.toThrow('not assigned to this school');
    pool.execute.mockResolvedValueOnce([[{ allowed: 1 }]]).mockResolvedValueOnce([[]]);
    await expect(assertAppointmentClients(1, [{ clientId: 2 }, { clientId: 4 }], { providerUserId: 9, serviceLocationId: 8 })).rejects.toThrow('not assigned to this school');
  });
});
