import { readFile } from 'node:fs/promises';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';
import { describe, expect, it, vi } from 'vitest';
import { tutoringRoomAddresses } from '../tutoringRoomAddress.service.js';
vi.mock('../bookedTutoringRoom.service.js', () => ({ bookedTutoringAccess: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: {} }));

function fixture() {
  const records = new Map();
  const db = {
    execute: vi.fn(async (sql, [value, ref]) => {
      if (sql.startsWith('INSERT')) {
        if (!records.has(value)) records.set(value, ref);
        return [{}];
      }
      if (sql.startsWith('SELECT room_ref'))
        return [[...(records.has(value) ? [{ room_ref: records.get(value) }] : [])]];
      for (const [id, address] of records) if (address === value) return [[{ appointment_id: id }]];
      return [[]];
    }),
  };
  const authorize = vi.fn(async (req, id) => {
    if (req.user.id !== 7) throw Object.assign(new Error('Access denied'), { status: 403 });
    return { nluVideoChoice: true, appointment: { id, agencyId: 453 } };
  });
  return { service: tutoringRoomAddresses({ db, authorize }), db };
}
const staff = { user: { id: 7 }, query: { agencyId: 453 } };
describe('booked room navigation', () => {
  it('retains a stable random address for a booking and distinct addresses for different bookings', async () => {
    const { service } = fixture();
    const [one, again] = await Promise.all([service.issue(staff, 1), service.issue(staff, 1)]);
    expect(one).toEqual(again);
    expect(one.roomRef).toMatch(/^[a-f0-9]{48}$/);
    expect(await service.issue(staff, 2)).not.toEqual(one);
    expect(await service.resolve(staff, one.roomRef)).toEqual({ appointmentId: 1 });
  });
  it('requires authorization on issuance and resolution and checks the agency', async () => {
    const { service, db } = fixture();
    const other = { user: { id: 8 } };
    await expect(service.issue(other, 1)).rejects.toMatchObject({ status: 403 });
    expect(db.execute).not.toHaveBeenCalled();
    const { roomRef } = await service.issue(staff, 1);
    await expect(service.resolve(other, roomRef)).rejects.toMatchObject({ status: 403 });
    await expect(service.resolve({ ...staff, query: { agencyId: 450 } }, roomRef)).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.resolve(staff, '1')).rejects.toMatchObject({ status: 404 });
  });
});

it.skipIf(!recoveryMysqlEnabled)(
  'applies the address migration and resolves concurrent opens to one persisted address',
  async () => {
    const fixture = await isolatedWorkflowMysql('nlu_room_address');
    try {
      const { db } = fixture;
      await db.query('CREATE TABLE appointments(id INT UNSIGNED PRIMARY KEY)');
      const migration = await readFile(
        new URL('../../../../database/migrations/1893_tutoring_room_addresses.sql', import.meta.url),
        'utf8',
      );
      await db.query(migration);
      await db.query(migration);
      await db.query('INSERT INTO appointments VALUES (101),(102)');
      const authorize = async (req, id) => ({ nluVideoChoice: true, appointment: { id, agencyId: 453 } });
      const service = tutoringRoomAddresses({ db, authorize });
      const results = await Promise.all(Array.from({ length: 5 }, () => service.issue(staff, 101)));
      const address = results[0].roomRef;
      expect(new Set(results.map((r) => r.roomRef)).size).toBe(1);
      expect(await service.issue(staff, 102)).not.toEqual(results[0]);
      expect(await service.resolve(staff, address)).toEqual({ appointmentId: 101 });
      await db.query('DELETE FROM appointments WHERE id=101');
      await expect(service.resolve(staff, address)).rejects.toHaveProperty('status', 404);
    } finally {
      await fixture.close();
    }
  },
);
