export const SCHOOL_SESSION_REASONS = ['Sick today','Absent from school','Family conflict','Other'];
export function schoolSessionCancellationReason(choice, detail='') {
  if (!SCHOOL_SESSION_REASONS.includes(choice)) throw Object.assign(new Error('Choose why this school session is being canceled.'),{status:400});
  const text=String(detail || '').trim();
  if(text.length>500)throw Object.assign(new Error('Keep the optional reason under 500 characters.'),{status:400});
  return choice==='Other' && text ? `Other: ${text}` : choice;
}
