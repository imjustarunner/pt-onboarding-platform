import { tutoringIntakeSteps, isTutoringIntake, isBridgeIntake, isValidEnrollmentEmail, TUTORING_AGREEMENT_KEY, TUTORING_SIGNATURE_KEY } from '../../../frontend/src/navigation/tutoringEnrollmentPolicy.js';
import {TUTORING_MEDIA_KEY,TUTORING_SCHOOL_KEY,TUTORING_ENROLLMENT_VERSION} from '../../../frontend/src/navigation/tutoringEnrollmentAgreement.js';
// Effective composition is shared with the browser; stored signed packets are
// never rewritten. Clinical enrollment follows its separate channel master.
export function learningIntakeSteps(steps = [], options = {}) {
  return tutoringIntakeSteps(steps, options);
}

export function validateTutoringIntakeSubmission(link, intakeData, guardianEmail, guardianPhone) {
  if (!isTutoringIntake(link) && !isBridgeIntake(link)) return;
  if (!isValidEnrollmentEmail(guardianEmail || intakeData?.guardian?.email)) throw Object.assign(new Error('Enter a valid guardian email address.'), { status: 400 });
  const phone = String(guardianPhone || intakeData?.guardian?.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (phone.length !== 10) throw Object.assign(new Error('Enter a valid ten-digit contact phone number.'), { status: 400 });
  const responses = intakeData?.responses || intakeData || {};
  if (['assessment','evaluation'].includes(link.form_type) && !String(responses.submission?.learning_evaluation_reason || '').trim()) {
    throw Object.assign(new Error('Tell us what you would like us to evaluate.'), {status:400});
  }
  const signature = String(responses.submission?.[TUTORING_SIGNATURE_KEY] || '').trim();
  const agreement = (link.intake_steps || []).find(step => step.id === 'tutoring_services_agreement');
  if (isBridgeIntake(link) && !agreement) throw Object.assign(new Error('The Therapy + Tutoring packet could not be loaded. Please reopen enrollment.'), { status: 503 });

  if (agreement && (responses.submission?.[TUTORING_AGREEMENT_KEY] !== true || (agreement.fields?.some(field => field.key === TUTORING_SIGNATURE_KEY) && (!signature || signature.length > 150)))) throw Object.assign(new Error('Please review and accept the tutoring services agreement.'), { status: 400 });
  const required=(values,key)=>typeof values[key]==='string'&&values[key].trim().length>0&&values[key].length<=2000;
  const invalid=message=>{throw Object.assign(new Error(message),{status:400});};
  for(const values of [...Object.values(responses.clients||{}),responses.submission]) {
    if(!values || typeof values!=='object')continue;
    for(const key of [TUTORING_MEDIA_KEY,TUTORING_SCHOOL_KEY])if(values[key]!=null&&!['','yes','no'].includes(values[key]))invalid('Choose yes or no for each optional permission, or leave it unselected.');
    if(values[TUTORING_MEDIA_KEY]==='yes' && (!(values.tutoring_media_private===true||values.tutoring_media_public===true)||!required(values,'tutoring_media_signature')||values.tutoring_media_attestation!==true))invalid('Select the permitted media uses and sign the separate optional media permission.');
    if(values[TUTORING_SCHOOL_KEY]==='yes') {
      if(!['tutoring_school_contact','tutoring_school_name','tutoring_school_information','tutoring_school_purpose','tutoring_school_signature'].every(key=>required(values,key))||!isValidEnrollmentEmail(values.tutoring_school_email)||values.tutoring_school_attestation!==true)invalid('Complete the named school contact, educational purpose and separate school-permission signature.');
      const date=String(values.tutoring_school_expires||'');
      const parsed=Date.parse(date);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==date||date<new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))invalid('Choose a current or future expiration date for the school permission.');
    }
  }
  if(agreement&&intakeData&&typeof intakeData==='object')intakeData.tutoringAgreement={version:agreement.version||TUTORING_ENROLLMENT_VERSION,text:agreement.fields?.find(field=>field.key===TUTORING_AGREEMENT_KEY)?.label||'',accepted:true,signature,optionalPermissionsGrantPortalAccess:false};
}
