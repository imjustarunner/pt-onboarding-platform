/** Quick actions follow the page being viewed and the viewer's existing access. */
export function clientProfileActions({ hub = 'overview', sub = '', canEdit = false, canSchedule = false, canPortal = false, canInvite = false, canClinical = false, canBilling = false, canDocuments = false, canPortalDocuments = canDocuments, canRequestUpdates = false, canSecureMessage = false, canEmail = false, canEmailGuardian = false, needsEmail = false, canUpload = false, canProcessPaper = false } = {}) {
  const action = (id, label, icon, target = id) => ({ id, label, icon, target });
  const assignments = canEdit ? action('assignments', 'Assignments', 'users') : null;
  const edit = canEdit ? action('edit', 'Edit client', 'edit') : null;
  const portal = canPortal ? action('portal', 'Portal access', 'portal', 'guardians') : null;
  const invite = canInvite ? action('invite', 'Invite to portal', 'send') : null;
  const documents = canDocuments ? action('documents', 'Documents', 'file') : null;
  const renewal = canEdit ? action('renewal', 'Renew enrollment', 'calendar') : null;
  const message = action('communications', 'Communications', 'message');
  const secure = canSecureMessage ? action('secure-message', 'Secure message', 'message') : message;
  const email = canEmail ? action('email-client', needsEmail ? 'Add client email' : 'Email client', 'send') : null;
  const guardianEmail = canEmailGuardian ? action('email-guardian', 'Email guardian', 'send') : null;
  const upload = canUpload ? action('upload', 'Upload document', 'file') : null;
  const processPaper = canProcessPaper ? action('process-paper', 'Process paper packet', 'file') : null;
  const sms=canSecureMessage?action('sms','SMS','message'):null;
  const contact=canClinical || canEdit?action('contact-note','Contact note','edit'):null;
  if (hub === 'overview') return [assignments, canSchedule ? action('schedule','Schedule','calendar') : null, edit, secure, guardianEmail || email, sms, canPortal ? action('portal', 'Portal', 'portal') : null, upload || documents, processPaper].filter(Boolean);
  if (hub === 'portal') return [portal, invite, canPortalDocuments ? action('documents', 'Documents & assessments', 'file') : null, canClinical ? action('assessments', 'Assessments', 'chart') : null].filter(Boolean);
  if (hub === 'account') {
    if (sub === 'guardians') return [invite, canPortal ? action('portal', 'Portal overview', 'portal') : null, message].filter(Boolean);
    if (sub === 'assignments') return [edit, action('lifecycle', 'Care timeline', 'calendar'), message].filter(Boolean);
    return [edit, assignments, portal, canRequestUpdates ? action('updates', 'Request updates', 'send') : null, processPaper || renewal].filter(Boolean);
  }
  if (hub === 'schedule') return [canSchedule ? action('book-session','Book session','calendar') : null, assignments, secure].filter(Boolean);
  if (hub === 'records') {
    const medical = canClinical ? action('medical-record','Medical record','file') : null;
    const notes = canClinical ? action('notes','Clinical notes','edit') : null;
    const plans = canClinical ? action('treatment-plans','Treatment plans','file') : null;
    if (sub === 'documents') return [upload, processPaper, medical, canPortal ? action('portal','Portal sharing','portal') : null].filter(Boolean);
    if (sub === 'notes') return [medical, plans, documents].filter(Boolean);
    if (sub === 'treatment-plans') return [medical, notes, canPortal ? action('portal','Portal sharing','portal') : null].filter(Boolean);
    if (sub === 'medical-record') return [notes, plans, upload, processPaper].filter(Boolean);
    if (sub === 'billing') return [documents, secure].filter(Boolean);
    return [medical, notes, plans, upload, processPaper, canBilling ? action('billing','Billing & claims','chart') : null].filter(Boolean);
  }
  if (hub === 'messages') {
    if(sub==='secure-messages')return [canSecureMessage?secure:null].filter(Boolean);
    if(sub==='email')return [guardianEmail || email].filter(Boolean);
    if(sub==='sms')return [];
    if(sub==='communications')return [canSecureMessage?secure:null,guardianEmail || email,sms,contact].filter(Boolean);
    return [action('communications','Messages overview','message')];
  }
  return [assignments, renewal, documents, message].filter(Boolean);
}
