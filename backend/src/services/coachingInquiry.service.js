import Agency from '../models/Agency.model.js';
import Notification from '../models/Notification.model.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import pool from '../config/database.js';

export async function notifyCoachingInquiry(link, submission) {
  const agency = await Agency.findById(Number(link.organization_id));
  if (!agency?.account_owner_user_id || agency.organization_type !== 'life_coach') return;
  await Notification.create({type:'new_prospective_inquiry',severity:'info',title:'New coaching consultation request',
    message:'A consultation request is saved in Agency setup → Consultation requests.',
    userId:agency.account_owner_user_id,agencyId:agency.id,relatedEntityType:'coaching_inquiry',relatedEntityId:submission.id,
    audienceJson:{practiceSlug:agency.slug},actorUserId:null,actorSource:'Public coaching inquiry'});
}

export async function recentCoachingInquiries(agencyId, db = pool, submissions = IntakeSubmission) {
  // Select IDs in the authorized tenant first, then use the model's PHI-aware
  // reader. Reading raw SQL contact columns would lose encrypted submissions.
  const [rows] = await db.execute(`SELECT s.id FROM intake_submissions s JOIN intake_links l ON l.id=s.intake_link_id
    WHERE l.organization_id=? AND l.scope_type='agency' AND l.form_type='public_form'
      AND l.create_client=0 AND l.create_guardian=0
      AND JSON_UNQUOTE(JSON_EXTRACT(l.custom_messages,'$.serviceScope'))='coaching'
      AND s.status='submitted' ORDER BY s.submitted_at DESC,s.id DESC LIMIT 20`, [agencyId]);
  return Promise.all(rows.map(async row => {
    const submission = await submissions.findById(row.id);
    const data = typeof submission.intake_data === 'string' ? JSON.parse(submission.intake_data) : submission.intake_data;
    const answers = data?.responses?.submission || {};
    return {id:submission.id,name:submission.signer_name,email:submission.signer_email,phone:submission.signer_phone,
      submittedAt:submission.submitted_at,goals:answers.goals || '',format:answers.format || '',availability:answers.availability || '',package:answers.package || ''};
  }));
}
