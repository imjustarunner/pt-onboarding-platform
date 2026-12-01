import StudentSubject from '../models/StudentSubject.model.js';
import pool from '../config/database.js';
const norm=text=>{
 const label=String(text||'').replace(/tutoring/ig,'').replace(/synthetic qa/ig,'').replace(/[^a-z0-9]/ig,'').toLowerCase();
 return label==='mathematics'?'math':label;
};
export async function tutoringBookingSubjects({agencyId,providerId,clientId},db=pool){
 if(!Number(agencyId)||!Number(providerId)||!Number(clientId))return [];
 const [services]=await db.execute("SELECT id,label FROM client_service_enrollments WHERE agency_id=? AND client_id=? AND provider_user_id=? AND service_kind='tutoring' AND is_active=1 ORDER BY label,id",[agencyId,clientId,providerId]);
 const [subjects]=await db.execute(`SELECT id,subject_label,primary_tutor_user_id FROM student_subjects
  WHERE agency_id=? AND client_id=? AND (primary_tutor_user_id=? ${services.length?'OR primary_tutor_user_id IS NULL':''})
  AND status NOT IN ('completed','discharged','archived') ORDER BY subject_label,id`,[agencyId,clientId,providerId]);
 const choices=services.map(service=>{const matches=subjects.filter(s=>norm(s.subject_label)===norm(service.label));const subject=matches.length===1?matches[0]:null;return {key:`service:${service.id}`,label:subject?.subject_label||String(service.label).replace(/^tutoring\s*[-—:]?\s*/i,'').trim()||'Tutoring',serviceEnrollmentId:Number(service.id),studentSubjectId:subject?Number(subject.id):null};});
 if(!choices.length)for(const subject of subjects)choices.push({key:`subject:${subject.id}`,label:subject.subject_label,serviceEnrollmentId:null,studentSubjectId:Number(subject.id)});
 return choices;
}
export async function resolveTutoringBookingContext(input,db=pool){
 const choices=await tutoringBookingSubjects(input,db),key=String(input.key||'general');
 const choice=key==='general'?{label:'General',serviceEnrollmentId:choices.length===1?choices[0].serviceEnrollmentId:null,studentSubjectId:null}:key==='assigned'?choices[0]:choices.find(c=>c.key===key);
 if(!choice)throw Object.assign(new Error('That tutoring service is no longer assigned to this student and tutor. Refresh the service choices before booking.'),{status:409});
 return {version:1,subjectLabel:String(choice.label).slice(0,150),serviceEnrollmentId:choice.serviceEnrollmentId||null,studentSubjectId:choice.studentSubjectId||null,generalSupport:key==='general'};
}

// My students and the booked room can both open an unassigned track when the
// tutor's own booking identifies it, or their active tutoring service matches it.
export async function providerLearningSubjectIds({agencyId, providerId, clientId}, subjects, db = pool) {
 const owned = subjects.filter(s => Number(s.primary_tutor_user_id) === Number(providerId)).map(s => Number(s.id));
 const unassigned = subjects.filter(s => !s.primary_tutor_user_id && !['completed','discharged','archived'].includes(s.status));
 if (!unassigned.length) return owned;

 const [bookings] = await db.execute(`
   SELECT DISTINCT COALESCE(s.student_subject_id, JSON_UNQUOTE(JSON_EXTRACT(a.learning_context_json, '$.studentSubjectId'))) AS subject_id
   FROM appointment_participants p
   JOIN appointments a ON a.id=p.appointment_id
   LEFT JOIN tutoring_appointment_sessions b ON b.appointment_id=a.id
   LEFT JOIN learning_class_sessions s ON s.id=b.session_id
   LEFT JOIN learning_program_classes c ON c.id=s.learning_class_id
   WHERE p.client_id=? AND a.agency_id=? AND a.provider_user_id=?
     AND (SELECT COUNT(*) FROM appointment_participants roster WHERE roster.appointment_id=a.id AND roster.client_id IS NOT NULL)=1
     AND (b.session_id IS NULL OR (
       s.provider_user_id=a.provider_user_id AND c.organization_id=a.agency_id
       AND EXISTS (SELECT 1 FROM tutoring_session_clients t WHERE t.session_id=s.id AND t.client_id=p.client_id)
       AND NOT EXISTS (SELECT 1 FROM tutoring_session_clients t WHERE t.session_id=s.id AND t.client_id<>p.client_id)
     )) AND (b.session_id IS NOT NULL OR a.business_type='tutoring' OR (a.business_type='learning' AND a.service_code='TUTORING'))
 `, [clientId, agencyId, providerId]);
 const choices = await tutoringBookingSubjects({agencyId, providerId, clientId}, db);
 const linked = new Set([...bookings.map(b => Number(b.subject_id)), ...choices.map(choice => choice.studentSubjectId)]);
 return [...owned, ...unassigned.map(s => Number(s.id)).filter(id => linked.has(id))];
}

// An existing bound track wins. For a legacy unbound session, a unique label
// match is allowed only within the current assigned tutoring service.
export async function resolveTutoringTrack(appointment, clientId, sessionSubjectId, db = pool) {
 const {agencyId,providerUserId,learningContext={}}=appointment;
 const boundId=Number(sessionSubjectId||learningContext?.studentSubjectId);
 if (!boundId && (learningContext?.generalSupport || !Number(learningContext?.serviceEnrollmentId))) return null;
 const tracks=await StudentSubject.listByClient(clientId,{agencyId},db);
 const eligible=tracks.filter(track=>!['completed','discharged','archived'].includes(track.status)
  && (!track.primary_tutor_user_id||Number(track.primary_tutor_user_id)===Number(providerUserId)));
 if(boundId)return eligible.find(track=>Number(track.id)===boundId)||null;
 const choices=await tutoringBookingSubjects({agencyId,providerId:providerUserId,clientId},db);
 const match=choices.find(choice=>choice.serviceEnrollmentId===Number(learningContext.serviceEnrollmentId));
 return eligible.find(track=>Number(track.id)===match?.studentSubjectId)||null;
}
