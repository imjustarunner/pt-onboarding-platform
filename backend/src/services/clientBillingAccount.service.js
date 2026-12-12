import ClientContactAffiliation from '../models/ClientContactAffiliation.model.js';
import {isProBonoServiceCode} from '../utils/clinicalFundingPolicy.js';
import TenantService from '../models/TenantService.model.js';
import pool from '../config/database.js';
import { billingError, positiveId, requireBillingLink, requireBillingPartyLink, linkAllowsBilling, isPersonalBillingLink } from './familyBillingPolicy.service.js';
import { requireClient, transaction } from './familyLedger/policy.js';
import { clientSelfPayFunding } from './clientSelfPayFunding.service.js';
import { effectiveClientRates, serviceCode, serviceTotal } from './familyLedger/serviceRates.js';
import { encryptFamilyBilling, decryptFamilyBilling } from './familyBillingEncryption.service.js';
import { readClientInsurance } from './clientInsurance.service.js';
import { hasMedicaidCoverage } from '../utils/insurancePaymentPolicy.js';

const context = (agencyId, clientId) => `billing-responsibility:${agencyId}:${clientId}`;
export function normalizeResponsibleParty(input) {
  if (!['account', 'other'].includes(input?.kind)) throw billingError(400, 'Choose the client, a linked responsible payer, or someone else.');
  const contact = Object.fromEntries(['fullName', 'email', 'phone', 'address', 'city', 'state', 'postalCode'].map(key => [key, String(input.contact?.[key] || '').trim().slice(0, key === 'address' ? 500 : 255)]));
  if (input.kind === 'other' && Object.values(contact).some(value => !value)) throw billingError(400, 'Enter the responsible party’s name, email, phone and complete mailing address.');
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) throw billingError(400, 'Enter one valid billing email address.');
  return { kind: input.kind, userId: input.kind === 'account' ? positiveId(input.userId) : null, contact };
}

async function billingPartyDetails(agencyId, clientId, db = pool, staff = false) {
  await requireClient(agencyId, clientId, db);
  const [[party]] = await db.execute('SELECT * FROM client_billing_responsibility_profiles WHERE agency_id=? AND client_id=?', [agencyId, clientId]);
  const [accounts] = await db.execute(`SELECT u.id,u.first_name,u.last_name,u.email,COALESCE(u.phone_number,u.personal_phone,u.work_phone) AS phone,cg.relationship_type,cg.relationship_title,cg.access_enabled
    ${staff?",CASE WHEN cg.relationship_type='self' THEN c.address_street ELSE u.home_street_address END AS address,CASE WHEN cg.relationship_type='self' THEN c.address_city ELSE u.home_city END AS city,CASE WHEN cg.relationship_type='self' THEN c.address_state ELSE u.home_state END AS state,CASE WHEN cg.relationship_type='self' THEN c.address_zip ELSE u.home_postal_code END AS postalCode":''}
    FROM client_guardians cg JOIN clients c ON c.id=cg.client_id JOIN users u ON u.id=cg.guardian_user_id WHERE cg.client_id=? AND u.role IN ('client','client_guardian') ORDER BY cg.relationship_type='self' DESC,cg.created_at,u.id`, [clientId]);
  return { responsibleParty: party ? { kind: party.party_kind, userId: party.responsible_user_id, contact: decryptFamilyBilling(party.contact_encrypted, context(agencyId, clientId)), revision: party.revision } : null,
    needsResponsibleParty: !party, accounts: accounts.map(row => ({ id: row.id, name: [row.first_name, row.last_name].filter(Boolean).join(' '), email: row.email, phone: row.phone, relationship: row.relationship_type === 'self' ? 'Client (self)' : row.relationship_title || 'Guardian', ...(staff?{address:row.address,city:row.city,state:row.state,postalCode:row.postalCode}:{}),accessEnabled: !!row.access_enabled })) };
}

export async function clientBillingAccount(agencyId, clientId, db = pool) {
  const partyDetails = await billingPartyDetails(agencyId, clientId, db,true);
  const [effectiveRates,funding]=await Promise.all([effectiveClientRates(agencyId,clientId,db),clientSelfPayFunding(agencyId,clientId,null,db)]);
  const rates=effectiveRates.filter(r=>r.rateSource==='Client override');
  const [services] = await db.execute('SELECT service_code AS code, description FROM agency_medical_service_codes WHERE agency_id=? AND is_active=1 ORDER BY service_code', [agencyId]);
  const proBonoServices = await TenantService.listProBonoRates(agencyId, db);
  return { services: [...services.filter(service => !isProBonoServiceCode(service.code)), ...proBonoServices], ...partyDetails, rates, effectiveRates, funding };
}

export async function saveClientSelfPayFunding({ agencyId, clientId, proBono, revision, reason, actorUserId }) {
  if(typeof proBono!=='boolean'||!String(reason||'').trim()) throw billingError(400,'Choose a funding option and record the reason.');
  return transaction(async db=>{
    await requireClient(agencyId,clientId,db);
    await db.execute('SELECT id FROM clients WHERE id=? AND agency_id=? FOR UPDATE',[clientId,agencyId]);
    const current=await clientSelfPayFunding(agencyId,clientId,null,db);
    if(Number(revision)!==current.revision) throw billingError(409,'Funding changed. Refresh the client settings.');
    if(current.proBono===proBono)return current;
    const [saved]=await db.execute('INSERT INTO client_billing_account_events (agency_id,client_id,actor_user_id,action,evidence_encrypted) VALUES (?,?,?,?,?)',
      [agencyId,clientId,actorUserId,proBono?'self_pay_pro_bono':'self_pay_standard',encryptFamilyBilling({reason:String(reason).trim().slice(0,2000)},context(agencyId,clientId))]);
    return {proBono,revision:Number(saved.insertId)};
  });
}

export async function proposeResponsibleBillingContact({ agencyId, clientId, affiliationId, actorUserId }) {
  if (!Number.isSafeInteger(affiliationId) || affiliationId < 1) throw billingError(400, 'Choose a contact on this client.');
  return transaction(async db => {
    await requireClient(agencyId, clientId, db);
    await db.execute('SELECT id FROM clients WHERE id=? AND agency_id=? FOR UPDATE', [clientId, agencyId]);
    const row = await ClientContactAffiliation.findById(affiliationId, db);
    if (!row || Number(row.client_id) !== clientId || Number(row.agency_id) !== agencyId ||
        Number(row.is_active) !== 1 || Number(row.contact_is_active) !== 1) {
      throw billingError(404, 'This contact is no longer available on this client.');
    }
    const proposal = { affiliationId, fullName: row.contact_full_name, email: row.contact_email || '', phone: row.contact_phone || '' };
    await db.execute('INSERT INTO client_billing_account_events (agency_id,client_id,actor_user_id,action,evidence_encrypted) VALUES (?,?,?,?,?)',
      [agencyId, clientId, actorUserId, 'responsible_party_proposed', encryptFamilyBilling(proposal, context(agencyId, clientId))]);
    return proposal;
  });
}

export async function pendingResponsibleBillingContact(agencyId, clientId, db = pool) {
  const [[event]] = await db.execute(`SELECT action,evidence_encrypted FROM client_billing_account_events
    WHERE agency_id=? AND client_id=? AND action IN ('responsible_party_proposed','responsible_party_selected') ORDER BY id DESC LIMIT 1`, [agencyId, clientId]);
  if (event?.action !== 'responsible_party_proposed') return null;
  return decryptFamilyBilling(event.evidence_encrypted, context(agencyId, clientId));
}

export async function saveResponsibleParty({ agencyId, clientId, party, revision = 0, actorUserId }, portalRequest = false) {
  const normalized = normalizeResponsibleParty(party);
  return transaction(async db => {
    await requireClient(agencyId, clientId, db);
    await db.execute('SELECT id FROM clients WHERE id=? AND agency_id=? FOR UPDATE', [clientId, agencyId]);
    const [[previous]] = await db.execute('SELECT revision FROM client_billing_responsibility_profiles WHERE agency_id=? AND client_id=? FOR UPDATE', [agencyId, clientId]);
    if (portalRequest) {
      const link = await requireBillingPartyLink(actorUserId, clientId, agencyId, db);
      if (isPersonalBillingLink(link)) {
        const [assigned] = await activeBillingPayers(agencyId, clientId, db);
        if (previous || assigned.length) throw billingError(409, 'A billing party is already assigned. Contact the practice to change it.');
      }
      if (normalized.userId && normalized.userId !== Number(actorUserId)) {
        if (!isPersonalBillingLink(link)) throw billingError(403, 'Select your own account or enter the responsible party’s contact details.');
        const guardian = await requireBillingLink(normalized.userId, clientId, agencyId, db);
        if (guardian.relationship_type === 'self') throw billingError(403, 'Choose a linked guardian.');
      }
    }
    if (Number(previous?.revision || 0) !== Number(revision)) throw billingError(409, 'The responsible billing party changed. Refresh before saving.');
    if (normalized.userId) {
      const [[account]] = await db.execute(`SELECT u.first_name,u.last_name,u.email,COALESCE(u.phone_number,u.personal_phone,u.work_phone) AS phone,CASE WHEN cg.relationship_type='self' THEN c.address_street ELSE u.home_street_address END AS address,CASE WHEN cg.relationship_type='self' THEN c.address_city ELSE u.home_city END AS city,CASE WHEN cg.relationship_type='self' THEN c.address_state ELSE u.home_state END AS state,CASE WHEN cg.relationship_type='self' THEN c.address_zip ELSE u.home_postal_code END AS postalCode FROM client_guardians cg JOIN users u ON u.id=cg.guardian_user_id JOIN clients c ON c.id=cg.client_id WHERE cg.client_id=? AND cg.guardian_user_id=? AND u.role IN ('client','client_guardian')`, [clientId, normalized.userId]);
      if (!account) throw billingError(400, 'Choose an account linked to this client.');
      normalized.contact = { ...normalized.contact, fullName: [account.first_name, account.last_name].filter(Boolean).join(' '), email: account.email || '', phone: account.phone || '' };
      for(const key of ['address','city','state','postalCode'])if(!normalized.contact[key]&&account[key])normalized.contact[key]=account[key];
    }
    await db.execute('INSERT INTO client_billing_responsibility_profiles (agency_id,client_id,party_kind,responsible_user_id,contact_encrypted,revision,updated_by_user_id) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE party_kind=VALUES(party_kind),responsible_user_id=VALUES(responsible_user_id),contact_encrypted=VALUES(contact_encrypted),revision=VALUES(revision),updated_by_user_id=VALUES(updated_by_user_id)', [agencyId, clientId, normalized.kind, normalized.userId, encryptFamilyBilling(normalized.contact, context(agencyId, clientId)), Number(revision) + 1, actorUserId]);
    await db.execute('INSERT INTO client_billing_account_events (agency_id,client_id,actor_user_id,action,evidence_encrypted) VALUES (?,?,?,?,?)', [agencyId, clientId, actorUserId, 'responsible_party_selected', encryptFamilyBilling(normalized, context(agencyId, clientId))]);
    return { saved: true, revision: Number(revision) + 1 };
  });
}

export async function saveClientServiceRate({ agencyId, clientId, code, amountCents, priceBasis, revision = 0, reason, actorUserId }) {
  const proBono = isProBonoServiceCode(code);
  code = proBono ? String(code).trim().toUpperCase() : serviceCode(code);
  if (proBono) {
    if(Number(amountCents) !== 0 || priceBasis !== 'visit') throw billingError(400, 'Pro bono care uses a zero rate per visit.');
  } else serviceTotal(amountCents, priceBasis, 1);
  if (!String(reason || '').trim()) throw billingError(400, 'Record the agreed client self-pay terms.');
  return transaction(async db => {
    await requireClient(agencyId, clientId, db);
    await db.execute('SELECT id FROM clients WHERE id=? AND agency_id=? FOR UPDATE', [clientId, agencyId]);
    const insurance = await readClientInsurance(clientId, agencyId, db);
    const configured = proBono
      ? (await TenantService.listProBonoRates(agencyId, db)).some(row => row.code === code)
      : (await db.execute('SELECT id FROM agency_medical_service_codes WHERE agency_id=? AND service_code=? AND is_active=1', [agencyId, code]))[0].length > 0;
    if (!configured) throw billingError(400, 'Select a service code offered by this practice.');
    const [[client]] = await db.execute('SELECT primary_insurer_name FROM clients WHERE id=? AND agency_id=?', [clientId, agencyId]);
    const medicaid = hasMedicaidCoverage(insurance) || hasMedicaidCoverage({primary:{insurerName:client?.primary_insurer_name}});
    if (!proBono && medicaid) throw billingError(409, 'Medicaid-covered care cannot have a client self-pay override.');
    const [[previous]] = await db.execute('SELECT revision FROM client_patient_service_rates WHERE agency_id=? AND client_id=? AND service_code=? FOR UPDATE', [agencyId, clientId, code]);
    if (Number(previous?.revision || 0) !== Number(revision)) throw billingError(409, 'This client rate changed. Refresh before saving.');
    await db.execute('INSERT INTO client_patient_service_rates (agency_id,client_id,service_code,amount_cents,price_basis,revision,updated_by_user_id) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE amount_cents=VALUES(amount_cents),price_basis=VALUES(price_basis),revision=VALUES(revision),updated_by_user_id=VALUES(updated_by_user_id)', [agencyId, clientId, code, amountCents, priceBasis, Number(revision) + 1, actorUserId]);
    if(!medicaid&&!insurance?.primary?.insurerName&&!insurance?.secondary?.insurerName)await db.execute("INSERT INTO client_billing_readiness (agency_id,client_id,coverage_mode,setup_status,collection_policy,evidence_encrypted,updated_by_user_id) VALUES (?,?,'self_pay','incomplete','manual',?,?) ON DUPLICATE KEY UPDATE coverage_mode='self_pay',setup_status='incomplete',automatic_from=NULL,collection_policy='manual',evidence_encrypted=VALUES(evidence_encrypted),updated_by_user_id=VALUES(updated_by_user_id)",[agencyId,clientId,encryptFamilyBilling({reason:'Explicit client self-pay service override recorded; review signed terms and payer responsibility before collection.'},`billing-readiness:${agencyId}:${clientId}`),actorUserId]);
    await db.execute('INSERT INTO client_billing_account_events (agency_id,client_id,actor_user_id,action,evidence_encrypted) VALUES (?,?,?,?,?)', [agencyId, clientId, actorUserId, 'client_self_pay_rate_saved', encryptFamilyBilling({ code, amountCents, priceBasis, revision: Number(revision) + 1, reason: String(reason).trim().slice(0, 2000) }, context(agencyId, clientId))]);
    return { serviceCode: code, amountCents, priceBasis, revision: Number(revision) + 1 };
  });
}

function activeBillingPayers(agencyId, clientId, db) {
  return db.execute(`SELECT p.guardian_user_id AS userId,u.first_name,u.last_name FROM client_billing_payers p
    JOIN users u ON u.id=p.guardian_user_id WHERE p.agency_id=? AND p.client_id=? AND p.status='active'
    ORDER BY p.guardian_user_id`, [agencyId, clientId]);
}

export async function portalResponsibleParty({ userId, agencyId, clientId }, db = pool) {
  const link = await requireBillingPartyLink(userId, clientId, agencyId, db);
  const data = await billingPartyDetails(agencyId, clientId, db);
  const personal = isPersonalBillingLink(link);
  let party = data.responsibleParty;
  if (personal && !party) {
    const [assigned] = await activeBillingPayers(agencyId, clientId, db);
    if (assigned.length) party = { contact: { fullName: assigned.map(p => [p.first_name,p.last_name].filter(Boolean).join(' ')).join(', ') } };
  }
  if (personal && party) party = { contact: { fullName: party.contact?.fullName }, revision: party.revision };
  const accounts = data.accounts.filter(account => Number(account.id) === Number(userId));
  if (personal && !party) {
    for (const account of data.accounts) {
      if (!account.accessEnabled || Number(account.id) === Number(userId)) continue;
      try {
        const guardian = await requireBillingLink(account.id, clientId, agencyId, db);
        if (guardian.relationship_type !== 'self') accounts.push({ id: account.id, name: account.name, relationship: account.relationship, accessEnabled: true });
      } catch (error) {
        if (error.status !== 403) throw error;
      }
    }
  }
  return { responsibleParty: party, needsResponsibleParty: !party, canEditParty: !personal || !party,
    canManageBilling: linkAllowsBilling(link), accounts };
}

export async function guardianResponsibleParty({ userId, agencyId, clientId, party, revision }) {
  return saveResponsibleParty({ agencyId, clientId, party, revision, actorUserId: userId }, true);
}
