import {createHash} from 'node:crypto';
import {normalizeCustomSessionReminders} from './appointmentNotificationCustomization.service.js';

export function guardianReminderSchedule(value) {
 if(value==null || value.mode==='inherit')return null;
 // Older staff-set lead-time objects retain their existing interpretation.
 if(!['custom','off'].includes(value.mode))return null;
 if(value.mode==='off')return {mode:'off',rules:[]};
 const rules=normalizeCustomSessionReminders(value.rules).map(rule=>({...rule,message:'',askConfirmation:true}));
 return {mode:'custom',rules};
}
export function guardianReminderRuleKey(rule) {
 return `guardian_override:${createHash('sha256').update(String(rule.id)).digest('hex').slice(0,16)}`;
}
export function guardianReminderRowCurrent(row,preferences) {
 const schedule=guardianReminderSchedule(preferences?.reminderLead);
 if(schedule?.mode==='off')return false;
 if(!String(row.rule_key || '').startsWith('guardian_override:'))return true;
 return schedule?.mode==='custom' && schedule.rules.some(rule=>guardianReminderRuleKey(rule)===row.rule_key
  && Number(rule.offsetMinutes)===Number(row.offset_minutes) && (rule.channels || [rule.channel]).includes(String(row.kind || '').includes('in_app')?'in_app':row.channel));
}
