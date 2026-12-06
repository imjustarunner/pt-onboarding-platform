import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:vi.fn(async()=>({isSchool:true}))}));
vi.mock('../../models/BookingCancellationPolicy.model.js',()=>({default:{listForAgency:vi.fn(async()=>[{lateFeeCents:8000,noShowFeeCents:8000,allowClientCancel:false}])}}));
import Policy from '../../models/BookingCancellationPolicy.model.js';
import {evaluateCancel} from '../bookingCancellationPolicy.service.js';
import {normalizeCustomSessionReminders} from '../appointmentNotificationCustomization.service.js';
it.each(['medicaid','commercial','self_pay'])('keeps school cancellation free for %s despite a retained fee or self-cancel restriction',async payer=>{
 const result=await evaluateCancel({appointment:{id:8,agencyId:2,startAt:'2026-12-07T19:00:00Z',payerType:payer,cancellationPolicyId:1},actorRole:'guardian',clientId:7,now:new Date('2026-12-07T18:00:00Z')});
 expect(result).toMatchObject({allowed:true,recommendedFeeCents:0,recommendedPackageAction:'release',isLate:true,policySource:'school_attendance'});
 expect(result.policy.noShowFeeCents).toBe(0);expect(Policy.listForAgency).not.toHaveBeenCalled();
});
it('accepts one- and three-minute reminders and still rejects invalid timing',()=>{
 expect(normalizeCustomSessionReminders([{offsetMinutes:1},{offsetMinutes:3}]).map(r=>r.offsetMinutes)).toEqual([1,3]);
 expect(()=>normalizeCustomSessionReminders([{offsetMinutes:0}])).toThrow('1 minute');
});
