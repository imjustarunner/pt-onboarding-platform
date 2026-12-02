const terminal = event => ['CANCELLED','CANCELED','VOIDED','DELETED','RESCHEDULED','NO_SHOW'].includes(String(event.status || event.appointmentStatus || '').toUpperCase());
export function scheduleAppointmentOverlaps(events = []) {
  const conflicts = new Set();
  const rows = events.filter(event => !terminal(event) && !event.allDay && Number.isFinite(Date.parse(event.startAt)) && Date.parse(event.endAt) > Date.parse(event.startAt));
  for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++) {
    const a=rows[i],b=rows[j];
    if(!a.appointmentId && !b.appointmentId)continue;
    if(a.appointmentId && Number(a.appointmentId)===Number(b.appointmentId))continue;
    if(a.officeEventId && Number(a.officeEventId)===Number(b.officeEventId))continue;
    if(a.providerId && b.providerId && Number(a.providerId)!==Number(b.providerId))continue;
    if(Date.parse(a.startAt)<Date.parse(b.endAt) && Date.parse(a.endAt)>Date.parse(b.startAt)) {
      if(a.appointmentId)conflicts.add(Number(a.appointmentId));
      if(b.appointmentId)conflicts.add(Number(b.appointmentId));
    }
  }
  return conflicts;
}
