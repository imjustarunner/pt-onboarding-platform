import pool from '../config/database.js';
import { canWorkSharedPlatformSupportTicket, isActivePlatformSupportUser, sharedPlatformSupportVisibilitySql } from './sharedSupportEmailAccess.service.js';
import {canWorkPlotlineSupport} from './plotlineSupportAccess.service.js';
import {PLOTLINE_SUPPORT_SOURCE} from '../utils/plotlineSupport.js';
import { DEPARTMENTAL_GROUPS, groupKeyForIdentity, listUserDepartmentalGroupKeys } from './departmentalGroupAccess.service.js';
import { peopleOperationsAgencyIds } from './peopleOperationsAccess.service.js';

const specialized = new Set(['billing', 'payroll', 'credentialing', 'technology', 'people_operations']);
const addresses = value => new Set((String(typeof value === 'object' ? JSON.stringify(value) : value || '').toLowerCase()
  .match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []));

export async function ticketDepartmentKeys(ticket, db = pool) {
  if (ticket?.agency_id && String(ticket.topic || '').toLowerCase() === 'people_operations') return ['people_operations'];
  if (ticket?.source_channel !== 'email' || !ticket.agency_id) return [];
  const recipients = addresses(ticket.source_email_recipients);
  if (recipients.size) {
    const [identities] = await db.execute(`SELECT e.*,i.kind,i.owner_user_id FROM email_sender_identities e
      LEFT JOIN communication_inboxes i ON i.sender_identity_id=e.id WHERE e.agency_id=? AND e.is_active=1`, [ticket.agency_id]);
    const keys = [...new Set(identities.filter(i => recipients.has(String(i.from_email || '').toLowerCase()))
      .map(groupKeyForIdentity).filter(Boolean))];
    if (keys.length) return keys;
  }
  const topic = String(ticket.topic || '').toLowerCase();
  return specialized.has(topic) ? [topic] : [];
}

export async function canWorkDepartmentTicket({ ticket, userId, db = pool, departmentKeys }) {
  if (await canWorkSharedPlatformSupportTicket({ticket,userId,db})) return true;
  if(ticket?.created_by_source_key===PLOTLINE_SUPPORT_SOURCE)return canWorkPlotlineSupport(userId,db);
  const keys = departmentKeys ?? await ticketDepartmentKeys(ticket, db);
  if (!keys.length) return false;
  const allowed = await listUserDepartmentalGroupKeys({ agencyId: ticket.agency_id, userId, db });
  return keys.some(key => allowed.includes(key));
}

/** Filter before pagination and counting; opening a thread uses the same grants. */
export async function appendDepartmentTicketVisibility({ userId, where, params, requireDepartment = false, db = pool }) {
  const [identities] = await db.execute(`SELECT e.*,i.kind,i.owner_user_id FROM email_sender_identities e
    LEFT JOIN communication_inboxes i ON i.sender_identity_id=e.id WHERE e.is_active=1`);
  const allowedByAgency = new Map();
  const sharedSupport = identities.some(identity=>groupKeyForIdentity(identity)==='support')
    && await isActivePlatformSupportUser(userId,db) ? sharedPlatformSupportVisibilitySql() : null;
  const allowedMatches = [];
  const allowedParams = [];
  const departmentalMatches = [];
  const departmentalParams = [];
  for (const identity of identities) {
    const key = groupKeyForIdentity(identity);
    if (!key) continue;
    const aid = Number(identity.agency_id);
    if (!allowedByAgency.has(aid)) allowedByAgency.set(aid, await listUserDepartmentalGroupKeys({ agencyId: aid, userId, db }));
    const topic = DEPARTMENTAL_GROUPS[key].topic;
    const match = [`LOWER(COALESCE(t.source_email_recipients,'')) LIKE ?`];
    const values = [`%"${String(identity.from_email).toLowerCase()}"%`];
    if (specialized.has(topic)) { match.push("LOWER(COALESCE(t.topic,''))=?"); values.push(topic); }
    const condition = `(t.source_channel='email' AND t.agency_id=? AND (${match.join(' OR ')}))`;
    departmentalMatches.push(condition);
    departmentalParams.push(aid, ...values);
    if (allowedByAgency.get(aid).includes(key)) {
      allowedMatches.push(condition);
      allowedParams.push(aid, ...values);
    }
  }
  if (departmentalMatches.length) {
    where.push(`(NOT (${departmentalMatches.join(' OR ')})${allowedMatches.length ? ` OR ${allowedMatches.join(' OR ')}` : ''}${sharedSupport ? ` OR ${sharedSupport}` : ''})`);
    params.push(...departmentalParams, ...allowedParams);
  }
  if (requireDepartment) {
    const peopleOperations = await peopleOperationsAgencyIds(userId, db);
    const peopleOperationsMatch = peopleOperations.length
      ? [`(LOWER(COALESCE(t.topic,''))='people_operations' AND t.agency_id IN (${peopleOperations.map(() => '?').join(',')}))`] : [];
    where.push(`(${[...allowedMatches, ...peopleOperationsMatch, ...(sharedSupport?[sharedSupport]:[]), 't.created_by_user_id=?', 't.claimed_by_user_id=?'].join(' OR ')})`);
    params.push(...allowedParams, ...peopleOperations, userId, userId);
  }
}
