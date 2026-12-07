import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import { clientAccess } from './safetyPlans/access.js';
import { requireNarrivaClient } from './narrivaAccess.service.js';
import { readStaffCareEligibility } from './staffCareEligibility.service.js';
import { providerBillingNpi } from './providerBillingNpi.service.js';
import { isFullyLicensedCredentialText } from '../utils/credentialNormalization.js';
import { parseObject, validDate, validNpi } from './supervisedBillingPolicy.service.js';
import { assertActualProgressSessionSnapshot, progressNoteServiceDate } from './clinicalProgressSessionGate.service.js';

const denied = () => Object.assign(new Error('An independently billable clinician-administrator with current clinical access to this chart is required.'),{status:403});
const scopedRoles = new Set(['admin','agency_admin','super_admin']);
const numberKeys = ['provider_credential_license_type_number','license_type_number','license_type_and_number','license_number'];
const expiryKeys = ['provider_credential_license_expiration_date','license_expires','license_expiration_date','license_expires_date'];

function profileValues(rows, keys, agencyId) {
  const candidates=rows.filter(row=>keys.includes(row.field_key) && String(row.value || '').trim());
  const local=candidates.filter(row=>Number(row.agency_id)===Number(agencyId));
  return (local.length ? local : candidates).map(row=>String(row.value).trim());
}

export async function coveringNoteAuthority(user,note,session,db=pool) {
  const actor={...user};
  if (!scopedRoles.has(actor.role) || actor.demoMode || actor.switchedFromUserId || !actor.id) throw denied();
  if (!note.client_id || !note.created_by_user_id || !session?.provider_user_id ||
      Number(note.clinical_session_id)!==Number(session.id) || Number(session.agency_id)!==Number(note.agency_id) ||
      Number(session.client_id)!==Number(note.client_id)) throw denied();
  const meta=parseObject(note.metadata_json);
  if ([meta.restricted,meta.privatePsychotherapyNote].some(v=>v===true || v==='true' || v===1 || v==='1')) throw denied();
  assertActualProgressSessionSnapshot(session);
  await requireNarrivaClient(actor,note.agency_id,note.client_id);
  if (!scopedRoles.has(actor.role)) throw denied();
  const chart=await clientAccess(actor,note.client_id,{write:true});
  if (Number(chart.agency_id)!==Number(note.agency_id)) throw denied();
  const care=await readStaffCareEligibility(actor.id,note.agency_id,db);
  if (!care.canProvideCare || !scopedRoles.has(care.agencyRole) || !isFullyLicensedCredentialText(care.credential)) throw denied();
  const [[member]]=await db.execute(`SELECT ua.claim_billing_mode,u.npi FROM user_agencies ua JOIN users u ON u.id=ua.user_id
    WHERE ua.user_id=? AND ua.agency_id=? AND ua.is_active=1`,[actor.id,note.agency_id]);
  if (member?.claim_billing_mode !== 'self' || !validNpi(await providerBillingNpi({agencyId:note.agency_id,userId:actor.id,coreNpi:member.npi},db))) throw denied();
  const [rows]=await db.execute(`SELECT d.field_key,d.agency_id,v.value FROM user_info_values v JOIN user_info_field_definitions d ON d.id=v.field_definition_id
    WHERE v.user_id=? AND (d.agency_id=? OR d.agency_id IS NULL) AND d.field_key IN (?,?,?,?,?,?,?,?)`,
    [actor.id,note.agency_id,...numberKeys,...expiryKeys]);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver'}).format(new Date());
  const serviceDate=progressNoteServiceDate(session,meta);
  if (!validDate(serviceDate) || serviceDate>today) throw denied();
  const numbers=profileValues(rows,numberKeys,note.agency_id),expirations=profileValues(rows,expiryKeys,note.agency_id);
  if (!numbers.length || !numbers.every(v=>/\d/.test(v)) || !expirations.length || !expirations.every(v=>validDate(v) && v>=today)) throw denied();
  return {writerUserId:Number(note.created_by_user_id),renderingUserId:Number(session.provider_user_id),signerUserId:Number(actor.id)};
}

export function coveringReviewToken(note,authority,snapshotHash) {
  return createHash('sha256').update(JSON.stringify([note.agency_id,note.client_id,note.id,note.clinical_session_id,
    authority.writerUserId,authority.renderingUserId,authority.signerUserId,snapshotHash])).digest('hex');
}

export function personalCoveringAttestation(authority,body) {
  const basis=typeof body?.basis==='string' ? body.basis.trim() : '';
  if (body?.responsibilityAccepted!==true || !basis || basis.length>2000) {
    throw Object.assign(new Error('Record the basis for attesting to this encounter and personally accept responsibility for this note.'),{status:400});
  }
  return {...authority,basis};
}
