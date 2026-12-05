import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import IntakeLink from '../models/IntakeLink.model.js';
import Encryption from './documentEncryption.service.js';
import { ensureTenantFormsMailbox } from './tenantMessageMailboxes.service.js';
import { sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';
import { referralFail as fail, referralText, referralUuid } from './secureReferralPolicy.js';
import { RANGE_TENANT_SQL } from './mentalRange.service.js';
import { guardianClientPrivacy } from './guardianClientPrivacy.service.js';
import { fullNameMatchKey, looksLikeInitialsOnly, validBirthDate } from '../utils/clientNameDuplicate.js';

const STAFF = new Set(['admin', 'super_admin', 'support', 'staff']);
const FAMILY = new Set(['client', 'guardian', 'client_guardian']);
const PROVIDERS = new Set(['provider', 'provider_plus', 'intern', 'intern_plus']);
const CHANNELS = new Set(['counseling', 'tutoring', 'bridge', 'evaluation']);
const CONSENT_VERSION = 'contact-referral-2026-12-04';
const json = data => typeof data === 'string' ? JSON.parse(data) : data;
const norm = value => String(value || '').trim().toLowerCase();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const number = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const aad = row => JSON.stringify({ purpose: 'collective_contact_referral', id: row.id, agencyId: Number(row.source_agency_id) });
const intakePath = row => row.packet_key && row.status === 'accepted' ? `/intake/${row.packet_key}` : null;
const portalPath = 'https://auricwell.com/guardian?referrals=1';

async function transaction(pool, work) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const result = await work(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally { db.release(); }
}

async function sendNotice({ agencyId, recipient, reference, sourceName, providerName, packet = false, actorId }) {
  const { forms } = await ensureTenantFormsMailbox(agencyId);
  const content = packet
    ? `${sourceName} has sent you enrollment forms. Sign in to the family portal to open them.\n\n${portalPath}`
    : `${providerName || 'Your care team'} at ${sourceName} has prepared a referral. Sign in to the family portal to review and accept or decline it.\n\n${portalPath}`;
  const result = await sendEmailFromIdentity({
    agencyId, senderIdentityId: forms.id, to: recipient,
    subject: packet ? 'Your enrollment forms are ready' : 'Review your secure referral',
    text: content, templateType: 'secure_referral_permission', privateReferralRequestId: reference,
    source: 'manual', generatedByUserId: actorId
  });
  if (result?.pendingApproval || result?.queued) return 'queued';
  return notificationTransportReceipt(result, agencyId).accepted ? 'sent' : 'failed';
}

async function publishedEnrollmentPacket(agencyId, {serviceType}) {
  const tutoring = ['tutoring','evaluation'].includes(serviceType);
  const [rows] = await pool.execute(`SELECT l.public_key AS publicKey FROM intake_links l
    WHERE l.organization_id=? AND l.is_active=1 AND l.language_code='en' AND (
      (?='bridge' AND l.master_channel='bridge' AND l.inherits_office_master=1 AND l.public_key LIKE 'office-intake-bridge-%')
      OR (?='counseling' AND l.id IN (SELECT published_intake_link_id FROM agency_office_intake_masters WHERE agency_id=?))
      OR (? AND l.master_channel='tutoring' AND l.form_type=? AND COALESCE(l.is_active,0)=1
        AND l.public_key LIKE 'tutoring-%' AND l.public_key NOT LIKE 'referral-enroll-%')
    ) ORDER BY l.id LIMIT 1`, [agencyId,serviceType,serviceType,agencyId,tutoring,serviceType==='evaluation'?'evaluation':'intake']);
  return rows[0];
}

export function createCollectiveContactReferralService({ db: poolDb = pool, clients = Client, links = IntakeLink, encryption = Encryption,
  send = sendNotice, findPacket = publishedEnrollmentPacket, privacy = guardianClientPrivacy } = {}) {
  const event = (db, id, actorId, type) => db.execute(`INSERT INTO collective_contact_referral_events
    (referral_id, actor_user_id, event_type) VALUES (?, ?, ?)`, [id, actorId, type]);

  async function staffAccess(db, user, agencyId) {
    if (!user?.id || user.demoMode || (user.scopedAgencyId && Number(user.scopedAgencyId) !== Number(agencyId))) {
      throw fail('This referral is outside your agency access.', 403);
    }
    const [[membership]] = await db.execute(`SELECT 1 AS allowed FROM user_agencies
      WHERE user_id=? AND agency_id=? AND is_active=1`, [user.id, agencyId]);
    if (!membership && user.role !== 'super_admin') throw fail('Active agency membership is required.', 403);
  }

  async function source(db, user, clientId, lock = false) {
    if (!STAFF.has(user?.role) && !PROVIDERS.has(user?.role)) throw fail('Agency staff or assigned provider access is required.', 403);
    const [[row]] = await db.execute(`SELECT c.id,c.agency_id,c.full_name,c.initials,c.date_of_birth,c.provider_id,c.status,
      a.name AS agency_name, a.slug AS agency_slug, CONCAT_WS(' ',p.first_name,p.last_name) AS provider_name
      FROM clients c JOIN agencies a ON a.id=c.agency_id JOIN mental_range_memberships m ON m.agency_id=a.id AND m.included=1
      LEFT JOIN users p ON p.id=c.provider_id WHERE c.id=? AND a.is_active=1 AND COALESCE(a.is_archived,0)=0 AND ${RANGE_TENANT_SQL}${lock ? ' FOR UPDATE' : ''}`, [clientId]);
    if (!row || norm(row.status) === 'archived') throw fail('This chart is unavailable for a collective referral.', 404);
    await staffAccess(db, user, row.agency_id);
    if (PROVIDERS.has(user.role) && Number(row.provider_id) !== Number(user.id)) {
      const [[assignment]] = await db.execute(`SELECT 1 AS assigned FROM client_service_enrollments
        WHERE client_id=? AND agency_id=? AND provider_user_id=? AND is_active=1 LIMIT 1`, [row.id, row.agency_id, user.id]);
      if (!assignment) throw fail('Choose a client assigned to you.', 403);
    }
    return row;
  }

  async function contacts(db, chart, onlyId = null, lock = false) {
    const [rows] = await db.execute(`SELECT g.*, u.email,u.first_name,u.last_name,u.phone_number
      FROM client_guardians g JOIN users u ON u.id=g.guardian_user_id WHERE g.client_id=?
      AND g.access_enabled=1 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
      AND u.role IN ('client','guardian','client_guardian') AND u.email IS NOT NULL
      ${onlyId ? 'AND u.id=?' : ''}${lock ? ' FOR UPDATE' : ''}`, onlyId ? [chart.id, onlyId] : [chart.id]);
    const result = [];
    for (const row of rows) {
      if (ClientGuardian.isNoView(row.permissions_json) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm(row.email))) continue;
      const self = row.relationship_type === 'self';
      const dob = validBirthDate(chart.date_of_birth);
      const adultCutoff = new Date();
      adultCutoff.setUTCFullYear(adultCutoff.getUTCFullYear() - 18);
      if (!self && (!dob || dob <= adultCutoff.toISOString().slice(0, 10) || await privacy({ clientId: chart.id, guardianUserId: row.guardian_user_id }, db))) continue;
      if (!self && !['guardian','parent','mother','father','legal_guardian'].includes(norm(row.relationship_type))) continue;
      result.push(row);
    }
    return result;
  }

  async function destinations(db, sourceAgencyId) {
    const [rows] = await db.execute(`SELECT a.id,a.name,a.slug FROM agencies a JOIN mental_range_memberships m ON m.agency_id=a.id AND m.included=1
      WHERE a.id<>? AND a.is_active=1 AND COALESCE(a.is_archived,0)=0 AND ${RANGE_TENANT_SQL} ORDER BY a.name`, [sourceAgencyId]);
    return rows;
  }

  async function options(clientId, user) {
    const chart = await source(poolDb, user, clientId);
    const [practices, recipients] = await Promise.all([destinations(poolDb, chart.agency_id), contacts(poolDb, chart)]);
    return { destinations: practices, recipients: recipients.map(row => ({
      id: row.guardian_user_id, name: [row.first_name, row.last_name].filter(Boolean).join(' '), email: row.email
    })) };
  }

  async function encode(row, value) {
    const { encryptedBuffer, ...metadata } = await encryption.encryptBuffer(Buffer.from(JSON.stringify(value)), { aad: aad(row) });
    return [encryptedBuffer, JSON.stringify(metadata)];
  }

  async function decode(row) {
    return JSON.parse((await encryption.decryptBuffer({ ...json(row.encryption_metadata), encryptedBuffer: row.encrypted_details, aad: aad(row) })).toString());
  }

  async function submit(clientId, input, user) {
    const service = referralText(input, 'service', 160, true);
    const reason = referralText(input, 'reason', 600, true);
    if (!referralUuid(input.requestId)) throw fail('Refresh the referral form before submitting.');
    const { row, value, fresh } = await transaction(poolDb, async db => {
      const chart = await source(db, user, clientId, true);
      if (looksLikeInitialsOnly(chart.full_name, chart.initials)) throw fail('Record the verified legal name before sending a referral.', 409);
      const practice = (await destinations(db, chart.agency_id)).find(item => Number(item.id) === number(input.destinationId));
      const contact = (await contacts(db, chart, number(input.recipientId))).find(item => Number(item.guardian_user_id) === number(input.recipientId));
      if (!practice || !contact) throw fail('Choose a receiving practice and an authorized family account.');
      const [[prior]] = await db.execute('SELECT * FROM collective_contact_referrals WHERE id=? FOR UPDATE', [input.requestId]);
      if (prior) {
        if (Number(prior.created_by_user_id) !== Number(user.id) || Number(prior.source_client_id) !== Number(chart.id)
          || Number(prior.destination_agency_id) !== Number(practice.id) || Number(prior.recipient_user_id) !== Number(contact.guardian_user_id)) throw fail('Start a new referral for this recipient.', 409);
        const saved = await decode(prior);
        if (saved.service !== service || saved.reason !== reason) throw fail('The referral was already saved with different details.', 409);
        return { row: prior, value: saved, fresh: ['pending','failed'].includes(prior.delivery_state) && prior.status === 'pending' };
      }
      const [[pending]] = await db.execute(`SELECT id FROM collective_contact_referrals WHERE source_client_id=? AND destination_agency_id=?
        AND status='pending' AND expires_at>UTC_TIMESTAMP() LIMIT 1`, [chart.id, practice.id]);
      if (pending) throw fail('A referral to this practice is already waiting for the family’s decision.', 409);
      const row = { id: input.requestId, source_agency_id: chart.agency_id };
      const expiresAt = new Date(Date.now() + 14 * 86400000);
      const value = { clientName: chart.full_name, contactName: [contact.first_name, contact.last_name].filter(Boolean).join(' '),
        email: norm(contact.email), phone: contact.phone_number || '', sourceName: chart.agency_name,
        providerName: chart.provider_name || 'Your care team', destinationName: practice.name,
        service, reason, expiresOn: expiresAt.toISOString().slice(0,10), version: CONSENT_VERSION };
      value.terms = `I authorize ${value.sourceName} to share ${value.clientName}’s name, my name and contact details, and the requested service with ${practice.name} so that its team may contact me about the referral. I may revoke this permission in my portal at any time. Revocation stops future use of this referral permission. Actions already taken and records of my choice are retained. This permission is voluntary and applies only to contact about this referral.`;
      await db.execute(`INSERT INTO collective_contact_referrals
        (id,source_client_id,source_agency_id,destination_agency_id,recipient_user_id,created_by_user_id,encrypted_details,encryption_metadata,expires_at)
        VALUES (?,?,?,?,?,?,?,?,?)`, [row.id, chart.id, chart.agency_id, practice.id, contact.guardian_user_id, user.id, ...await encode(row,value), expiresAt]);
      await event(db, row.id, user.id, 'requested');
      return { row, value, fresh: true };
    });
    if (!fresh) return { id: row.id, deliveryState: row.delivery_state };
    const [claim] = await poolDb.execute(`UPDATE collective_contact_referrals SET delivery_state='sending'
      WHERE id=? AND status='pending' AND delivery_state IN ('pending','failed')`, [row.id]);
    if (!claim.affectedRows) return { id: row.id, deliveryState: 'pending' };
    let deliveryState;
    try { deliveryState = await send({ agencyId: row.source_agency_id, recipient: value.email, sourceName: value.sourceName, providerName: value.providerName, reference: row.id, actorId: user.id }); }
    catch { deliveryState = 'unknown'; }
    await poolDb.execute('UPDATE collective_contact_referrals SET delivery_state=? WHERE id=?', [deliveryState,row.id]);
    return { id: row.id, deliveryState };
  }

  async function familyRow(db, id, user, lock = false) {
    if (!FAMILY.has(user?.role) || user.demoMode || !referralUuid(id)) throw fail('Sign in to the family account invited to review this referral.', 403);
    const [[row]] = await db.execute(`SELECT * FROM collective_contact_referrals WHERE id=? AND recipient_user_id=?${lock ? ' FOR UPDATE' : ''}`, [id,user.id]);
    if (!row) throw fail('Referral unavailable.', 404);
    return row;
  }

  const status = row => row.status === 'pending' && +new Date(row.expires_at) <= Date.now() ? 'expired' : row.status;
  async function familyList(user) {
    if (!FAMILY.has(user?.role) || user.demoMode) throw fail('Sign in to your family account.', 403);
    const [rows] = await poolDb.execute('SELECT * FROM collective_contact_referrals WHERE recipient_user_id=? ORDER BY created_at DESC LIMIT 50', [user.id]);
    return { items: await Promise.all(rows.map(async row => {
      const value = await decode(row);
      return { id: row.id, status: status(row), ...value, reviewHash: hash(value), acceptedAt: row.accepted_at,
        revokedAt: row.revoked_at, packetPath: intakePath(row), packetChannel: row.packet_channel };
    })) };
  }

  async function newDestinationChart(db, row, sourceChart, contact, value) {
    // The source chart being referred is the verified identity. Email locates a
    // portal account and never collapses several children on the same account.
    const [[agency]] = await db.execute('SELECT id FROM agencies WHERE id=? AND is_active=1 AND COALESCE(is_archived,0)=0 FOR UPDATE', [row.destination_agency_id]);
    if (!agency) throw fail('The receiving practice is unavailable.', 409);
    const [[membership]] = await db.execute('SELECT identity_id FROM client_chart_identity_members WHERE client_id=? FOR UPDATE', [sourceChart.id]);
    const birthDate = validBirthDate(sourceChart.date_of_birth) || null;
    const [matches] = await db.execute(`SELECT c.id,c.full_name,c.date_of_birth,i.identity_id,g.permissions_json FROM clients c
      JOIN client_guardians g ON g.client_id=c.id AND g.guardian_user_id=? AND g.access_enabled=1
      LEFT JOIN client_chart_identity_members i ON i.client_id=c.id
      WHERE c.agency_id=? AND c.status<>'ARCHIVED' AND (i.identity_id=? OR c.date_of_birth=?) FOR UPDATE`,
    [contact.guardian_user_id,row.destination_agency_id,membership?.identity_id || null,birthDate]);
    const verified = matches.filter(match => {
      const mayUse = !ClientGuardian.isNoView(match.permissions_json) || json(match.permissions_json)?.referralContactOnly === true;
      return mayUse && (membership?.identity_id && match.identity_id === membership.identity_id
        || birthDate && validBirthDate(match.date_of_birth) === birthDate && fullNameMatchKey(match.full_name) === fullNameMatchKey(sourceChart.full_name));
    });
    if (verified.length > 1 || (membership?.identity_id && verified[0]?.identity_id && verified[0].identity_id !== membership.identity_id)) {
      throw fail('The receiving office needs to review this referral before the file can be opened.', 409);
    }
    let destinationId = verified[0]?.id;
    if (!destinationId) {
      const names = value.clientName.trim().split(/\s+/);
      const client = await clients.create({ agency_id: row.destination_agency_id, organization_id: row.destination_agency_id,
        full_name: value.clientName, initials: names[0].slice(0,3) + (names.length > 1 ? names.at(-1).slice(0,3) : ''),
        status: 'PENDING_REVIEW', source: 'DIGITAL_FORM', client_type: 'basic_nonclinical',
        created_by_user_id: row.created_by_user_id, submission_date: new Date().toISOString().slice(0,10)
      }, { executor: db, hydrate: false });
      destinationId = client.id;
      await db.execute(`INSERT INTO client_agency_assignments (client_id,agency_id,is_primary,is_active) VALUES (?,?,TRUE,TRUE)`, [destinationId,row.destination_agency_id]);
      await db.execute(`INSERT INTO client_guardians (client_id,guardian_user_id,relationship_type,access_enabled,permissions_json)
        VALUES (?,?,?,TRUE,?)`, [destinationId,contact.guardian_user_id,contact.relationship_type,JSON.stringify({ noView: true, referralContactOnly: true })]);
    }
    const identityId = membership?.identity_id || verified[0]?.identity_id || randomUUID();
    if (!membership) await db.execute('INSERT INTO client_chart_identity_members (client_id,identity_id) VALUES (?,?)', [sourceChart.id,identityId]);
    if (!verified[0]?.identity_id) await db.execute('INSERT INTO client_chart_identity_members (client_id,identity_id) VALUES (?,?)', [destinationId,identityId]);
    return destinationId;
  }

  async function notifyPractice(db, row, clientId, title, message) {
    await db.execute(`INSERT INTO notifications (type,severity,title,message,user_id,agency_id,related_entity_type,related_entity_id,actor_source)
      SELECT DISTINCT 'client_assigned','info',?,?,u.id,?,'client',?,'collective_referral'
      FROM user_agencies ua JOIN users u ON u.id=ua.user_id WHERE ua.agency_id=? AND ua.is_active=1
      AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.role IN ('admin','support','staff')`,
    [title,message,row.destination_agency_id,clientId,row.destination_agency_id]);
  }

  async function respond(id, input, user) {
    return transaction(poolDb, async db => {
      const row = await familyRow(db,id,user,true);
      if (input.decision === 'revoke') {
        if (row.status === 'revoked') return { status: 'revoked' };
        if (row.status !== 'accepted') throw fail('Only an accepted referral can be revoked.', 409);
        await db.execute("UPDATE collective_contact_referrals SET status='revoked',revoked_at=UTC_TIMESTAMP() WHERE id=?", [id]);
        await event(db,id,user.id,'revoked');
        await notifyPractice(db,row,row.destination_client_id,'Referral contact permission revoked','Stop outreach under this referral. Review the existing chart for any separate consent.');
        return { status: 'revoked' };
      }
      if (row.status === 'accepted' && input.decision === 'accept') return { status: 'accepted' };
      if (status(row) !== 'pending') throw fail('This referral is no longer available.', 409);
      const value = await decode(row);
      if (input.reviewHash !== hash(value)) throw fail('Open the current referral terms before deciding.', 409);
      if (input.decision === 'decline') {
        await db.execute("UPDATE collective_contact_referrals SET status='declined' WHERE id=?", [id]);
        await event(db,id,user.id,'declined');
        return { status: 'declined' };
      }
      if (input.decision !== 'accept' || input.authorityConfirmed !== true) throw fail('Confirm that you are authorized to accept these terms.');
      const [[chart]] = await db.execute('SELECT id,agency_id,full_name,date_of_birth,status FROM clients WHERE id=? FOR UPDATE', [row.source_client_id]);
      const [contact] = chart ? await contacts(db,chart,Number(user.id),true) : [];
      if (!chart || Number(chart.agency_id) !== Number(row.source_agency_id) || norm(chart.status) === 'archived'
        || chart.full_name !== value.clientName || !contact || norm(contact.email) !== value.email || (contact.phone_number || '') !== value.phone) {
        throw fail('The referring office needs to confirm the current contact or identity information before this referral can be accepted.', 409);
      }
      const clientId = await newDestinationChart(db,row,chart,contact,value);
      await db.execute("UPDATE collective_contact_referrals SET status='accepted',accepted_at=UTC_TIMESTAMP(),destination_client_id=? WHERE id=?", [clientId,id]);
      await event(db,id,user.id,'accepted');
      await notifyPractice(db,row,clientId,'New referral ready for contact','Open the client chart to review the requested service and send the appropriate enrollment packet.');
      return { status: 'accepted' };
    });
  }

  async function incoming(clientId,user) {
    if (!STAFF.has(user?.role)) throw fail('Agency intake access is required.',403);
    const [[chart]] = await poolDb.execute('SELECT agency_id FROM clients WHERE id=?', [clientId]);
    if (!chart) throw fail('Chart unavailable.',404);
    await staffAccess(poolDb,user,chart.agency_id);
    const [rows] = await poolDb.execute(`SELECT * FROM collective_contact_referrals WHERE destination_client_id=?
      AND destination_agency_id=? AND status IN ('accepted','revoked') ORDER BY created_at DESC LIMIT 20`, [clientId,chart.agency_id]);
    return { items: await Promise.all(rows.map(async row => {
      const { service, contactName, email, phone } = await decode(row);
      return { id:row.id, status:row.status, service, packetChannel:row.packet_channel,
        ...(row.status === 'accepted' ? { contactName,email,phone } : {}) };
    })) };
  }

  async function issuePacket(clientId,id,input,user) {
    if (!STAFF.has(user?.role) || !CHANNELS.has(input.channel) || !referralUuid(id)) throw fail('Choose an enrollment packet.');
    const result = await transaction(poolDb, async db => {
      const [[row]] = await db.execute('SELECT * FROM collective_contact_referrals WHERE id=? AND destination_client_id=? FOR UPDATE', [id,clientId]);
      if (!row || row.status !== 'accepted') throw fail('Current contact permission is required.',409);
      await staffAccess(db,user,row.destination_agency_id);
      if (row.packet_link_id) return { state:'available', channel:row.packet_channel };
      const value = await decode(row);
      const [[recipient]] = await db.execute('SELECT email,is_active,is_archived FROM users WHERE id=? FOR UPDATE', [row.recipient_user_id]);
      if (!recipient || !Number(recipient.is_active) || Number(recipient.is_archived) || norm(recipient.email) !== value.email) {
        throw fail('Ask the family to confirm an updated contact before sending forms.',409);
      }
      const published = await findPacket(row.destination_agency_id,{serviceType:input.channel});
      const base = published ? await links.findByPublicKey(published.publicKey) : null;
      if (!base?.is_active || Number(base.organization_id) !== Number(row.destination_agency_id)) throw fail('Publish the selected enrollment packet before sending it.',409);
      const key = `referral-enroll-${randomBytes(20).toString('hex')}`;
      const link = await links.create({ publicKey:key, title:base.title, organizationId:row.destination_agency_id,
        formType:base.form_type, languageCode:base.language_code, inheritsOfficeMaster:!!base.inherits_office_master,
        masterChannel:base.master_channel, createClient:true, createGuardian:true, requiresAssignment:true,
        intakeFields:base.intake_fields, intakeSteps:base.intake_steps, allowedDocumentTemplateIds:base.allowed_document_template_ids,
        createdByUserId:user.id
      },db);
      await db.execute('UPDATE collective_contact_referrals SET packet_link_id=?,packet_key=?,packet_channel=? WHERE id=?', [link.id,key,input.channel,id]);
      await event(db,id,user.id,'packet_issued');
      return { state:'available', channel:input.channel, agencyId:row.destination_agency_id, value };
    });
    if (!result.value) return result;
    let deliveryState;
    try { deliveryState = await send({ agencyId:result.agencyId, recipient:result.value.email, sourceName:result.value.destinationName,
      reference:id, packet:true, actorId:user.id }); }
    catch { deliveryState = 'unknown'; }
    return { state:result.state, channel:result.channel, deliveryState };
  }

  async function packetAccess(user,key) {
    if (!FAMILY.has(user?.role) || user.demoMode) throw fail('Sign in to the invited family account.',403);
    const [[row]] = await poolDb.execute(`SELECT r.*,c.full_name,c.date_of_birth,g.relationship_type,g.permissions_json,
      EXISTS(SELECT 1 FROM intake_submissions s WHERE s.intake_link_id=r.packet_link_id AND s.status='submitted') AS completed FROM collective_contact_referrals r
      JOIN clients c ON c.id=r.destination_client_id AND c.agency_id=r.destination_agency_id AND c.status<>'ARCHIVED'
      JOIN client_guardians g ON g.client_id=c.id AND g.guardian_user_id=r.recipient_user_id AND g.access_enabled=1
      WHERE r.packet_key=? AND r.recipient_user_id=? AND r.status='accepted'`, [key,user.id]);
    if (!row || (ClientGuardian.isNoView(row.permissions_json) && json(row.permissions_json)?.referralContactOnly !== true)) return null;
    const value = await decode(row);
    if (norm(user.email) !== value.email) throw fail('Ask the receiving team to update the enrollment contact.',403);
    return { status:Number(row.completed) ? 'completed' : 'sent', relationship:row.relationship_type, client_id:row.destination_client_id, agency_id:row.destination_agency_id,
      guardian_user_id:row.recipient_user_id, expectedClient:{id:row.destination_client_id,full_name:row.full_name,date_of_birth:row.date_of_birth},
      contactName:value.contactName, email:value.email, phone:value.phone };
  }

  return { options, submit, familyList, respond, incoming, issuePacket, packetAccess };
}

export const collectiveContactReferrals = createCollectiveContactReferralService();
