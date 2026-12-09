import { assertCompatibleGuardianLinks } from './clientEnrollmentMerge.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { randomUUID,createHash } from 'node:crypto';
import {schoolProtectedEvidence,schoolKeeperRequirement} from './schoolMergeOverlap.service.js';
import { schoolDuplicateChartColumns } from './clientNameDuplicate.service.js';
import { fullNameMatchKey, looksLikeInitialsOnly, isSchoolChart, requireMatchingClientIdentities, schoolReconciliationIdentity, validBirthDate } from '../utils/clientNameDuplicate.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { resolveClientRecordAccess } from './clientRecordAccess.service.js';

const reviewRoles = new Set(['admin', 'super_admin', 'support', 'staff']);
const linkRoles = new Set(['admin', 'super_admin', 'support']);
const chartRoles = new Set([...reviewRoles, 'provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant']);
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function clientDuplicateReviewAgencies(user) {
  if (!reviewRoles.has(user?.role)) throw fail(403, 'Client duplicate review requires staff access.');
  if (user.role === 'super_admin') {
    const [agencies] = await pool.execute('SELECT id, name FROM agencies WHERE COALESCE(is_archived, 0) = 0 ORDER BY name');
    return agencies.map(a => ({ id: Number(a.id), name: a.name }));
  }
  const agencies = await User.getAgencies(user.id);
  return agencies.filter(a => !a.is_platform_access_only && !a.is_legacy_access_only)
    .map(a => ({ id: Number(a.id), name: a.name }));
}

async function loadReviewRecords(db, ids, lock = false) {
  const [rows] = await db.execute(`SELECT c.id, c.status, c.agency_id, c.full_name, c.date_of_birth,c.initials,c.client_type,c.organization_id, org.organization_type, a.name AS agency_name, i.identity_id,
    ${schoolDuplicateChartColumns}
    FROM clients c JOIN agencies a ON a.id=c.agency_id
    LEFT JOIN agencies org ON org.id=c.organization_id
    LEFT JOIN client_chart_identity_members i ON i.client_id=c.id
    WHERE c.id IN (${ids.map(() => '?').join(',')}) ORDER BY c.id${lock ? ' FOR UPDATE' : ''}`, ids);
  return rows;
}

function assertReviewableRecords(rows, allowed, expectedCount) {
  if (rows.length !== expectedCount || rows.some(row => !allowed.has(Number(row.agency_id)))) {
    throw fail(403, 'Access to every selected client chart is required.');
  }
  const merged = rows.find(row => row.merged_into_client_id);
  if (merged) throw fail(409, `Chart #${merged.id} has already been merged. Open combined chart #${merged.merged_into_client_id}.`);

}

async function identitySets(db, records, allowed, lock = false) {
  const groups = [...new Set(records.map(record => record.identity_id).filter(Boolean))].sort();
  if (!groups.length) return groups;
  const [members] = await db.execute(`SELECT i.client_id, c.agency_id
    FROM client_chart_identity_members i JOIN clients c ON c.id = i.client_id
    WHERE i.identity_id IN (${groups.map(() => '?').join(',')})
    ORDER BY i.client_id${lock ? ' FOR UPDATE' : ''}`, groups);
  if (members.some(row => !allowed.has(Number(row.agency_id)))) {
    throw fail(403, 'Access to every chart in the existing link is required.');
  }
  if (groups.length > 1) {
    const selectedIds = new Set(records.map(record => Number(record.id)));
    if (members.some(row => !selectedIds.has(Number(row.client_id)))) {
      throw fail(409, 'Select and compare every active chart in both existing links before combining them.');
    }
  }
  return groups;
}

export async function reviewClientChartIdentity(user, keepId, sourceIds, {schoolReconciliation=false}={}) {
  if (!linkRoles.has(user?.role)) throw fail(403, 'Client identity review requires merge access.');
  const ids = [...new Set([keepId, ...sourceIds].map(Number))];
  if (ids.length < 2 || ids.length > 20 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
    throw fail(400, 'Select 2–20 valid client records.');
  }
  const allowed = new Set((await clientDuplicateReviewAgencies(user)).map(a => a.id));
  const records = await loadReviewRecords(pool, ids);
  assertReviewableRecords(records, allowed, ids.length);
  const crossAgency = new Set(records.map(record => Number(record.agency_id))).size > 1;
  if (!crossAgency && records.length !== 2 && records.some(isSchoolChart)) {
    throw fail(409, 'Review school charts two at a time so their enrollment, appointment and paperwork history can be compared.');
  }
  // Authorized database rows decide whether this is a school reconciliation;
  // directory projections and older callers may omit the school-mode flag.
  schoolReconciliation=!crossAgency && Boolean(schoolReconciliationIdentity(records));
  if (!schoolReconciliation) {
    if (!crossAgency && records.length === 2 && records.some(isSchoolChart)) {
      const dates = records.map(record => validBirthDate(record.date_of_birth));
      if (dates.every(Boolean) && dates[0] !== dates[1]) {
        throw fail(409, 'These school charts have different birth dates. Verify both dates against the original records before comparing them again.');
      }
      throw fail(409, 'Verify the school charts’ legal names, initials and birth dates. An initials-only chart needs matching initials and birth date, or a shared school and a birth date verified on one chart.');
    }
    if (crossAgency && records.some(row => String(row.status).toUpperCase() === 'ARCHIVED')) throw fail(409, 'Choose active charts to link across agencies.');
    requireMatchingClientIdentities(records);
  }
  const schoolIdentity=schoolReconciliation?schoolReconciliationIdentity(records):null;
  const evidence=schoolReconciliation?await schoolProtectedEvidence(pool,ids,{clinicalDb:clinicalPool}):null;
  const preserveClinicalCharts = schoolReconciliation?schoolKeeperRequirement(evidence).blocked:false;
  const schoolLinkReviewToken=schoolReconciliation&&preserveClinicalCharts?createHash('sha256').update(JSON.stringify({ids,records,evidence})).digest('hex'):null;
  if (records.some(row=>row.identity_id)) await identitySets(pool, records, allowed);
  return { ids, records, allowed, crossAgency, preserveClinicalCharts, schoolReconciliation,schoolIdentity,schoolLinkReviewToken };
}

export async function linkClientChartIdentity({ review, actorUserId,confirmSchoolIdentity=false,schoolLinkReviewToken=null }) {
  if (!review.crossAgency && !review.preserveClinicalCharts) throw fail(409, 'Choose charts that need to retain separate clinical histories.');
  if(review.schoolReconciliation && (!confirmSchoolIdentity || !review.schoolIdentity?.birthDate || !schoolLinkReviewToken || schoolLinkReviewToken!==review.schoolLinkReviewToken))throw fail(409,'Verify the school identity and birth date and refresh the chart-link comparison before continuing.');
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const records = await loadReviewRecords(db, review.ids, true);
    assertReviewableRecords(records, review.allowed, review.ids.length);
    if (records.some(row => Number(row.agency_id) !== Number(review.records.find(prior => Number(prior.id) === Number(row.id))?.agency_id))) {
      throw fail(409, 'An agency assignment changed. Reopen the duplicate review.');
    }
    if(review.schoolReconciliation){
      if(!schoolReconciliationIdentity(records)?.birthDate || JSON.stringify(records)!==JSON.stringify(review.records))throw fail(409,'School chart identity details changed. Refresh the chart-link comparison before continuing.');
    }else requireMatchingClientIdentities(records);
    const groups = await identitySets(db, records, review.allowed, true);
    const identityId = groups[0] || randomUUID();
    if (review.preserveClinicalCharts && !review.crossAgency) await copyLinkedChartGuardians(db, review.ids);

    for (const chart of records.filter(row => row.identity_id !== identityId)) {
      if (chart.identity_id) {
        await db.execute('UPDATE client_chart_identity_members SET identity_id = ? WHERE client_id = ?', [identityId, chart.id]);
      } else {
        await db.execute('INSERT INTO client_chart_identity_members (client_id, identity_id) VALUES (?, ?)', [chart.id, identityId]);
      }
      await db.execute(`INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
        VALUES (?, ?, 'linked_client_identity', ?, ?, 'Confirmed same-person charts; original clinical records and signatures retained')`,
      [chart.id, actorUserId, chart.identity_id || null, identityId]);
    }
    await db.commit();
    return { linked: true };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

// A same-agency merge retires source memberships and keeps any pre-existing
// cross-agency identity on the surviving chart. Other agencies are not edited.
export async function preserveMergedChartIdentity(db,{keepId,sourceIds,reviewedClientCharts,actorUserId}) {
 const ids=[Number(keepId),...sourceIds.map(Number)];
 const records=await loadReviewRecords(db,ids,true);
 if(reviewedClientCharts && records.some(row=>String(row.identity_id || '')!==String(reviewedClientCharts.find(prior=>Number(prior.id)===Number(row.id))?.identity_id || '')))throw fail(409,'Chart links changed. Reopen the merge comparison.');
 const groups=[...new Set(records.map(row=>row.identity_id).filter(Boolean))];
 if(!groups.length)return;
 const [members]=await db.execute(`SELECT client_id,identity_id FROM client_chart_identity_members WHERE identity_id IN (${groups.map(()=>'?')}) ORDER BY client_id FOR UPDATE`,groups);
 if(groups.length>1 && members.some(row=>!ids.includes(Number(row.client_id))))throw fail(409,'These charts belong to different existing agency links. Review those links before merging.');
 const keep=records.find(row=>Number(row.id)===Number(keepId));
 const identity=keep.identity_id || groups[0];
 if(!keep.identity_id){
  await db.execute('INSERT INTO client_chart_identity_members(client_id,identity_id) VALUES (?,?)',[keepId,identity]);
  await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
   VALUES (?,?,'merge_retained_chart_identity',NULL,?,'Retained existing cross-agency chart link on the combined chart; other agencies unchanged')`,[keepId,actorUserId,identity]);
 }
 await db.execute(`DELETE FROM client_chart_identity_members WHERE client_id IN (${sourceIds.map(()=>'?')})`,sourceIds);
}

// Resolve identity only for chart rows already authorized by the caller.
export async function attachCaseloadIdentities(rows, { idKey = 'id' } = {}) {
  const ids = [...new Set(rows.map(row => Number(row[idKey])).filter(id => id > 0))];
  if (!ids.length) return rows;
  const [members] = await pool.execute(
    `SELECT client_id, identity_id FROM client_chart_identity_members
     WHERE client_id IN (${ids.map(() => '?').join(',')})`, ids);
  const identityByClient = new Map(members.map(member => [Number(member.client_id), member.identity_id]));
  return rows.map(row => {
    const identityId = identityByClient.get(Number(row[idKey]));
    return identityId ? { ...row, caseload_identity: identityId } : row;
  });
}

export async function listLinkedClientCharts(user, clientId) {
  if (!chartRoles.has(user?.role)) throw fail(403, 'Client chart access is required.');
  const [[source]] = await pool.execute(`SELECT c.id, c.agency_id, c.organization_id, c.provider_id FROM clients c
    WHERE c.id=? AND COALESCE(c.status,'')<>'ARCHIVED'`, [clientId]);
  if (!source) throw fail(404, 'Client chart unavailable.');
  const access = await resolveClientRecordAccess({ userId: user.id, role: user.role, client: source });
  if (!access.ok) throw fail(access.status, access.message);
  const [rows] = await pool.execute(`SELECT c.id, c.agency_id, c.organization_id, c.provider_id,
    a.name AS agency_name, a.slug AS agency_slug
    FROM client_chart_identity_members opened
    JOIN client_chart_identity_members other ON other.identity_id=opened.identity_id
    JOIN clients c ON c.id=other.client_id
    JOIN agencies a ON a.id=c.agency_id
    WHERE opened.client_id=? AND c.id<>opened.client_id AND COALESCE(c.status,'')<>'ARCHIVED'
    ORDER BY a.name, c.id`, [clientId]);
  const permitted = [];
  for (const row of rows) {
    const result = await resolveClientRecordAccess({ userId: user.id, role: user.role, client: row });
    if (result.ok) permitted.push({ id: row.id, agencyId: row.agency_id, agencyName: row.agency_name, agencySlug: row.agency_slug });
  }
  return permitted;
}

// Same-agency signed charts remain separate. The explicit identity review keeps
// the existing guardian accounts on both charts; conflicting custody/permissions
// must be resolved before access can be copied. No new user or agency grant.
export async function copyLinkedChartGuardians(db, ids) {
  const [links]=await db.execute(`SELECT * FROM client_guardians WHERE client_id IN (${ids.map(()=>'?')}) FOR UPDATE`,ids);
  const byUser=new Map();
  for(const link of links){
    const prior=byUser.get(Number(link.guardian_user_id));
    if(prior)assertCompatibleGuardianLinks(prior,link);
    else byUser.set(Number(link.guardian_user_id),link);
  }
  if([...byUser.values()].filter(link=>Number(link.access_enabled)===1&&link.relationship_type!=='self').length>2)throw fail(409,'Review guardian access before linking these clinical charts.');
  for(const clientId of ids)for(const link of byUser.values()) {
    if(links.some(row=>Number(row.client_id)===Number(clientId)&&Number(row.guardian_user_id)===Number(link.guardian_user_id)))continue;
    await db.execute(`INSERT INTO client_guardians(client_id,guardian_user_id,relationship_type,relationship_title,access_enabled,permissions_json)
      VALUES(?,?,?,?,?,?)`,[clientId,link.guardian_user_id,link.relationship_type||'guardian',link.relationship_title||null,link.access_enabled,typeof link.permissions_json==='string'?link.permissions_json:JSON.stringify(link.permissions_json||{})]);
  }
}

/** Connect records for a verified portal account without extending chart access. */
export async function linkVerifiedPortalEnrollment({clientId, agencyId, userId}, database=pool) {
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    const [[home]] = await db.execute(`SELECT c.id,c.full_name,c.initials,c.date_of_birth FROM clients c
      WHERE c.id=? AND c.agency_id=? AND c.status<>'ARCHIVED'`, [clientId,agencyId]);
    const birthDate = validBirthDate(home?.date_of_birth);
    const name = fullNameMatchKey(home?.full_name);
    if (!name || !birthDate || looksLikeInitialsOnly(home.full_name,home.initials)) { await db.commit(); return false; }
    const [rows] = await db.execute(`SELECT c.id,c.agency_id,c.full_name,c.initials,i.identity_id,g.permissions_json
      FROM clients c JOIN client_guardians g ON g.client_id=c.id AND g.guardian_user_id=? AND g.access_enabled=1
      LEFT JOIN client_chart_identity_members i ON i.client_id=c.id
      WHERE c.date_of_birth=? AND c.status<>'ARCHIVED' ORDER BY c.id FOR UPDATE`, [userId,birthDate]);
    const matches = rows.filter(row => !ClientGuardian.isNoView(row.permissions_json)
      && !looksLikeInitialsOnly(row.full_name,row.initials) && fullNameMatchKey(row.full_name)===name);
    const agencies = new Set(matches.map(row => Number(row.agency_id)));
    const identities = new Set(matches.map(row => row.identity_id).filter(Boolean));
    if (!matches.some(row => Number(row.id)===Number(clientId)) || agencies.size < 2
      || agencies.size !== matches.length || identities.size > 1) { await db.commit(); return false; }
    const identity = [...identities][0] || randomUUID();
    for (const row of matches.filter(row => !row.identity_id)) {
      await db.execute('INSERT INTO client_chart_identity_members(client_id,identity_id) VALUES (?,?)', [row.id,identity]);
      await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
        VALUES (?,?,'linked_client_identity',NULL,?,'Matched verified family enrollment by legal name and birth date')`,[row.id,userId,identity]);
    }
    await db.commit();
    return true;
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}
