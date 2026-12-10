import {terminationReferralContext} from './clientTerminationReferral.service.js';
import { canViewDemoExchange } from '../utils/clientExchangeDemo.js';
import { hasClientDemoIdentity } from '../utils/clientExchangeDemo.js';
import { isDemoExchangeClient, viewerMayOpenDemoExchange } from './clientExchangeDemo.service.js';
import { assertExchangeEssentials } from '../../../frontend/src/navigation/clientExchangeEssentials.js';
import { resolveExchangeLocation } from '../../../frontend/src/navigation/clientExchangeLocation.js';
import { scheduleFromIntake } from '../utils/clientExchangeSchedule.js';
import { loadExchangeWaivers, loadExchangeWaiversBatch } from './clientExchangeWaivers.service.js';
import { exchangeStaffRole, normalizeExchangeQualification } from '../../../frontend/src/navigation/clientExchangePolicy.js';
import Agency from '../models/Agency.model.js';
import { eligibleExchangeProvider, exchangeProviderSql } from '../utils/clientExchangeProvider.js';
import { loadExchangeProvider, loadExchangeOpenings, evaluateCurrentExchangeFit, exchangeProviderAudit, exchangeListingForEvaluation } from './clientExchangeEligibility.service.js';
import { loadExchangeOfficeCoverage } from './clientExchangeOfficeCoverage.service.js';
import { evaluateExchangeListing, exchangeNeedsOpenings } from '../utils/clientExchangeMatching.js';
import { normalizeExchangeLocation } from '../../../frontend/src/navigation/clientExchangeLocation.js';
import { validateMatchingPreferences } from '../../../frontend/src/navigation/providerFocus.js';
import { providerHasAssignedClientAccess } from './clientRecordAccess.service.js';
import { exchangeSafeValue, exchangeSafeText } from '../utils/clientExchangePrivacy.js';
import { normalizeExchangeSchedule } from '../utils/clientExchangeSchedule.js';
import { insertExchangeListing } from './clientExchangePosting.service.js';
import pool from '../config/database.js';
import { loadClientExchangeSummary } from './clientExchangeSummary.service.js';
import { supportExchangeSummary } from '../utils/supportExchangeSummary.js';
import { mergeExchangeSummary, mergeCurrentExchangeSummary, summaryItems } from '../utils/clientExchangeSummary.js';
import { createExchangeClaim, resolveExchangeClaim, withdrawExchangeListing } from './clientExchangeClaims.service.js';
import { notifyExchangeAssignment } from './clientExchangeNotifications.service.js';
import Client from '../models/Client.model.js';
import ClientStatusHistory from '../models/ClientStatusHistory.model.js';
import { generateUniqueSixDigitClientCode } from '../utils/clientCode.js';
import { resolvePaperworkStatusId, seedClientAffiliations, seedClientPaperworkItems } from '../utils/clientProvisioning.js';
import { enrichPendingClientsWithPacketStatus } from './enrollmentPacketQueue.service.js';
import { getClientStatusIdByKey } from '../utils/clientStatusCatalog.js';
import { loadClientEnrollmentSubjects, normalizeEnrollmentSubject } from './clientExchangeEnrollmentSubject.service.js';

/**
 * Client Exchange (Office clients)
 *
 * Foundation for a marketplace-style reassignment flow: a provider (or
 * support/admin) posts an anonymized listing for an office/clinical client
 * that needs a new provider. Other providers request the assignment; the
 * current provider (or support/admin) approves or denies. Approval reassigns
 * the client's provider and closes out the listing.
 *
 * Deliberately anonymized: listing payloads never carry the client's name,
 * identifier code, contact info, or DOB — only clinically-relevant metadata
 * (age band, presenting problems, diagnoses, preferences) so a browsing
 * provider can judge fit before the client's identity is revealed (on
 * approval, via the normal client record).
 */

const OFFICE_CLIENT_TYPES = ['clinical', 'learning', 'basic_nonclinical'];


function safeJson(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return value;
}

function parseJsonColumn(value) {
  if (value == null) return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function mapListingRow(row) {
  if (!row) return null;
  return {
    isDemo: !!row.demo_exchange,
    id: Number(row.id),
    agencyId: Number(row.agency_id),
    clientId: row.client_id != null ? Number(row.client_id) : null,
    postedByUserId: Number(row.posted_by_user_id),
    postedByName: [row.posted_by_first_name, row.posted_by_last_name].filter(Boolean).join(' ') || null,
    currentProviderUserId: row.current_provider_user_id != null ? Number(row.current_provider_user_id) : null,
    currentProviderName: [row.current_provider_first_name, row.current_provider_last_name].filter(Boolean).join(' ') || null,
    referralKind: row.referral_kind || 'transfer',
    serviceType: row.service_type || 'individual',
    targetProviderUserId: row.target_provider_user_id ? Number(row.target_provider_user_id) : null,
    status: row.status,
    demographics: parseJsonColumn(row.demographics_json),
    presentingProblems: parseJsonColumn(row.presenting_problems_json),
    presentingProblemSource: parseJsonColumn(row.preferences_json)?.presentingProblemSource || null,
    presentingProblemUpdatedAt: parseJsonColumn(row.preferences_json)?.presentingProblemUpdatedAt || null,
    diagnoses: parseJsonColumn(row.diagnoses_json),
    preferences: parseJsonColumn(row.preferences_json),
    notes: row.notes || null,
    clientType: row.client_client_type || null,
    pendingRequestCount: Number(row.pending_request_count || 0),
    closedAt: row.closed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapRequestRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    listingId: Number(row.listing_id),
    requestingProviderUserId: Number(row.requesting_provider_user_id),
    requestingProviderName: [row.requesting_first_name, row.requesting_last_name].filter(Boolean).join(' ') || null,
    status: row.status,
    message: row.message || null,
    acknowledgedWarnings: parseJsonColumn(row.acknowledged_warnings_json) || [],
    resolvedByUserId: row.resolved_by_user_id != null ? Number(row.resolved_by_user_id) : null,
    resolvedAt: row.resolved_at || null,
    denialReason: row.denial_reason || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Agency providers see client initials in the exchange. Chart links and internal
 * identifiers remain restricted to staff, the poster, and the assigned provider.
 */
function isPrivilegedViewer({ viewerRole, viewerUserId, listing }) {
  const role = String(viewerRole || '').toLowerCase();
  if (['admin', 'super_admin', 'support', 'staff'].includes(role)) return true;
  if (!viewerUserId) return false;
  const uid = Number(viewerUserId);
  return uid === Number(listing.posted_by_user_id) || uid === Number(listing.current_provider_user_id || 0);
}

function redactListing(listing, { viewerRole, viewerUserId, qaDemoViewer = false }) {
  if (listing.demo_exchange && !canViewDemoExchange(viewerRole) && !qaDemoViewer) return null;
  const mapped = mapListingRow(listing);
  if (!mapped) return null;
  if (String(viewerRole || '').toLowerCase() === 'support') Object.assign(mapped, supportExchangeSummary(mapped));
  mapped.demoRequestAllowed = Boolean(listing.demo_exchange && qaDemoViewer);
  mapped.canViewAudit = exchangeStaffRole(viewerRole);
  mapped.canManageClaims = ['admin', 'super_admin', 'support', 'staff'].includes(String(viewerRole || '').toLowerCase())
    || Number(viewerUserId) === Number(listing.current_provider_user_id)
    || (!listing.current_provider_user_id && Number(viewerUserId) === Number(listing.posted_by_user_id));
  if (listing.target_provider_user_id && Number(listing.target_provider_user_id) !== Number(viewerUserId)
    && !isPrivilegedViewer({ viewerRole, viewerUserId, listing })) return null;
  if (isPrivilegedViewer({ viewerRole, viewerUserId, listing })) {
    return {
      ...mapped,
      clientInitials: listing.client_initials || null,
      clientIdentifierCode: listing.client_identifier_code || null,
      clientIdentifier: listing.client_identifier_code || listing.client_initials || null
    };
  }
  // Redacted view for browsing providers: strip identifying fields.
  const { clientId, postedByName, currentProviderName, ...rest } = mapped;
  return { ...rest, clientId: null, clientInitials: listing.client_initials || null, currentProviderName: null };
}

export async function listListings({ agencyId, status, viewerUserId, viewerRole, personalFit = false }) {
  const aid = Number(agencyId);
  if (!aid) return [];
  const values = [aid];
  let where = 'l.agency_id = ?';
  if (status) {
    const statuses = Array.isArray(status) ? status : String(status).split(',').map((s) => s.trim()).filter(Boolean);
    if (statuses.length) {
      where += ` AND l.status IN (${statuses.map(() => '?').join(',')})`;
      values.push(...statuses);
    }
  }
  const [rows] = await pool.execute(
    `SELECT l.*,
            c.initials AS client_initials,
            c.identifier_code AS client_identifier_code,
            c.client_type AS client_client_type,
            poster.first_name AS posted_by_first_name, poster.last_name AS posted_by_last_name,
            provider.first_name AS current_provider_first_name, provider.last_name AS current_provider_last_name,
            (SELECT COUNT(*) FROM client_exchange_requests r WHERE r.listing_id = l.id AND r.status = 'pending') AS pending_request_count
     FROM client_exchange_listings l
     LEFT JOIN clients c ON c.id = l.client_id
     LEFT JOIN users poster ON poster.id = l.posted_by_user_id
     LEFT JOIN users provider ON provider.id = l.current_provider_user_id
     WHERE ${where}
     ORDER BY FIELD(l.status, 'open', 'requested', 'approved', 'withdrawn', 'closed'), l.created_at DESC`,
    values
  );
  for (let i = 0; i < (rows || []).length; i += 5) {
    await Promise.all(rows.slice(i, i + 5).map(hydrateListingSummary));
  }
  const qaDemoViewer = await viewerMayOpenDemoExchange({ userId: viewerUserId, role: viewerRole, agencyId: aid });
  const listings = (rows || []).map((row) => redactListing(row, { viewerUserId, viewerRole, qaDemoViewer })).filter(Boolean);
  await attachViewerFit(listings, { viewerUserId, viewerRole, agencyId: aid, sourceRows: rows, personalFit });
  return listings;
}

async function hydrateListingSummary(row) {
  if (!row.client_id) return row;
  const client = await Client.findById(row.client_id);
  if (!client || Number(client.agency_id) !== Number(row.agency_id)) return row;
  row.demo_exchange = await isDemoExchangeClient({client,clientId:row.client_id,agencyId:row.agency_id});
  if (!['open', 'requested'].includes(row.status)) {
    for (const field of ['diagnoses_json', 'presenting_problems_json', 'demographics_json']) row[field] = exchangeSafeValue(parseJsonColumn(row[field]), client);
    const preferences = parseJsonColumn(row.preferences_json) || {};
    preferences.sharedMatchingConcern = exchangeSafeText(preferences.sharedMatchingConcern, client) || null;
    if (preferences.sharedSchedulingNotes != null) preferences.sharedSchedulingNotes = exchangeSafeText(preferences.sharedSchedulingNotes, client);
    if (preferences.schedule) preferences.schedule.notes = exchangeSafeText(preferences.schedule.notes, client);
    row.preferences_json = preferences; row.notes = exchangeSafeText(row.notes, client);
    return row;
  }
  const saved = await loadClientExchangeSummary({ client });
  const preferences = parseJsonColumn(row.preferences_json) || {};
  const summary = mergeCurrentExchangeSummary(saved, {
    presentingProblems: preferences.additionalPresentingProblems ?? (saved.presentingProblems.length ? [] : parseJsonColumn(row.presenting_problems_json)),
    preferences,
    demographics: parseJsonColumn(row.demographics_json)
  }, client);
  summary.preferences.presentingProblemSource = saved.presentingProblemSource;
  summary.preferences.presentingProblemUpdatedAt = saved.presentingProblemUpdatedAt;
  row.diagnoses_json = exchangeSafeValue(summary.diagnoses, client);
  row.presenting_problems_json = exchangeSafeValue(summary.presentingProblems, client);
  row.demographics_json = exchangeSafeValue(summary.demographics, client);
  row.preferences_json = { ...summary.preferences, sharedMatchingConcern: exchangeSafeText(summary.preferences.sharedMatchingConcern, client) || null, sharedSchedulingNotes: summary.preferences.sharedSchedulingNotes == null ? null : exchangeSafeText(summary.preferences.sharedSchedulingNotes, client), schedule: summary.preferences.schedule ? { ...summary.preferences.schedule, notes: exchangeSafeText(summary.preferences.schedule.notes, client) } : undefined };
  row.notes = exchangeSafeText(row.notes, client);
  return row;
}

async function getRawListingById(listingId) {
  const [rows] = await pool.execute(
    `SELECT l.*,
            c.initials AS client_initials,
            c.identifier_code AS client_identifier_code,
            c.client_type AS client_client_type,
            poster.first_name AS posted_by_first_name, poster.last_name AS posted_by_last_name,
            provider.first_name AS current_provider_first_name, provider.last_name AS current_provider_last_name,
            (SELECT COUNT(*) FROM client_exchange_requests r WHERE r.listing_id = l.id AND r.status = 'pending') AS pending_request_count
     FROM client_exchange_listings l
     LEFT JOIN clients c ON c.id = l.client_id
     LEFT JOIN users poster ON poster.id = l.posted_by_user_id
     LEFT JOIN users provider ON provider.id = l.current_provider_user_id
     WHERE l.id = ?
     LIMIT 1`,
    [Number(listingId)]
  );
  return rows?.[0] || null;
}

// Internal matching input. Callers must authorize tenant access before using this;
// return only decision explanations to support, never this clinical summary.
export async function getListingForMatching(listingId) {
  const row = await getRawListingById(listingId);
  if (!row) return null;
  await hydrateListingSummary(row);
  return mapListingRow(row);
}

export async function getListingById(listingId, { viewerUserId, viewerRole, personalFit = false } = {}) {
  const row = await getRawListingById(listingId);
  if (!row) return null;
  await hydrateListingSummary(row);
  const qaDemoViewer = await viewerMayOpenDemoExchange({ userId: viewerUserId, role: viewerRole, agencyId: row.agency_id });
  const listing = redactListing(row, { viewerUserId, viewerRole, qaDemoViewer });
  if (listing) await attachViewerFit([listing], { viewerUserId, viewerRole, agencyId: listing.agencyId, sourceRows: [row], personalFit });
  return listing;
}

export async function attachViewerFit(listings, { viewerUserId, viewerRole, agencyId, sourceRows = [], personalFit = false }) {
  if (!viewerUserId || !listings.length) return;
  // This is always the current viewer's provider record; admin privileges do not
  // substitute another provider or imply that this person is eligible to request.
  const context = await loadExchangeProvider({ userId: viewerUserId, agencyId });
  if (!context.user && !personalFit && ['admin', 'super_admin', 'support', 'staff'].includes(String(viewerRole || '').toLowerCase())) return;
  const needsSchedule = listings.some(exchangeNeedsOpenings);
  let openings;
  if (context.user && needsSchedule) {
    try { openings = await loadExchangeOpenings({ userId: viewerUserId, agencyId, scheduleAgencyId: context.profile?.agencyAvailability?.scheduleAgencyId || agencyId }); }
    catch { /* The canonical evaluator keeps unavailable scheduling evidence unverified. */ }
  }
  const sources=new Map(sourceRows.map(row=>[Number(row.id),row]));
  const evaluated=listings.map(listing=>sources.has(Number(listing.id))?mapListingRow(sources.get(Number(listing.id))):listing);
  let officeCoverage;
  if(context.user && evaluated.some(row=>['in_person','either'].includes(String(row.preferences?.modality || row.preferences?.preferredModality || '').toLowerCase()))){
    try {officeCoverage=await loadExchangeOfficeCoverage({userId:context.user.id,agencyId,officeIds:context.profile?.agencyAvailability?.officeIds});}
    catch {officeCoverage={known:false,cities:[],officeIds:[]};}
  }
  const waiversByListing=context.user?await loadExchangeWaiversBatch({listingIds:listings.map(row=>row.id),userId:viewerUserId,agencyId}):new Map();
  for(let i=0;i<listings.length;i++){
    const listing=listings[i];
    listing.viewerFit=evaluateExchangeListing({...context,waivers:waiversByListing.get(Number(listing.id))||[],officeCoverage,listing:evaluated[i],...openings});
    if(needsSchedule&&!openings)listing.viewerFit.canNotify=false;
  }
}

export async function getMatchingAudit(listingId, { viewerUserId, viewerRole }) {
  const row = await getRawListingById(listingId);
  if (!row || !isPrivilegedViewer({ viewerUserId, viewerRole, listing: row })) return null;
  await hydrateListingSummary(row);
  if (row.demo_exchange && !canViewDemoExchange(viewerRole)) return null;
  return exchangeProviderAudit({ listing: mapListingRow(row), agencyId: Number(row.agency_id) });
}

export async function createListing({
  agencyId,
  clientId,
  postedByUserId,
  demographics = null,
  presentingProblems = null,
  diagnoses = null,
  preferences = null,
  notes = null,
  onlyUnassigned = false,
  referralKind = 'transfer',
  serviceType = 'individual',
  targetProviderUserId = null,
  terminationWorkflowId = null,
  viewerRole = null
}) {
  const aid = Number(agencyId);
  const cid = Number(clientId);
  const posterId = Number(postedByUserId);
  if (!aid || !cid || !posterId) {
    throw new Error('agencyId, clientId, and postedByUserId are required');
  }

  const client = await Client.findById(cid);
  if (!client) throw new Error('Client not found');
  if (Number(client.agency_id) !== aid) throw new Error('Client does not belong to this agency');
  if (!canViewDemoExchange(viewerRole) && await isDemoExchangeClient({client,agencyId:aid})) throw Object.assign(new Error('Demo referrals are restricted to Support and administrators'),{status:403});

  if (!['transfer', 'additional_service'].includes(referralKind)) throw Object.assign(new Error('Invalid referral purpose'), { status: 400 });
  if (!['individual', 'family', 'couples', 'group', 'other'].includes(serviceType)) throw Object.assign(new Error('Invalid service type'), { status: 400 });
  const transition=await terminationReferralContext({workflowId:terminationWorkflowId,agencyId:aid,clientId:cid,actorId:posterId});
  if (!transition && !['admin', 'super_admin', 'support', 'staff'].includes(String(viewerRole || '').toLowerCase())
    && Number(client.provider_id) !== posterId && !(await providerHasAssignedClientAccess({ userId: posterId, clientId: cid, client }))) {
    throw Object.assign(new Error('Only the assigned provider or office staff can refer this client'), { status: 403 });
  }
  if (referralKind === 'additional_service' && !client.provider_id) throw Object.assign(new Error('Assign the current therapist before referring for additional services'),{status:400});
  if (targetProviderUserId != null) {
    if (!Number.isInteger(Number(targetProviderUserId)) || Number(targetProviderUserId) <= 0) throw Object.assign(new Error('Invalid target provider'), { status: 400 });
    await assertReferralProvider(aid, Number(targetProviderUserId));
    if (Number(targetProviderUserId) === Number(transition?.provider_user_id || client.provider_id)) throw Object.assign(new Error('Select a different provider'), { status: 400 });
  }
  preferences = safeJson(preferences);
  if (preferences?.providerQualification != null) preferences = {...preferences,providerQualification:normalizeExchangeQualification(preferences.providerQualification)};
  if (preferences?.schedule != null) preferences = { ...preferences, schedule: normalizeExchangeSchedule(preferences.schedule) };
  if (preferences?.matchingPreferences != null) preferences = { ...preferences, matchingPreferences: validateMatchingPreferences(preferences.matchingPreferences,{maxSelections:0}) };
  const savedSummary = await loadClientExchangeSummary({ client });
  const sharedSummary = mergeExchangeSummary(savedSummary, {
    demographics: safeJson(demographics), preferences: safeJson(preferences),
    presentingProblems: safeJson(presentingProblems), diagnoses: safeJson(diagnoses)
  });
  sharedSummary.preferences.serviceLocation = normalizeExchangeLocation(sharedSummary.preferences.serviceLocation, {
    required: !onlyUnassigned && ['in_person', 'either'].includes(String(safeJson(preferences)?.modality || '').toLowerCase())
  });
  if(Object.hasOwn(preferences || {},'serviceLocation') && preferences.serviceLocation !== savedSummary.preferences.serviceLocation)sharedSummary.preferences.serviceLocationSource='preference';
  sharedSummary.preferences.additionalPresentingProblems = summaryItems(presentingProblems);
  // Only text deliberately prepared in this referral becomes a shared concern.
  sharedSummary.preferences.sharedMatchingConcern = exchangeSafeText(summaryItems(presentingProblems).join('\n') || savedSummary.preferences?.sharedMatchingConcern, client) || null;
  sharedSummary.preferences.presentingProblemSource = savedSummary.presentingProblemSource;
  sharedSummary.preferences.presentingProblemUpdatedAt = savedSummary.presentingProblemUpdatedAt;
  ({ demographics, preferences, presentingProblems, diagnoses } = sharedSummary);

  const inserted = await insertExchangeListing({ agencyId: aid, clientId: cid, postedByUserId: posterId,
    summary: sharedSummary, notes, onlyUnassigned, referralKind, serviceType, targetProviderUserId, currentProviderUserId:transition?.provider_user_id });
  const result = { insertId: inserted.listingId };
  const resolvedCurrentProvider = inserted.currentProviderId;
  if (!inserted.created) {
    const listing = await getListingById(inserted.listingId, { viewerUserId: posterId, viewerRole });
    return { ...listing, alreadyPosted: true };
  }

  try {
    const OfficeAcceptance = await import('./officeClientAcceptance.service.js');
    if (referralKind === 'transfer') await OfficeAcceptance.recordExchangePosted({
      clientId: cid,
      providerUserId: resolvedCurrentProvider || posterId,
      listingId: result.insertId,
    });
  } catch (e) {
    console.warn('[createListing] office acceptance tracking failed:', e?.message || e);
  }

  // Referral alerts belong to the matched-provider notification path below.
  // Broadcasting into Office Available bypassed matching and generated unrelated
  // unread-message reminder emails for every member of that channel.
  const listing = await getListingById(result.insertId, { viewerUserId: posterId, viewerRole });
  listing.notifications = { pending: true };
  return listing;
}

export async function withdrawListing({ listingId, actingUserId, viewerRole }) {
  await withdrawExchangeListing({ listingId, actingUserId });
  return getListingById(listingId, { viewerUserId: actingUserId, viewerRole });
}

export async function createRequest({ listingId, requestingProviderUserId, message = null, acknowledgedWarnings = [] }) {
  const { requestId } = await createExchangeClaim({ listingId, requestingProviderUserId, message, acknowledgedWarnings });
  return getRequestById(requestId);
}

/** Minimal duplicate lookup; callers must first verify access to this client record. */
export async function listOpenClientReferrals({ clientId, agencyId }) {
  const [rows] = await pool.execute(`SELECT id, referral_kind, service_type, status FROM client_exchange_listings
    WHERE client_id = ? AND agency_id = ? AND status IN ('open', 'requested') ORDER BY id`, [Number(clientId), Number(agencyId)]);
  return rows.map(row => ({ id: Number(row.id), referralKind: row.referral_kind || 'transfer', serviceType: row.service_type || 'individual', status: row.status }));
}

export async function getExchangeListingScope(listingId) {
  const [[row]]=await pool.execute('SELECT id,agency_id AS agencyId FROM client_exchange_listings WHERE id=?',[listingId]);
  return row || null;
}

export async function getRequestById(requestId) {
  const [rows] = await pool.execute(
    `SELECT r.*, u.first_name AS requesting_first_name, u.last_name AS requesting_last_name
     FROM client_exchange_requests r
     LEFT JOIN users u ON u.id = r.requesting_provider_user_id
     WHERE r.id = ?
     LIMIT 1`,
    [Number(requestId)]
  );
  return mapRequestRow(rows?.[0] || null);
}

export async function listRequestsForListing(listingId, { viewerUserId, viewerRole } = {}) {
  const listing = await getRawListingById(listingId);
  if (!listing) return [];
  await hydrateListingSummary(listing);
  const qaDemoViewer = await viewerMayOpenDemoExchange({ userId: viewerUserId, role: viewerRole, agencyId: listing.agency_id });
  if (listing.demo_exchange && !canViewDemoExchange(viewerRole) && !qaDemoViewer) return [];
  const privileged = isPrivilegedViewer({ viewerRole, viewerUserId, listing });
  const [rows] = await pool.execute(
    `SELECT r.*, u.first_name AS requesting_first_name, u.last_name AS requesting_last_name
     FROM client_exchange_requests r
     LEFT JOIN users u ON u.id = r.requesting_provider_user_id
     WHERE r.listing_id = ?
     ORDER BY FIELD(r.status, 'pending', 'approved', 'denied', 'withdrawn'), r.created_at ASC`,
    [Number(listingId)]
  );
  const visibleRows = privileged ? rows : rows.filter(row => Number(row.requesting_provider_user_id) === Number(viewerUserId));
  const mapped = await Promise.all((visibleRows || []).map(async row => {
    const context = await loadExchangeProvider({ userId: row.requesting_provider_user_id, agencyId: listing.agency_id });
    const waivers = await loadExchangeWaivers({ listingId: listing.id, userId: row.requesting_provider_user_id });
    return { ...mapRequestRow(row), fit: await evaluateCurrentExchangeFit({ context: { ...context, waivers }, listing: exchangeListingForEvaluation(mapListingRow(listing)) }) };
  }));
  if (privileged) return mapped;
  // Non-privileged viewers only ever see their own request rows.
  return mapped.filter((r) => Number(r.requestingProviderUserId) === Number(viewerUserId || 0));
}

export async function listMyRequests({ agencyId, requestingProviderUserId }) {
  const aid = Number(agencyId);
  const uid = Number(requestingProviderUserId);
  if (!aid || !uid) return [];
  const [rows] = await pool.execute(
    `SELECT r.*, u.first_name AS requesting_first_name, u.last_name AS requesting_last_name,
            l.status AS listing_status, l.agency_id AS listing_agency_id,l.client_id AS listing_client_id
     FROM client_exchange_requests r
     JOIN client_exchange_listings l ON l.id = r.listing_id
     LEFT JOIN users u ON u.id = r.requesting_provider_user_id
     WHERE r.requesting_provider_user_id = ? AND l.agency_id = ?
     ORDER BY r.created_at DESC`,
    [uid, aid]
  );
  const qaDemoViewer = await viewerMayOpenDemoExchange({ userId: uid, agencyId: aid });
  const visible=[];
  for (const row of rows || []) {
    if (!qaDemoViewer && await isDemoExchangeClient({clientId:row.listing_client_id,agencyId:aid})) continue;
    visible.push({...mapRequestRow(row),listingStatus:row.listing_status});
  }
  return visible;
}

/**
 * Approve or deny a pending request. Approval reassigns the client's
 * provider (logged via the normal status-history trail), closes the
 * listing, and auto-denies any other pending requests for the same listing.
 */
export async function listReferralProviders(agencyId) {
  const agency = await Agency.findById(agencyId);
  const [rows] = await pool.execute(`SELECT DISTINCT u.* FROM users u JOIN user_agencies ua ON ua.user_id = u.id
    WHERE ua.agency_id = ? AND ${exchangeProviderSql} ORDER BY u.first_name, u.last_name`, [Number(agencyId)]);
  return rows.filter(user => eligibleExchangeProvider(user, agency)).map(({ id, first_name, last_name }) => ({ id, first_name, last_name }));
}
async function assertReferralProvider(agencyId, userId) {
  const providers = await listReferralProviders(agencyId);
  if (!providers.some(p => Number(p.id) === Number(userId))) throw Object.assign(new Error('Select an active provider in this agency'), { status: 400 });
}

export async function resolveRequest(options) {
  const { listing, request } = await resolveExchangeClaim(options);
  if (options.action === 'approve') {
    await notifyExchangeAssignment({ listing, request, actingUserId: options.actingUserId }).catch(error => {
      console.error('[clientExchange] Assignment notification failed', { listingId: listing.id, error: error?.message });
    });
  }
  return getRequestById(options.requestId);
}

/**
 * Referred: Awaiting acceptance — office clients assigned to a provider but still
 * within the acceptance window (not yet posted to exchange or marked current).
 * Uses office_client_assignment_events for accurate tracking.
 */
// Only pending enrollment lifecycle states can be in this queue, even when a
// current chart is missing its provider. Keep both legacy and configured status.
const awaitingEnrollment = `c.status IN ('PENDING_REVIEW', 'PACKET', 'SCREENER')
         AND NOT EXISTS (SELECT 1 FROM client_statuses cs WHERE cs.id = c.client_status_id
           AND LOWER(cs.status_key) IN ('current', 'active', 'active_services', 'terminated', 'declined', 'on_hold'))`;
const demoEnrollmentGuardian = `EXISTS (
       SELECT 1 FROM client_guardians cg JOIN users g ON g.id = cg.guardian_user_id
       WHERE cg.client_id = c.id AND (
         LOWER(TRIM(COALESCE(g.email, ''))) REGEXP '@(.*[.])?example([.]com)?$'
         OR LOWER(TRIM(COALESCE(g.personal_email, ''))) REGEXP '@(.*[.])?example([.]com)?$'
         OR LOWER(TRIM(COALESCE(g.work_email, ''))) REGEXP '@(.*[.])?example([.]com)?$')
      ) AS demo_guardian_email`;
function enrollmentIsDemo(row) {
  return Number(row.is_demo) === 1 || Number(row.created_via_dev_fill) === 1
    || Number(row.demo_guardian_email) === 1
    || hasClientDemoIdentity(row)
    || hasClientDemoIdentity(parseJsonColumn(row.intake_preferences_json))
    || hasClientDemoIdentity(parseJsonColumn(row.adaptive_intake_meta_json));
}
export async function listPendingAcceptanceClients({ agencyId, windowDays = 30 }) {
  const aid = Number(agencyId);
  if (!aid) return [];
  try {
    const [rows] = await pool.execute(
      `SELECT
         e.id AS event_id,
         e.client_id, e.provider_user_id, e.assigned_at,
         CONCAT_WS(' ',assigner.first_name,assigner.last_name) AS assigned_by_name,
         e.exchanged_at, e.marked_current_at, e.exchange_listing_id,
         c.initials, c.full_name, c.identifier_code, c.client_type, c.status AS client_status,
         c.submission_date, c.last_activity_at, cs.label AS client_status_label,
         c.contact_phone, c.source, c.intake_preferences_json, c.adaptive_intake_meta_json,
         c.email, c.is_demo, c.created_via_dev_fill, c.organization_id, org.name AS organization_name,
         org.organization_type, a.name AS agency_name, ${demoEnrollmentGuardian},
         u.first_name AS provider_first, u.last_name AS provider_last
       FROM office_client_assignment_events e
       INNER JOIN clients c ON c.id = e.client_id
       INNER JOIN users u ON u.id = e.provider_user_id
       LEFT JOIN client_statuses cs ON cs.id=c.client_status_id
       LEFT JOIN users assigner ON assigner.id=e.assigned_by_user_id
       LEFT JOIN agencies org ON org.id=c.organization_id
       LEFT JOIN agencies a ON a.id=c.agency_id
       WHERE e.agency_id = ?
         AND c.agency_id = e.agency_id
         AND (EXISTS(SELECT 1 FROM client_service_enrollments service
           WHERE service.client_id=c.id AND service.agency_id=e.agency_id AND service.provider_user_id=e.provider_user_id
             AND service.is_active=1 AND COALESCE(service.service_status,'active')='active')
           OR (NOT EXISTS(SELECT 1 FROM client_service_enrollments service WHERE service.client_id=c.id AND service.agency_id=e.agency_id)
             AND c.provider_id=e.provider_user_id))
         AND e.ended_at IS NULL
         AND e.exchanged_at IS NULL
         AND e.marked_current_at IS NULL
         AND e.assigned_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         AND ${awaitingEnrollment}
       ORDER BY e.assigned_at DESC`,
      [aid, windowDays]
    );
    return (rows || []).map((row) => ({
      id: Number(row.client_id),
      eventId: Number(row.event_id),
      agencyId: aid,
      agencyName: row.agency_name,
      organizationId: Number(row.organization_id) || null,
      organizationName: row.organization_name,
      organizationType: row.organization_type,
      isDemo: enrollmentIsDemo(row),
      initials: row.initials,
      fullName: row.full_name,
      identifierCode: row.identifier_code,
      clientType: row.client_type,
      clientStatus: row.client_status,
      clientStatusLabel: row.client_status_label || null,
      submissionDate: row.submission_date || null,
      lastActivityAt: row.last_activity_at || null,
      contactPhone: row.contact_phone,
      source: row.source,
      intakePreferences: parseJsonColumn(row.intake_preferences_json),
      adaptiveMeta: parseJsonColumn(row.adaptive_intake_meta_json),
      assignedAt: row.assigned_at,
      assignedByName: row.assigned_by_name || null,
      providerName: `${row.provider_first || ''} ${row.provider_last || ''}`.trim() || null,
      providerUserId: Number(row.provider_user_id)
    }));
  } catch {
    return [];
  }
}

/** Support/admin queue: office clients (clinical/learning) awaiting a first provider assignment. */
export async function listPendingOfficeClients({ agencyId, includeSchool = false }) {
  const aid = Number(agencyId);
  if (!aid) return [];
  const clientTypes = includeSchool ? [...new Set([...OFFICE_CLIENT_TYPES,'school'])] : OFFICE_CLIENT_TYPES;
  const typePlaceholders = clientTypes.map(() => '?').join(',');
  const baseWhere = `WHERE c.agency_id = ?
       AND c.client_type IN (${typePlaceholders})
       AND NOT EXISTS(SELECT 1 FROM client_service_enrollments enrollment
         JOIN users assigned ON assigned.id=enrollment.provider_user_id AND assigned.is_active=1
         JOIN user_agencies membership ON membership.user_id=assigned.id AND membership.agency_id=enrollment.agency_id AND membership.is_active=1
         WHERE enrollment.client_id=c.id AND enrollment.agency_id=c.agency_id
           AND enrollment.is_active=1 AND COALESCE(enrollment.service_status,'active')='active')
       AND (EXISTS(SELECT 1 FROM client_service_enrollments history WHERE history.client_id=c.id AND history.agency_id=c.agency_id)
         OR (c.provider_id IS NULL AND NOT EXISTS(SELECT 1 FROM client_provider_assignments roster
           WHERE roster.client_id=c.id AND roster.is_active=1 AND (roster.organization_id=c.agency_id OR roster.organization_id=c.organization_id))))
       AND ${awaitingEnrollment}
       AND NOT EXISTS (SELECT 1 FROM client_statuses terminal_status WHERE terminal_status.id=c.client_status_id
         AND (LOWER(terminal_status.status_key) IN ('terminated','archived','dead') OR LOWER(terminal_status.label) LIKE '%terminated%'))
     ORDER BY c.created_at DESC`;
  let rows;
  try {
    const [r] = await pool.execute(
      `SELECT c.id, c.initials, c.full_name, c.identifier_code, c.client_type, c.status,
              c.contact_phone, c.submission_date, c.last_activity_at, c.source, c.intake_preferences_json,
              cs.label AS client_status_label, cs.status_key AS client_status_key,
              it.label AS insurance_type_label,
              c.adaptive_intake_meta_json, c.created_at, c.date_of_birth,
              c.created_via_dev_fill, c.enrollment_reopened_at, c.enrollment_reopened_source, c.is_demo, c.email, c.agency_id, c.organization_id, org.name AS organization_name, org.organization_type, a.name AS agency_name, ${demoEnrollmentGuardian}
       FROM clients c LEFT JOIN agencies org ON org.id=c.organization_id LEFT JOIN agencies a ON a.id=c.agency_id
       LEFT JOIN client_statuses cs ON cs.id=c.client_status_id
       LEFT JOIN insurance_types it ON it.id=c.insurance_type_id
       ${baseWhere}`,
      [aid, ...clientTypes]
    );
    rows = r;
  } catch (err) {
    if (!/Unknown column|adaptive_intake_meta|created_via_dev_fill/i.test(String(err?.message || ''))) throw err;
    const [r] = await pool.execute(
      `SELECT c.id, c.initials, c.full_name, c.identifier_code, c.client_type, c.status,
              c.contact_phone, c.submission_date, c.last_activity_at, c.source, c.intake_preferences_json,
              cs.label AS client_status_label,
              c.created_at, c.email, c.agency_id, c.organization_id, org.name AS organization_name, org.organization_type, a.name AS agency_name, ${demoEnrollmentGuardian}
       FROM clients c LEFT JOIN agencies org ON org.id=c.organization_id LEFT JOIN agencies a ON a.id=c.agency_id
       LEFT JOIN client_statuses cs ON cs.id=c.client_status_id
       ${baseWhere}`,
      // date_of_birth may not exist in older schema, handled via adaptiveMeta fallback
      [aid, ...clientTypes]
    );
    rows = r;
  }
  const clients = (rows || []).map((row) => ({
    id: Number(row.id),
    agencyId: Number(row.agency_id) || aid, agencyName:row.agency_name || null,
    organizationId:Number(row.organization_id) || null, organizationName:row.organization_name || null, organizationType:row.organization_type || null,
    isDemo: enrollmentIsDemo(row),
    initials: row.initials,
    fullName: row.full_name,
    identifierCode: row.identifier_code,
    clientType: row.client_type,
    status: row.status,
    clientStatusLabel: row.client_status_label || null,
    clientStatusKey: row.client_status_key || null,
    insuranceLabel: row.insurance_type_label || null,
    lastActivityAt: row.last_activity_at || null,
    contactPhone: row.contact_phone,
    submissionDate: row.submission_date,
    source: row.source,
    intakePreferences: parseJsonColumn(row.intake_preferences_json),
    adaptiveMeta: parseJsonColumn(row.adaptive_intake_meta_json),
    pathway: parseJsonColumn(row.adaptive_intake_meta_json)?.pathway || null,
    createdAt: row.created_at,
    dateOfBirth: row.date_of_birth || null,
    createdViaDevFill: Number(row.created_via_dev_fill) === 1,
    enrollmentReopenedAt: row.enrollment_reopened_at || null,
    enrollmentReopenedSource: row.enrollment_reopened_source || null
  }));
  for (const client of clients) {
    client.serviceSubject = normalizeEnrollmentSubject(client.adaptiveMeta?.whoFor
      || client.intakePreferences?.serviceSubject || client.intakePreferences?.whoFor);
  }
  const unresolved = clients.filter(client => !client.serviceSubject);
  if (unresolved.length) {
    try {
      const subjects = await loadClientEnrollmentSubjects({ db: pool, agencyId: aid, clientIds: unresolved.map(client => client.id) });
      for (const client of unresolved) client.serviceSubject = subjects.get(client.id) || null;
    } catch (error) {
      // The queue remains available, with an honest unknown subject if source
      // data cannot be read. Do not fabricate a self enrollment.
      console.warn('[clientExchange] Enrollment subjects unavailable', { agencyId: aid, code: error?.code || error?.status || 'unavailable' });
    }
  }
  if (includeSchool && clients.length) {
    try {
      await enrichPendingClientsWithPacketStatus(clients, aid, pool);
    } catch (error) {
      console.warn('[clientExchange] Packet status enrichment unavailable', { agencyId: aid, code: error?.code || 'unavailable' });
    }
  }
  return clients.filter((c) => {
    const statusKey = String(c.clientStatusKey || c.clientStatusLabel || c.status || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const isCurrentLike = statusKey === 'current' || statusKey === 'being_seen';
    if (!isCurrentLike) return true;
    // Keep Current clients only if they still have an open packet/insurance action item
    const q = c.paperPacket?.queueStatus;
    return Boolean(c.paperPacket?.hasPacket && q && q !== 'processed');
  });
}

/**
 * Dedicated enrollment packet worklist view with counts and next-packet pointer.
 * Keeps administratively processed packets out of the Ready to process queue.
 */
export async function listEnrollmentPacketQueue({ agencyId, statusFilter = 'ready_to_process' }) {
  const all = await listPendingOfficeClients({ agencyId, includeSchool: true });
  const packetClients = all.filter((c) => Boolean(c.paperPacket?.hasPacket));
  const counts = {
    ready_to_process: 0,
    in_progress: 0,
    needs_followup: 0,
    awaiting_insurance: 0,
    processed: 0,
    all_packets: packetClients.length,
    all_enrollments: all.length
  };
  for (const client of packetClients) {
    const status = client.paperPacket?.queueStatus || 'ready_to_process';
    if (Object.prototype.hasOwnProperty.call(counts, status)) counts[status] += 1;
  }
  const normalized = String(statusFilter || 'ready_to_process').toLowerCase();
  const items = normalized === 'all_enrollments'
    ? all
    : normalized === 'all_packets'
      ? packetClients
      : normalized === 'unprocessed'
        ? packetClients.filter((c) => ['ready_to_process', 'in_progress'].includes(c.paperPacket?.queueStatus))
        : packetClients.filter((c) => c.paperPacket?.queueStatus === normalized);
  const nextReady = packetClients.find((c) => c.paperPacket?.queueStatus === 'ready_to_process' && !c.paperPacket?.isLockedByOther)
    || packetClients.find((c) => c.paperPacket?.queueStatus === 'in_progress' && !c.paperPacket?.isLockedByOther)
    || null;
  return {
    counts,
    statusFilter: normalized,
    nextPacketClientId: nextReady?.id || null,
    clients: items
  };
}

async function resolveAgencyRow(agencySlugOrId) {
  const raw = String(agencySlugOrId || '').trim();
  if (!raw) return null;
  const asId = Number(raw);
  const [rows] = await pool.execute(
    `SELECT id, name, slug, portal_url, organization_type
     FROM agencies
     WHERE ${Number.isFinite(asId) && asId > 0 ? 'id = ? OR ' : ''}slug = ? OR portal_url = ?
     LIMIT 1`,
    Number.isFinite(asId) && asId > 0 ? [asId, raw, raw] : [raw, raw]
  );
  return rows?.[0] || null;
}

export async function getPublicOfficeIntakeAgency(agencySlugOrId) {
  const agency = await resolveAgencyRow(agencySlugOrId);
  if (!agency) return null;
  return { id: agency.id, name: agency.name, slug: agency.slug || agency.portal_url || null };
}

/**
 * Minimal public digital intake: captures contact info + preferred day/time
 * and location/modality, and creates a pending clinical client for support
 * to triage and assign a provider (directly, or via the Client Exchange).
 */
export async function createPublicOfficeIntakeClient({ agencySlugOrId, payload = {} }) {
  const agency = await resolveAgencyRow(agencySlugOrId);
  if (!agency) throw new Error('Organization not found');

  const firstName = String(payload.firstName || '').trim();
  const middleName = String(payload.middleName || '').trim();
  const lastName = String(payload.lastName || '').trim();
  const fullName = String(payload.fullName || [firstName, middleName, lastName].filter(Boolean).join(' ')).trim();
  if (!fullName) throw new Error('Name is required');
  const contactPhone = String(payload.contactPhone || payload.phone || '').trim() || null;
  const rawDob = String(payload.dateOfBirth || payload.birthdate || '').trim();
  const dateOfBirth = /^\d{4}-\d{2}-\d{2}$/.test(rawDob) ? rawDob : null;
  const homeAddress = String(payload.homeAddress || '').trim() || null;

  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 3) || 'TBD';

  const agencyId = agency.id;
  const identifierCode = await generateUniqueSixDigitClientCode({ agencyId });
  const paperworkStatusId = await resolvePaperworkStatusId({ agencyId });
  const clientStatusId = await getClientStatusIdByKey({ agencyId, statusKey: 'prospective' });

  const requestedType = String(payload.clientType || '').toLowerCase();
  const clientType = ['learning', 'basic_nonclinical', 'school', 'clinical'].includes(requestedType)
    ? requestedType
    : 'clinical';


  const intakePreferences = {
    preferredDays: Array.isArray(payload.preferredDays) ? payload.preferredDays : (payload.preferredDays ? [payload.preferredDays] : []),
    preferredTimeOfDay: payload.preferredTimeOfDay || null,
    preferredModality: payload.preferredModality || null, // 'in_person' | 'virtual' | 'either'
    preferredLocation: payload.preferredLocation || null,
    presentingConcern: payload.presentingConcern || payload.reasonForVisit || null,
    insuranceOrPayment: payload.insuranceOrPayment || null,
    insurance: payload.insuranceOrPayment || null,
    ...(payload.exchangeSchedule ? {exchangeSchedule: normalizeExchangeSchedule(payload.exchangeSchedule)} : {}),
    submittedAt: new Date().toISOString()
  };

  const inferred = resolveExchangeLocation({address_city:payload.addressCity,address_state:payload.addressState}, intakePreferences);
  const schedule = scheduleFromIntake(intakePreferences);
  if(payload.preferredTimeOfDay === 'flexible' && !payload.exchangeSchedule) schedule.periods=['morning','afternoon','evening'];
  intakePreferences.exchangeSchedule=schedule;
  if(clientType === 'clinical' && ['itsco','auricwell-qa-demo'].includes(String(agency.slug || agency.portal_url || '').toLowerCase())) assertExchangeEssentials({preferences:{modality:intakePreferences.preferredModality,...inferred,insurance:intakePreferences.insurance,schedule},presentingProblems:[intakePreferences.presentingConcern]});

  const client = await Client.create({
    organization_id: agencyId,
    agency_id: agencyId,
    provider_id: null,
    initials,
    full_name: fullName,
    contact_phone: contactPhone,
    date_of_birth: dateOfBirth || undefined,
    identifier_code: identifierCode,
    status: 'PENDING_REVIEW',
    submission_date: new Date().toISOString().split('T')[0],
    document_status: 'NONE',
    paperwork_status_id: paperworkStatusId,
    client_status_id: clientStatusId,
    client_type: clientType,
    source: 'PUBLIC_OFFICE_INTAKE',
    created_by_user_id: null
  });

  await pool.execute(`UPDATE clients SET intake_preferences_json = ? WHERE id = ?`, [
    JSON.stringify(intakePreferences),
    client.id
  ]);

  const street = String(payload.addressStreet || homeAddress || '').trim() || null;
  const apt = String(payload.addressApt || '').trim() || null;
  const city = String(payload.addressCity || '').trim() || null;
  const state = String(payload.addressState || '').trim() || null;
  const zip = String(payload.addressZip || '').trim() || null;
  if (street || city || state || zip) {
    await pool.execute(
      `UPDATE clients
       SET address_street = COALESCE(?, address_street),
           address_apt = COALESCE(?, address_apt),
           address_city = COALESCE(?, address_city),
           address_state = COALESCE(?, address_state),
           address_zip = COALESCE(?, address_zip)
       WHERE id = ?`,
      [street, apt, city, state, zip, client.id]
    ).catch(async () => {
      if (street) {
        await pool.execute(`UPDATE clients SET address_street = ? WHERE id = ?`, [street, client.id]).catch(() => null);
      }
    });
  }

  await seedClientAffiliations({ clientId: client.id, agencyId, organizationId: agencyId });
  await seedClientPaperworkItems({ clientId: client.id, agencyId });

  await ClientStatusHistory.create({
    client_id: client.id,
    changed_by_user_id: null,
    field_changed: 'created',
    from_value: null,
    to_value: JSON.stringify({ source: 'PUBLIC_OFFICE_INTAKE', status: 'PENDING_REVIEW' }),
    note: 'Client created via public office digital intake'
  });

  return { client: await Client.findById(client.id) };
}

export { OFFICE_CLIENT_TYPES };
