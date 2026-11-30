import pool from '../config/database.js';
const changeFields = ['startAt','endAt','status','modality','serviceCode','recurrenceFrequency','recurrenceSeriesId','officeLocationId','roomId','scope','frequency','untilDate','start_at','end_at','service_code'];
const safeChanges = value => value && typeof value === 'object'
  ? Object.fromEntries(changeFields.filter(key => Object.hasOwn(value,key)).map(key=>[key,value[key]])) : {};
export async function appointmentBookingHistory(appointment, db=pool) {
  const actorIds=[...new Set([appointment.createdByUserId,appointment.updatedByUserId].filter(Boolean))];
  const [actors]=actorIds.length ? await db.execute(`SELECT id,first_name,last_name FROM users WHERE id IN (${actorIds.map(()=>'?').join(',')})`,actorIds) : [[]];
  const name=id=>{const actor=actors.find(a=>Number(a.id)===Number(id));return actor?[actor.first_name,actor.last_name].filter(Boolean).join(' '):null;};
  const [events]=await db.execute(`SELECT l.id,l.created_at,l.action_type,l.user_id,l.metadata,u.first_name,u.last_name
    FROM user_activity_log l LEFT JOIN users u ON u.id=l.user_id
    WHERE l.agency_id=? AND ((JSON_UNQUOTE(JSON_EXTRACT(l.metadata,'$.targetType'))='appointment'
      AND JSON_UNQUOTE(JSON_EXTRACT(l.metadata,'$.targetId'))=?)
      OR JSON_UNQUOTE(JSON_EXTRACT(l.metadata,'$.appointmentId'))=?)
    ORDER BY l.created_at DESC,l.id DESC LIMIT 100`,[appointment.agencyId,String(appointment.id),String(appointment.id)]);
  return {booking:{createdAt:appointment.createdAt,updatedAt:appointment.updatedAt,
    createdByUserId:appointment.createdByUserId,createdByName:name(appointment.createdByUserId),
    updatedByUserId:appointment.updatedByUserId,updatedByName:name(appointment.updatedByUserId),source:appointment.source},
    history:events.map(event=>{
      let metadata=event.metadata;
      if(typeof metadata==='string')try{metadata=JSON.parse(metadata);}catch{metadata={};}
      return {id:event.id,at:event.created_at,action:event.action_type,actorUserId:event.user_id,
        actorName:[event.first_name,event.last_name].filter(Boolean).join(' ')||null,
        before:safeChanges(metadata?.before),after:safeChanges(metadata?.after||metadata?.patch||metadata)};
    })};
}
