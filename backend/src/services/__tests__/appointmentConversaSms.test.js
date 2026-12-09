import { describe, expect, it, vi } from 'vitest';
import { appointmentConversaText } from '../appointmentConversaSms.service.js';

vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));

const input = { user: { id: 11, role: 'provider' }, agencyId: 6, appointmentId: 21, clientId: 31 };
const to = '+12025550121';
const from = '+12025550122';
const selection = { recipientId: 41, phone: to, from, numberId: 51 };

function fixture() {
  return {
    authorize: vi.fn().mockResolvedValue({ id: 21, agencyId: 6 }),
    participants: vi.fn().mockResolvedValue([{ clientId: 31 }]),
    membership: vi.fn().mockResolvedValue(true),
    agency: vi.fn().mockResolvedValue({ feature_flags: { smsNumbersEnabled: true } }),
    clientRecord: vi.fn().mockResolvedValue({ full_name: 'Example Student', contact_phone: to }),
    guardians: vi.fn().mockResolvedValue([{ guardian_user_id: 41, first_name: 'Example', last_name: 'Guardian', phone: to }]),
    family: vi.fn().mockResolvedValue({ recipients: [{ userId: 41, role: 'guardian', phone: to }] }),
    preview: vi.fn().mockResolvedValue({ to, from, numberId: 51 })
  };
}

describe('appointment Conversa texting', () => {
  it('offers the authorized guardian and exact agency care number even if the same phone appears on the chart', async () => {
    const d = fixture();
    const result = await appointmentConversaText(input, d);
    expect(result.method).toEqual({ id: 'sms', available: true });
    expect(result.recipients).toEqual([{ id: 41, name: 'Example Guardian', phone: to, from, numberId: 51 }]);
    expect(d.preview).toHaveBeenCalledExactlyOnceWith({
      userId: 11, clientId: 31, guardianUserId: 41, appointmentAgencyId: 6,
      body: 'Text eligibility check', preview: true, expectedTextDestination: { to, recipientId: 41 }
    });
    expect(await appointmentConversaText({ ...input, selection }, d)).toMatchObject(result.recipients[0]);
  });

  it.each([
    [{ ...input, agencyId: 2 }, 403],
    [{ ...input, clientId: 32 }, 403],
    [{ ...input, selection: { ...selection, phone: '+12025550123' } }, 409],
    [{ ...input, selection: { ...selection, numberId: 52 } }, 409],
    [{ ...input, selection: { ...selection, recipientId: 42 } }, 409]
  ])('rejects a mismatched appointment, agency or recipient (%j)', async (request, status) => {
    await expect(appointmentConversaText(request, fixture())).rejects.toMatchObject({ status });
  });

  it('explains disabled agency settings and missing phones before any delivery check', async () => {
    const d = fixture();
    d.agency.mockResolvedValueOnce({ feature_flags: {} });
    expect((await appointmentConversaText(input, d)).method).toMatchObject({ available: false, reason: expect.stringContaining('turned off') });
    d.family.mockResolvedValueOnce({ recipients: [] });
    d.clientRecord.mockResolvedValueOnce({ full_name: 'Example Student', contact_phone: 'invalid' });
    expect((await appointmentConversaText(input, d)).method).toMatchObject({ available: false, reason: expect.stringContaining('verified phone') });
    expect(d.preview).not.toHaveBeenCalled();
  });

  it('rechecks consent on dispatch after showing an eligible recipient', async () => {
    const d = fixture();
    expect((await appointmentConversaText(input, d)).method.available).toBe(true);
    d.preview.mockRejectedValue(Object.assign(new Error('The recipient opted out.'), { status: 403 }));
    await expect(appointmentConversaText({ ...input, selection }, d)).rejects.toMatchObject({ status: 409, message: 'The recipient opted out.' });
  });
});
