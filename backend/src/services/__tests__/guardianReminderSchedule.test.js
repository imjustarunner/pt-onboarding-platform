import {describe,it,expect} from 'vitest';
import {guardianReminderSchedule,guardianReminderRuleKey,guardianReminderRowCurrent} from '../guardianReminderSchedule.service.js';
const rule={id:'own-choice',channels:['in_app','email'],offsetMinutes:90,askConfirmation:false,message:'Untrusted custom message'};
describe('personal appointment reminder overrides',()=>{
 it('keeps inherited defaults separate from an explicit off choice',()=>{
  expect(guardianReminderSchedule(null)).toBeNull();expect(guardianReminderSchedule({mode:'inherit'})).toBeNull();expect(guardianReminderSchedule({mode:'off'})).toEqual({mode:'off',rules:[]});
 });
 it('uses the recipient’s own frequency/channels while retaining appointment confirmation and standard content',()=>{
  expect(guardianReminderSchedule({mode:'custom',rules:[rule]})).toMatchObject({mode:'custom',rules:[{channels:['in_app','email'],offsetMinutes:90,askConfirmation:true,message:''}]});
 });
 it('stops stale or removed override attempts before transport, including in-app storage rows',()=>{
  const key=guardianReminderRuleKey(rule),prefs={reminderLead:{mode:'custom',rules:[rule]}};
  expect(guardianReminderRowCurrent({rule_key:key,offset_minutes:90,channel:'email'},prefs)).toBe(true);
  expect(guardianReminderRowCurrent({rule_key:key,offset_minutes:90,channel:'email',kind:'standard_reminder:in_app'},prefs)).toBe(true);
  expect(guardianReminderRowCurrent({rule_key:key,offset_minutes:60,channel:'email'},prefs)).toBe(false);
  expect(guardianReminderRowCurrent({rule_key:key,offset_minutes:90,channel:'sms'},prefs)).toBe(false);
  expect(guardianReminderRowCurrent({rule_key:key,offset_minutes:90,channel:'email'},{reminderLead:null})).toBe(false);
  expect(guardianReminderRowCurrent({rule_key:'organization:standard'},{reminderLead:{mode:'off'}})).toBe(false);
 });
 it('rejects unsupported channels and unsafe frequencies instead of overriding consent rules',()=>{
  expect(()=>guardianReminderSchedule({mode:'custom',rules:[{...rule,channels:['phone']}]})).toThrow();
  expect(()=>guardianReminderSchedule({mode:'custom',rules:[{...rule,offsetMinutes:1}]})).toThrow();
 });
});
