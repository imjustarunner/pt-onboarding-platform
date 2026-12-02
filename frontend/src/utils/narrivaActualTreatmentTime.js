import { wallDatetimeLocalToSummaryIso } from './scheduleEventInstants.js';
export function documentedTreatmentWindow({date,start,end,timeZone,durationMinutes}) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'') || !/^\d{2}:\d{2}$/.test(start||'') || !/^\d{2}:\d{2}$/.test(end||''))return null;
  const startAt=wallDatetimeLocalToSummaryIso(`${date}T${start}:00`,timeZone);
  const endAt=wallDatetimeLocalToSummaryIso(`${date}T${end}:00`,timeZone);
  const minutes=(Date.parse(endAt)-Date.parse(startAt))/60000;
  if(!Number.isInteger(minutes)||minutes<=0||minutes!==Number(durationMinutes))return null;
  return {startAt,endAt,durationMinutes:minutes};
}
