import {it,expect} from 'vitest';
import {documentedTreatmentWindow} from '../narrivaActualTreatmentTime.js';
it('binds documented note times to the appointment timezone instead of the computer timezone',()=>{
 expect(documentedTreatmentWindow({date:'2026-12-01',start:'10:20',end:'11:05',durationMinutes:45,timeZone:'America/Denver'})).toMatchObject({startAt:'2026-12-01T17:20:00.000Z',endAt:'2026-12-01T18:05:00.000Z',durationMinutes:45});
});
it('does not persist incomplete or inconsistent timing',()=>{
 expect(documentedTreatmentWindow({date:'2026-12-01',start:'10:20',end:'11:05',durationMinutes:60,timeZone:'America/Denver'})).toBeNull();
 expect(documentedTreatmentWindow({date:'2026-12-01',start:'',end:'11:05',durationMinutes:45,timeZone:'America/Denver'})).toBeNull();
});
