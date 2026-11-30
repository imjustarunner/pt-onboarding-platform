import { cancellationSchoolRoster } from './cancellationSchoolRoster.service.js';
import { schoolAbsenceHistory } from './schoolAbsenceHistory.service.js';
import { DAY_ABSENCE_EXPLANATION } from './dayAbsencePolicy.service.js';
import { addDaysYmd } from '../utils/scheduleRecurrence.js';
import { wallMysqlToUtcMysql } from '../utils/zonedWallTime.util.js';
import pool from '../config/database.js';

export function createSchoolSoftScheduleCalendar({ roster = cancellationSchoolRoster, history = schoolAbsenceHistory, database = pool } = {}) {
  async function replacements(agencyId,providerIds) {
    try {
      const [rows]=await database.execute(`SELECT t.provider_user_id,t.school_organization_id,t.effective_date
        FROM school_schedule_transitions t
        WHERE t.agency_id=? AND t.provider_user_id IN (${providerIds.map(()=>'?').join(',')})`,[agencyId,...providerIds]);
      return rows;
    }catch(error){if(error.code==='ER_NO_SUCH_TABLE'&&/school_schedule_(transitions|appointment_links)/.test(error.message||''))return [];throw error;}
  }
  function afterCutover(row,date,providerId,links) {
    return links.some(link=>Number(link.provider_user_id)===Number(providerId)&&Number(link.school_organization_id)===Number(row.school_id||row.schoolId)
      && (link.effective_date instanceof Date?link.effective_date.toISOString().slice(0,10):String(link.effective_date).slice(0,10))<=date);
  }
  function planning(row,date,providerId,links,hasLegacyAppointment) {
    // Standing assignments and slots remain on file for capacity. After cutover
    // the real EHR calendar owns times, so no placeholder may reappear beside it.
    return afterCutover(row,date,providerId,links)||hasLegacyAppointment?null:row.slots||[];
  }
  const weekdayOf = date => ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(`${date}T12:00:00Z`).getUTCDay()];
  async function list({ agencyId, providerId, startDate, endDate, timeZone, appointments = null }) {
    if (!appointments) {
      const [rows] = await database.execute(`SELECT p.client_id,a.start_at FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id
        WHERE a.agency_id=? AND a.provider_user_id=? AND a.start_at>=? AND a.start_at<?
          AND a.status NOT IN ('draft','canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','late_canceled','rescheduled','voided')`,
      [agencyId,providerId,wallMysqlToUtcMysql(`${startDate} 00:00:00`,timeZone),wallMysqlToUtcMysql(`${endDate} 00:00:00`,timeZone)]);
      const dateOf = value => new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(value instanceof Date ? value : new Date(String(value).replace(' ','T')+'Z'));
      appointments = rows.map(r => ({ clientId:Number(r.client_id), date:dateOf(r.start_at) }));
    }
    const weeklyRoster = roster.readWeek ? await roster.readWeek({ agencyId, providerId }) : null;
    const saved = await history.list({ agencyId, providerId, startDate, endDate });
    const linked=await replacements(agencyId,[providerId]);
    const results = new Map();
    const key = (date, clientId, schoolId) => `${agencyId}:${providerId}:${date}:${clientId}:${schoolId}`;
    for (let date = startDate, days = 0; date < endDate && days < 32; date = addDaysYmd(date, 1), days++) {
      for (const row of (weeklyRoster ? weeklyRoster.filter(row => String(row.service_day || '').trim().toLowerCase() === weekdayOf(date).toLowerCase()) : await roster.list({ agencyId, providerId, date }))) {
        const slots=planning(row,date,providerId,linked,appointments.some(a=>Number(a.clientId)===Number(row.client_id)&&a.date===date));
        if(slots===null)continue;
        results.set(key(date,row.client_id,row.school_id), { key: key(date,row.client_id,row.school_id), agencyId, providerId,
          clientId: Number(row.client_id), schoolId: Number(row.school_id), date, schoolName: row.school_name,
          clientName: row.client_name || row.client_initials || `Client #${row.client_id}`, timeZone,
          slots: slots.map(s => ({ id: s.id, startTime: s.startTime, endTime: s.endTime,
            startAt: s.startTime ? wallMysqlToUtcMysql(`${date} ${s.startTime}`,timeZone)?.replace(' ','T') + 'Z' : null,
            endAt: s.endTime ? wallMysqlToUtcMysql(`${date} ${s.endTime}`,timeZone)?.replace(' ','T') + 'Z' : null })),
          explanation: DAY_ABSENCE_EXPLANATION, source: 'school_soft_schedule', canceled: false });
      }
    }
    // Preserve canceled occurrences after later assignment/slot edits.
    for (const record of saved) {
      if(afterCutover(record,record.date,providerId,linked))continue;
      const k = key(record.date,record.clientId,record.schoolId);
      results.set(k, { ...results.get(k), ...record, key: k, timeZone, explanation: DAY_ABSENCE_EXPLANATION, canceled: true });
    }
    return [...results.values()].sort((a,b) => a.date.localeCompare(b.date) || a.clientName.localeCompare(b.clientName));
  }
  // Bulk read adapter for the practice agenda: one roster read per day, not per provider.
  async function listMany({ agencyId, providerIds, startDate, endDate, timeZone, appointments = [] }) {
    if (!providerIds.length) return [];
    const results = new Map();
    const key = (providerId,date,clientId,schoolId) => `${agencyId}:${providerId}:${date}:${clientId}:${schoolId}`;
    const booked = new Set(appointments.map(a => `${a.providerId}:${a.date}:${a.clientId}`));
    const linked=await replacements(agencyId,providerIds);
    const weeklyRoster = roster.readWeek ? await roster.readWeek({ agencyId, providerIds }) : null;
    for (let date=startDate, days=0; date<endDate && days<32; date=addDaysYmd(date,1), days++) {
      for (const row of (weeklyRoster ? weeklyRoster.filter(row => String(row.service_day || '').trim().toLowerCase() === weekdayOf(date).toLowerCase()) : await roster.readMany({agencyId,providerIds,date}))) {
        const providerId=Number(row.provider_id), clientId=Number(row.client_id), schoolId=Number(row.school_id);
        const slots=planning(row,date,providerId,linked,booked.has(`${providerId}:${date}:${clientId}`));
        if(slots===null)continue;
        const k=key(providerId,date,clientId,schoolId);
        results.set(k,{key:k,agencyId,providerId,clientId,schoolId,date,schoolName:row.school_name,
          clientName:row.client_name || row.client_initials || `Client #${clientId}`,timeZone,
          slots:slots.map(s=>({id:s.id,startTime:s.startTime,endTime:s.endTime,
            startAt:s.startTime ? wallMysqlToUtcMysql(`${date} ${s.startTime}`,timeZone)?.replace(' ','T')+'Z' : null,
            endAt:s.endTime ? wallMysqlToUtcMysql(`${date} ${s.endTime}`,timeZone)?.replace(' ','T')+'Z' : null})),
          explanation:DAY_ABSENCE_EXPLANATION,source:'school_soft_schedule',canceled:false});
      }
    }
    for (const record of await history.list({agencyId,providerIds,startDate,endDate})) {
      if(afterCutover(record,record.date,record.providerId,linked))continue;
      const k=key(record.providerId,record.date,record.clientId,record.schoolId);
      results.set(k,{...results.get(k),...record,key:k,timeZone,explanation:DAY_ABSENCE_EXPLANATION,canceled:true});
    }
    return [...results.values()];
  }
  return { list, listMany };
}
export const schoolSoftScheduleCalendar = createSchoolSoftScheduleCalendar();
