import {qaAutomationActorFor,qaAuditMetadataJson} from '../utils/qaAutomationAttribution.js';
import crypto from 'node:crypto';
import pool from '../config/database.js';
import { encryptFamilyBilling } from './familyBillingEncryption.service.js';
import {parseSupportJson} from './clientSupportPolicy.service.js';
import {guardianLearningAccessOnly,guardianServiceAllowed} from '../utils/guardianServiceRestrictions.js';

export const BILLING_TERMS_VERSION = 'family-billing-2026-11-29-v3';
export const TUTORING_BILLING_TERMS_VERSION = 'tutoring-billing-2026-11-13-v1';
export const TUTORING_BILLING_TERMS = 'I accept financial responsibility for the students I select and the tutoring services and prices I agree to. Booking a session, discussing payment with the office or signing this agreement does not charge a card. If secure card setup is available, I may separately save my own payment method and approve its use. Recurring payments require a separate, explicit authorization with a per-charge limit and disclosed payment schedule. Cancellation and package terms are the terms agreed for that booking or purchase; this authorization does not add a fee or change an existing price. Payment activity and receipts appear in Payments. My authorization does not cover another student, another guardian’s card or unapproved charges. I can revoke recurring authorization before future charges; amounts already owed remain subject to their agreed terms.';
export function billingTermsForProfiles(profiles=[]) {
  const learning=profiles.length>0&&profiles.every(p=>['learning','tutoring'].includes(String(p.clientType||p.client_type).toLowerCase())&&!Number(p.hasClinicalService||p.has_clinical_service||0));
  return learning?{terms:TUTORING_BILLING_TERMS,termsVersion:TUTORING_BILLING_TERMS_VERSION}:{terms:BILLING_TERMS,termsVersion:BILLING_TERMS_VERSION};
}
export async function resolveBillingTerms({userId,agencyId,clientId},db=pool) {
  const [profiles]=await db.execute(`SELECT c.client_type,cg.permissions_json,cg.access_enabled,cg.relationship_type,
    i.status AS independence_status,g.scopes_json AS support_scopes,
    EXISTS(SELECT 1 FROM client_service_enrollments service WHERE service.client_id=c.id AND service.agency_id=? AND service.service_kind='counseling' AND service.is_active=1) AS has_clinical_service
    FROM client_guardians cg JOIN clients c ON c.id=cg.client_id
    LEFT JOIN client_portal_independence i ON i.client_id=c.id
    LEFT JOIN client_support_grants g ON g.client_id=c.id AND g.agency_id=? AND g.helper_user_id=cg.guardian_user_id AND g.revoked_at IS NULL
    WHERE cg.guardian_user_id=? AND (c.agency_id=? OR EXISTS(SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))
      AND (? IS NULL OR c.id=?)`,[agencyId,agencyId,userId,agencyId,agencyId,clientId||null,clientId||null]);
  return billingTermsForProfiles(profiles.filter(linkAllowsBillingView));
}
export const BILLING_TERMS = 'I accept financial responsibility for the clients I select. I authorize this organization to keep my payment method with Stripe and to charge my selected card for the amounts I approve. If I separately enable recurring billing for a client, I authorize charges for that client’s scheduled services and patient balances at the rates and payment schedule disclosed by the organization. A verified copay may be charged on the same day after the scheduled session ends and the provider confirms that the session occurred or signs the completed session note. A canceled or unconfirmed session does not authorize an automatic copay. Charges must stay within my selected per-charge limit and the disclosed service terms. Insurance coverage and patient responsibility must be verified first; Medicaid-protected care is excluded. Payment activity and receipts are recorded in Billing. I am the cardholder or have the cardholder’s permission to save this card and authorize these charges. This authorization applies only to the selected clients. I can revoke recurring authorization in Billing before a future charge; revocation does not cancel amounts already owed. Saving a card or signing a payment setup form alone does not enable recurring charges.';
export const BILLING_TERMS_ES = 'Acepto la responsabilidad financiera de los clientes que seleccione. Autorizo a esta organización a guardar mi método de pago con Stripe y a cobrar a mi tarjeta seleccionada los importes que apruebe. Si activo por separado la facturación recurrente para un cliente, autorizo los cobros por sus servicios programados y saldos a cargo del paciente conforme a las tarifas y el calendario de pagos informados por la organización. Un copago verificado puede cobrarse el mismo día después de que termine la sesión programada y el profesional confirme que se realizó o firme la nota de la sesión completada. Una sesión cancelada o no confirmada no autoriza un copago automático. Los cobros deben respetar el límite por cobro que seleccioné y los términos de servicio informados. Primero deben verificarse la cobertura del seguro y la responsabilidad del paciente; se excluye la atención protegida por Medicaid. La actividad de pagos y los recibos se registran en Facturación. Soy titular de la tarjeta o tengo permiso del titular para guardarla y autorizar estos cargos. Esta autorización se aplica solo a los clientes seleccionados. Puedo revocar la autorización recurrente en Facturación antes de un cobro futuro; la revocación no cancela los importes ya adeudados. Guardar una tarjeta o firmar por sí solo un formulario de configuración de pago no activa cobros recurrentes.';

const TUTORING_BILLING_TERMS_ES = 'Acepto la responsabilidad financiera por los estudiantes que seleccione y por los servicios y precios de tutoría que acepte. Reservar una sesión, hablar sobre el pago con la oficina o firmar este acuerdo no genera un cargo. Si está disponible la configuración segura de tarjetas, puedo guardar mi propio método de pago por separado y autorizar su uso. Los pagos recurrentes requieren una autorización expresa por separado, con un límite por cargo y un calendario de pagos informado. Las condiciones de cancelación y de paquetes son las acordadas para esa reserva o compra. Esta autorización no agrega cargos ni modifica precios vigentes. La actividad de pagos y los recibos aparecen en Pagos. Mi autorización no cubre a otro estudiante, la tarjeta de otro tutor ni los cargos que no haya aprobado. Puedo revocar la autorización de pagos recurrentes antes de cargos futuros. Los montos ya adeudados siguen sujetos a las condiciones acordadas.';

export function localizedBillingTerms({terms, termsVersion}, locale) {
  if (locale !== 'es') return terms;
  return termsVersion === TUTORING_BILLING_TERMS_VERSION ? TUTORING_BILLING_TERMS_ES : BILLING_TERMS_ES;
}

export function billingError(status, message) { return Object.assign(new Error(message), { status, statusCode: status }); }
export function positiveId(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw billingError(400, 'A valid identifier is required');
  return n;
}
export function isPersonalBillingLink(link) {
  return !!link?.personal_client_id && !link.personal_revoked_at && link.relationship_type === 'self'
    && Number(link.personal_client_id) === Number(link.client_id ?? link.id);
}
export function linkAllowsBillingView(link) {
  if (link?.personal_client_id && !isPersonalBillingLink(link)) return false;
  if(guardianLearningAccessOnly(link))return false;
  let p;
  try { p = typeof link?.permissions_json === 'string' ? JSON.parse(link.permissions_json) : (link?.permissions_json || {}); } catch { return false; }
  if (link?.independence_status === 'active' && link.relationship_type !== 'self') return parseSupportJson(link.support_scopes).includes('billing');
  return !!link && Number(link.access_enabled) === 1 && !p.noView && !p.noViewOtherGuardian;
}
function hasStandardBillingAccess(link) {
  const dob=link?.date_of_birth instanceof Date?link.date_of_birth.toISOString().slice(0,10):String(link?.date_of_birth||'').slice(0,10);
  const cutoff=new Date();cutoff.setUTCFullYear(cutoff.getUTCFullYear()-18);
  const adultSelf=/^\d{4}-\d{2}-\d{2}$/.test(dob)&&Number.isFinite(Date.parse(dob))&&dob<=cutoff.toISOString().slice(0,10);
  return linkAllowsBillingView(link) && (link.relationship_type !== 'self'||adultSelf||link.independence_status==='active');
}
export function linkAllowsBilling(link) {
  if (!isPersonalBillingLink(link)) return hasStandardBillingAccess(link);
  return linkAllowsBillingView(link) && Number(link.responsible_user_id) > 0
    && Number(link.responsible_user_id) === Number(link.guardian_user_id);
}
export function linkAllowsInsurance(link) {
  if (link?.personal_client_id && !isPersonalBillingLink(link)) return false;
  if(guardianLearningAccessOnly(link))return false;
  try{const p=typeof link?.permissions_json==='string'?JSON.parse(link.permissions_json):link?.permissions_json||{};if(p.billingOnly)return false;}catch{return false;}
  if(link?.independence_status==='active'&&link.relationship_type!=='self')return parseSupportJson(link.support_scopes).includes('insurance');
  return hasStandardBillingAccess(link);
}
async function requireFinancialScope(userId, clientId, agencyId, db, scope) {
  // Serialize payment/insurance authorizations with independence and revocation.
  const locking = db !== pool;
  if(locking)await db.execute('SELECT id FROM clients WHERE id=? FOR UPDATE',[positiveId(clientId)]);
  const [rows] = await db.execute(`SELECT cg.*, c.agency_id, c.date_of_birth,i.status AS independence_status,g.scopes_json AS support_scopes,d.client_id AS personal_client_id,d.revoked_at AS personal_revoked_at,CASE WHEN r.client_id IS NULL THEN bp.guardian_user_id ELSE r.responsible_user_id END AS responsible_user_id FROM client_guardians cg
    JOIN clients c ON c.id = cg.client_id
    LEFT JOIN client_portal_independence i ON i.client_id=c.id
    LEFT JOIN client_support_grants g ON g.client_id=c.id AND g.agency_id=? AND g.helper_user_id=cg.guardian_user_id AND g.revoked_at IS NULL
    LEFT JOIN dependent_portal_access d ON d.user_id=cg.guardian_user_id
    LEFT JOIN client_billing_responsibility_profiles r ON r.client_id=c.id AND r.agency_id=?
    LEFT JOIN client_billing_payers bp ON bp.client_id=c.id AND bp.guardian_user_id=cg.guardian_user_id AND bp.agency_id=? AND bp.status='active'
    WHERE cg.guardian_user_id = ? AND cg.client_id = ? AND (c.agency_id = ? OR EXISTS
      (SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))${locking?' FOR UPDATE':''}`,
  [positiveId(agencyId),positiveId(agencyId),positiveId(agencyId),positiveId(userId), positiveId(clientId), positiveId(agencyId), positiveId(agencyId)]);
  const row=rows[0];
  if(row?.personal_client_id&&Number(row.personal_client_id)!==Number(clientId))throw billingError(403,'This login only opens your own account.');
  const allowed = scope === 'insurance' ? linkAllowsInsurance(row) : linkAllowsBilling(row)
    || (scope === 'party' && isPersonalBillingLink(row) && linkAllowsBillingView(row));
  if (!allowed) throw billingError(403, `${scope==='insurance'?'Insurance':'Billing'} access is not authorized for this client`);
  return {...rows[0],agency_id:positiveId(agencyId)};
}
export const requireBillingPartyLink=(userId,clientId,agencyId,db=pool)=>requireFinancialScope(userId,clientId,agencyId,db,'party');
export const requireBillingLink=(userId,clientId,agencyId,db=pool)=>requireFinancialScope(userId,clientId,agencyId,db,'billing');
// A designated tutoring payer can sign a tutoring authorization without gaining access
// to clinical balances, insurance, other services, or another guardian’s payment cards.
export async function requirePaymentAuthorizationLink(userId,clientId,agencyId,db=pool){
  try{return await requireBillingLink(userId,clientId,agencyId,db);}
  catch(e){if(e.status!==403)throw e;}
  const [[link]]=await db.execute(`SELECT cg.*,c.agency_id FROM client_guardians cg
    JOIN clients c ON c.id=cg.client_id AND c.agency_id=?
    JOIN users u ON u.id=cg.guardian_user_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
    JOIN client_billing_responsibility_profiles r ON r.client_id=c.id AND r.agency_id=c.agency_id AND r.responsible_user_id=u.id AND r.party_kind='account'
    WHERE cg.client_id=? AND cg.guardian_user_id=? AND cg.relationship_type='guardian' AND cg.access_enabled=1
    AND c.client_type IN ('learning','tutoring') AND c.date_of_birth>DATE_SUB(CURRENT_DATE,INTERVAL 18 YEAR)
    AND EXISTS(SELECT 1 FROM client_service_enrollments se WHERE se.client_id=c.id AND se.agency_id=c.agency_id AND se.service_kind='tutoring' AND se.is_active=1)
    AND NOT EXISTS(SELECT 1 FROM client_portal_independence i WHERE i.client_id=c.id AND i.status='active')
    AND NOT EXISTS(SELECT 1 FROM dependent_portal_access d WHERE d.user_id=u.id)
    AND NOT EXISTS(SELECT 1 FROM client_service_enrollments se WHERE se.client_id=c.id AND se.agency_id=c.agency_id AND se.service_kind='counseling' AND se.is_active=1)`,[agencyId,clientId,userId]);
  const permissions=typeof link?.permissions_json==='string'?JSON.parse(link.permissions_json):link?.permissions_json;
  if(!link || !guardianLearningAccessOnly(link) || !guardianServiceAllowed(link,{agency_id:agencyId,service_kind:'tutoring'}) || ['noView','noViewOtherGuardian','noContact','no_contact','contactRestricted','revoked','relationshipRevoked'].some(k=>permissions?.[k]))throw billingError(403,'A current authorized payer is required for this payment task.');
  return {...link,tutoringAuthorizationOnly:true};
}
export const requireInsuranceLink=(userId,clientId,agencyId,db=pool)=>requireFinancialScope(userId,clientId,agencyId,db,'insurance');
export async function requireResponsiblePayer(userId, clientId, agencyId, db = pool) {
  await requireBillingLink(userId, clientId, agencyId, db);
  const [rows] = await db.execute(`SELECT * FROM client_billing_payers WHERE guardian_user_id = ? AND client_id = ? AND agency_id = ? AND status = 'active'`, [userId, clientId, agencyId]);
  if (!rows[0]) throw billingError(403, 'Only an authorized responsible payer can access billing');
  return rows[0];
}
export async function auditBilling({ agencyId, userId, clientId = null, action, objectId = null }, db = pool) {
  const [written]=await db.execute('INSERT INTO family_billing_audit (agency_id, actor_user_id, client_id, action, object_id) VALUES (?, ?, ?, ?, ?)', [agencyId, userId || null, clientId, action, objectId]);
  // Keep the original billing audit row, and append explicit automation evidence
  // for reserved fixtures without relabeling historical rows or human activity.
  if(qaAutomationActorFor(userId))await db.execute('INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',[`family_billing_${action}`,userId,agencyId,qaAuditMetadataJson({clientId,objectId,billingAuditId:written?.insertId||null},userId)]);
}
export async function recordBillingConsent({ userId, agencyId, clientId = null, cardId = null, submissionId = null, purpose, consent, ip, userAgent }, db = pool, taskWaiver = null) {
  if (consent?.accepted !== true || ![BILLING_TERMS_VERSION,TUTORING_BILLING_TERMS_VERSION].includes(consent?.version) || !String(consent?.signatureName || '').trim()) throw billingError(400, 'Read and sign the current billing authorization');
  let current=await resolveBillingTerms({userId,agencyId,clientId},db);
  if(purpose==='responsible_payer' && consent.version===TUTORING_BILLING_TERMS_VERSION && clientId && (await requirePaymentAuthorizationLink(userId,clientId,agencyId,db)).tutoringAuthorizationOnly)current={terms:TUTORING_BILLING_TERMS,termsVersion:TUTORING_BILLING_TERMS_VERSION};
  if (consent?.accepted !== true || consent?.version !== current.termsVersion || !String(consent?.signatureName || '').trim()) throw billingError(400, 'Read and sign the current billing authorization');
  const terms = taskWaiver?.locale && taskWaiver.version === current.termsVersion ? taskWaiver.terms : current.terms;
  const evidence = { terms, ...(taskWaiver?.locale ? {locale:taskWaiver.locale} : {}), recurringLimitCents: consent.limitCents || null, frequency: purpose === 'recurring' ? (current.termsVersion===TUTORING_BILLING_TERMS_VERSION?'per agreed tutoring service':'per scheduled service or verified patient balance') : null, signatureName: String(consent.signatureName).trim().slice(0, 255), ip: String(ip || '').slice(0, 80), userAgent: String(userAgent || '').slice(0, 500), acceptedAt: new Date().toISOString() };
  const [r] = await db.execute(`INSERT INTO guardian_billing_consents (agency_id, guardian_user_id, client_id, payment_card_id, intake_submission_id, purpose, terms_version, terms_hash, evidence_encrypted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [agencyId, userId, clientId, cardId, submissionId, purpose, current.termsVersion, crypto.createHash('sha256').update(terms).digest('hex'), encryptFamilyBilling(evidence, `consent:${agencyId}:${userId}`)]);
  return r.insertId;
}

/** Shared statements grant read access, never liability or permission to charge. */
export async function requireStatementAccess(userId, clientId, agencyId, db = pool) {
  const link=await requireBillingLink(userId, clientId, agencyId, db);
  if(link.relationship_type==='self')return link;
  const [rows] = await db.execute(`SELECT 1 FROM client_billing_payers WHERE agency_id=? AND client_id=? AND guardian_user_id=? AND status='active'
    UNION ALL SELECT 1 FROM guardian_portal_policies WHERE agency_id=? AND client_id=? AND shared_billing=1
    UNION ALL SELECT 1 FROM family_statement_shares WHERE agency_id=? AND client_id=? AND guardian_user_id=? AND active=1`,
    [agencyId,clientId,userId,agencyId,clientId,agencyId,clientId,userId]);
  if (!rows.length) throw billingError(403,'Statement access is not authorized for this client');
  return link;
}
