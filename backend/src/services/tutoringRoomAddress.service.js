import { randomBytes } from 'node:crypto';
import pool from '../config/database.js';
import { bookedTutoringAccess } from './bookedTutoringRoom.service.js';

const unavailable = () =>
  Object.assign(new Error('This session is unavailable to this account.'), { status: 404 });
export function tutoringRoomAddresses({ db = pool, authorize = bookedTutoringAccess } = {}) {
  async function identify(req, id) {
    const ctx = await authorize(req, id);
    if (req.query?.agencyId && Number(req.query.agencyId) !== Number(ctx.appointment.agencyId))
      throw unavailable();
    return ctx;
  }
  return {
    async issue(req, id) {
      const ctx = await identify(req, id);
      if (!ctx.nluVideoChoice) return { appointmentId: ctx.appointment.id };
      const args = [ctx.appointment.id];
      const read = async () =>
        (await db.execute('SELECT room_ref FROM tutoring_room_addresses WHERE appointment_id=?', args))[0][0]
          ?.room_ref;
      let roomRef = await read();
      if (!roomRef) {
        await db.execute(
          'INSERT INTO tutoring_room_addresses (appointment_id,room_ref) VALUES (?,?) ON DUPLICATE KEY UPDATE room_ref=tutoring_room_addresses.room_ref',
          [...args, randomBytes(24).toString('hex')],
        );
        roomRef = await read();
        if (!roomRef) throw unavailable();
      }
      return { roomRef };
    },
    async resolve(req, ref) {
      if (!/^[a-f0-9]{48}$/.test(ref)) throw unavailable();
      const [[row]] = await db.execute(
        'SELECT appointment_id FROM tutoring_room_addresses WHERE room_ref=?',
        [ref],
      );
      if (!row) throw unavailable();
      const ctx = await identify(req, row.appointment_id);
      if (!ctx.nluVideoChoice) throw unavailable();
      return { appointmentId: ctx.appointment.id };
    },
  };
}
