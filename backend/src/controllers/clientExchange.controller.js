import { withdrawOwnExchangeClaim } from '../services/clientExchangeClaims.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { canViewDemoExchange } from '../utils/clientExchangeDemo.js';
import { isDemoExchangeListing } from '../services/clientExchangeDemo.service.js';
import { exchangeStaffRole, exchangeNavigationCounts } from '../../../frontend/src/navigation/clientExchangePolicy.js';
import { validateMatchingPreferences } from '../../../frontend/src/navigation/providerFocus.js';
import { createExchangeReferral } from '../services/clientExchangeReferral.service.js';
import { normalizeExchangeSchedule } from '../utils/clientExchangeSchedule.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import Client from '../models/Client.model.js';
import { loadClientExchangeSummary } from '../services/clientExchangeSummary.service.js';
import { providerHasAssignedClientAccess, resolveClientRecordAccess } from '../services/clientRecordAccess.service.js';
import * as ClientExchange from '../services/clientExchange.service.js';
import { supportExchangeSummary } from '../utils/supportExchangeSummary.js';

function safeInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

const isBackoffice = exchangeStaffRole;

/** Mirrors the agencyId-in-params/body/query access check used across other admin panels. */
async function assertAgencyAccess(req, agencyId) {
  const user = req.user;
  if (!user) return false;
  if (String(user.role || '').toLowerCase() === 'super_admin') return true;
  // Current membership is authoritative; a stale token must not restore revoked access.
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM user_agencies ua JOIN agencies a ON a.id=ua.agency_id
       WHERE ua.user_id = ? AND ua.agency_id = ? AND ua.is_active=1
         AND a.is_active=1 AND COALESCE(a.is_archived,0)=0 LIMIT 1`,
      [user.id, agencyId]
    );
    return Boolean(rows?.[0]);
  } catch {
    return false;
  }
}

/** GET /api/client-exchange/counts?agencyId= */
export async function getNavigationCounts(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) return res.status(403).json({ error: { message: 'Forbidden' } });
    const [listings, requests] = await Promise.all([
      ClientExchange.listListings({ agencyId, status: 'open,requested', viewerUserId: req.user.id, viewerRole: req.user.role, personalFit: true }),
      ClientExchange.listMyRequests({ agencyId, requestingProviderUserId: req.user.id })
    ]);
    res.set('Cache-Control', 'no-store').json(exchangeNavigationCounts(listings, requests, req.user));
  } catch (error) {
    next(error);
  }
}

/** GET /api/client-exchange/listings?agencyId=&status= */
export async function listListings(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const listings = await ClientExchange.listListings({
      agencyId,
      status: req.query.status || null,
      viewerUserId: req.user.id,
      viewerRole: req.user.role,
      personalFit: req.mobileExchangePersonalFit === true
    });
    res.json({ listings });
  } catch (e) {
    next(e);
  }
}

/** GET /api/client-exchange/listings/:id */
export async function getListing(req, res, next) {
  try {
    const listingId = safeInt(req.params.id);
    if (!listingId) return res.status(400).json({ error: { message: 'Invalid listing id' } });
    const listing = await ClientExchange.getListingById(listingId, {
      viewerUserId: req.user.id,
      viewerRole: req.user.role,
      personalFit: req.mobileExchangePersonalFit === true
    });
    if (!listing) return res.status(404).json({ error: { message: 'Listing not found' } });
    if (!(await assertAgencyAccess(req, listing.agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const requests = await ClientExchange.listRequestsForListing(listingId, {
      viewerUserId: req.user.id,
      viewerRole: req.user.role
    });
    const { recordExchangeView } = await import('../services/clientExchangeAudit.service.js');
    await recordExchangeView({listingId,userId:req.user.id}).catch(error=>console.warn('[clientExchange] View tracking failed',{listingId,code:error?.code||'view_failed'}));
    res.json({ listing, requests });
  } catch (e) {
    next(e);
  }
}

export async function getMatchingAudit(req, res, next) {
  try {
    const id = safeInt(req.params.id);
    if (!id) return res.status(400).json({ error: { message: 'Invalid listing id' } });
    const viewer = { viewerUserId: req.user.id, viewerRole: req.user.role };
    const listing = await ClientExchange.getListingById(id, viewer);
    if (!listing || !(await assertAgencyAccess(req, listing.agencyId))) return res.status(403).json({ error: { message: 'Forbidden' } });
    const audit = await ClientExchange.getMatchingAudit(id, viewer);
    if (!audit) return res.status(403).json({ error: { message: 'Only the referring team can view provider matching details' } });
    res.json({ audit });
  } catch (error) { next(error); }
}

/** Read-only chart summary; publishing continues to require posting authorization. */
export async function previewClientSummary(req, res, next) {
  try {
    const clientId = safeInt(req.params.clientId);
    const agencyId = safeInt(req.query.agencyId);
    if (!clientId || !agencyId) return res.status(400).json({ error: { message: 'clientId and agencyId are required' } });
    const client = await Client.findById(clientId);
    if (!client || Number(client.agency_id) !== agencyId) return res.status(404).json({ error: { message: 'Client not found' } });
    const allowedRoles = ['admin', 'super_admin', 'support', 'staff', 'provider', 'provider_plus', 'intern', 'intern_plus', 'supervisor', 'clinical_practice_assistant'];
    if (!allowedRoles.includes(req.user.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
    const access = await resolveClientRecordAccess({ userId: req.user.id, role: req.user.role, client });
    if (!access.ok) return res.status(access.status || 403).json({ error: { message: access.message } });
    const summary = await loadClientExchangeSummary({
      client, ...(req.query.includePlanSharing === '1' ? { includePlanSharing:true } : {})
    });
    const existingListings = await ClientExchange.listOpenClientReferrals({ clientId, agencyId });
    res.json({ summary: req.user.role === 'support' ? supportExchangeSummary(summary) : summary, existingListings });
  } catch (error) { next(error); }
}

export async function createReferral(req, res, next) {
  try {
    const agencyId = safeInt(req.body?.agencyId);
    if (!agencyId || !(await assertAgencyAccess(req, agencyId))) return res.status(403).json({ error: { message: 'Agency access required' } });
    const allowed = ['admin', 'super_admin', 'support', 'staff', 'provider', 'provider_plus', 'intern', 'intern_plus', 'supervisor', 'clinical_practice_assistant'];
    if (!allowed.includes(req.user.role)) return res.status(403).json({ error: { message: 'Provider or support access required' } });
    res.status(201).json(await createExchangeReferral({ agencyId, actor: req.user, input: req.body }));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
}

/** Persist profile preferences using the same agency/assignment checks as posting. */
export async function saveClientSchedule(req,res,next){return saveClientPreference(req,res,next,'exchangeSchedule','schedule',normalizeExchangeSchedule);}
export async function saveClientMatchingPreferences(req,res,next){return saveClientPreference(req,res,next,'matchingPreferences','matchingPreferences',value=>validateMatchingPreferences(value,{maxSelections:0})||{});}
async function saveClientPreference(req, res, next, field, bodyKey, normalize) {
  try {
    const clientId = safeInt(req.params.clientId);
    const agencyId = safeInt(req.body?.agencyId);
    if (!clientId || !agencyId) return res.status(400).json({ error: { message: 'clientId and agencyId are required' } });
    if (!(await assertAgencyAccess(req, agencyId))) return res.status(403).json({ error: { message: 'Forbidden' } });
    const client = await Client.findById(clientId);
    if (!client || Number(client.agency_id) !== agencyId) return res.status(404).json({ error: { message: 'Client not found' } });
    if (!isBackoffice(req.user.role) && !(await providerHasAssignedClientAccess({ userId: req.user.id, clientId, client }))) {
      return res.status(403).json({ error: { message: 'Only assigned providers or agency staff can update client preferences' } });
    }
    const value = normalize(req.body?.[bodyKey]);
    await pool.execute(`UPDATE clients SET intake_preferences_json = JSON_SET(COALESCE(intake_preferences_json, JSON_OBJECT()), '$.${field}', CAST(? AS JSON)) WHERE id = ? AND agency_id = ?`, [JSON.stringify(value), clientId, agencyId]);
    res.json({ [bodyKey]: value });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
}

/** POST /api/client-exchange/listings */
export async function createListing(req, res, next) {
  try {
    const agencyId = safeInt(req.body?.agencyId);
    const clientId = safeInt(req.body?.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const client = await Client.findById(clientId);
    if (!client || Number(client.agency_id) !== agencyId) {
      return res.status(400).json({ error: { message: 'Client does not belong to this agency' } });
    }
    if (!isBackoffice(req.user.role) && !(await providerHasAssignedClientAccess({ userId: req.user.id, clientId, client }))) {
      return res.status(403).json({ error: { message: 'Only assigned providers or agency staff can post this client' } });
    }
    if (String(client.status).toUpperCase() === 'ARCHIVED') {
      return res.status(400).json({ error: { message: 'Archived clients cannot be posted to the exchange' } });
    }
    if (req.body?.quickPost && !isBackoffice(req.user.role)) return res.status(403).json({ error: { message: 'Agency staff access is required for one-click posting' } });
    const listing = await ClientExchange.createListing({
      agencyId,
      clientId,
      postedByUserId: req.user.id,
      currentProviderUserId: client.provider_id || null,
      demographics: req.body?.demographics,
      presentingProblems: req.body?.presentingProblems,
      diagnoses: req.body?.diagnoses,
      preferences: req.body?.preferences,
      notes: req.body?.notes,
      onlyUnassigned: req.body?.quickPost === true,
      referralKind: req.body?.referralKind,
      serviceType: req.body?.serviceType,
      targetProviderUserId: req.body?.targetProviderUserId ?? null,
      viewerRole: req.user.role
    });
    res.status(201).json({ listing });
  } catch (e) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({error:{message:'This client already has an open referral for this service'}});
    if (e?.code === 'INSURANCE_VERIFICATION_REQUIRED') return next(e);
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    const msg = e?.message || 'Failed to create listing';
    if (/not found|already belongs|already has an open listing|does not belong/i.test(msg)) {
      return res.status(400).json({ error: { message: msg } });
    }
    next(e);
  }
}

/** POST /api/client-exchange/listings/:id/withdraw */
export async function withdrawListing(req, res, next) {
  try {
    const listingId = safeInt(req.params.id);
    if (!listingId) return res.status(400).json({ error: { message: 'Invalid listing id' } });
    const raw = await ClientExchange.getListingById(listingId, { viewerUserId: req.user.id, viewerRole: 'admin' });
    if (!raw) return res.status(404).json({ error: { message: 'Listing not found' } });
    if (!(await assertAgencyAccess(req, raw.agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const uid = Number(req.user.id);
    const canWithdraw =
      isBackoffice(req.user.role) || uid === raw.postedByUserId || uid === raw.currentProviderUserId;
    if (!canWithdraw) {
      return res.status(403).json({ error: { message: 'Only the poster, current provider, or admin/support can withdraw this listing' } });
    }
    const listing = await ClientExchange.withdrawListing({ listingId, actingUserId: req.user.id, viewerRole: req.user.role });
    res.json({ listing });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    const msg = e?.message || 'Failed to withdraw listing';
    if (/not found|Only open listings/i.test(msg)) {
      return res.status(400).json({ error: { message: msg } });
    }
    next(e);
  }
}

/** POST /api/client-exchange/listings/:id/requests */
export async function createRequest(req, res, next) {
  try {
    const listingId = safeInt(req.params.id);
    if (!listingId) return res.status(400).json({ error: { message: 'Invalid listing id' } });
    const raw = await ClientExchange.getExchangeListingScope(listingId);
    if (!raw) return res.status(404).json({ error: { message: 'Listing not found' } });
    if (!(await assertAgencyAccess(req, raw.agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const request = await ClientExchange.createRequest({
      listingId,
      requestingProviderUserId: req.user.id,
      message: req.body?.message || null,
      acknowledgedWarnings: req.body?.acknowledgedWarnings || []
    });
    res.status(201).json({ request });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, code: e.code }, ...(e.fit ? { fit: e.fit } : {}) });
    const msg = e?.message || 'Failed to request listing';
    if (/not found|no longer accepting|already have a pending|already the current provider/i.test(msg)) {
      return res.status(400).json({ error: { message: msg } });
    }
    next(e);
  }
}

/** GET /api/client-exchange/my-requests?agencyId= */
export async function listMyRequests(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const requests = await ClientExchange.listMyRequests({ agencyId, requestingProviderUserId: req.user.id });
    res.json({ requests });
  } catch (e) {
    next(e);
  }
}

export async function withdrawMyRequest(req, res, next) {
  try {
    const requestId = safeInt(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Invalid request id' } });
    const [[row]] = await pool.execute(`
      SELECT l.id AS listingId,l.agency_id AS agencyId FROM client_exchange_requests r
      JOIN client_exchange_listings l ON l.id=r.listing_id
      WHERE r.id=? AND r.requesting_provider_user_id=?`, [requestId, req.user.id]);
    if (!row || (req.user.scopedAgencyId && Number(req.user.scopedAgencyId) !== Number(row.agencyId))
      || !(await assertAgencyAccess(req, row.agencyId))) {
      return res.status(404).json({ error: { message: 'Request not found' } });
    }
    const changed = await withdrawOwnExchangeClaim({ requestId, userId: req.user.id, ...row });
    if (changed) await logAuditEvent(req, {
      actionType: 'client_exchange_request_withdrawn', agencyId: row.agencyId,
      targetType: 'client_exchange_request', targetId: requestId, metadata: { listingId: row.listingId }
    });
    return res.json({ request: await ClientExchange.getRequestById(requestId) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
}

async function resolveRequestAction(req, res, next, action) {
  try {
    const requestId = safeInt(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Invalid request id' } });

    const [rows] = await pool.execute(
      `SELECT r.id, r.status, l.id AS listing_id, l.agency_id, l.current_provider_user_id, l.posted_by_user_id
       FROM client_exchange_requests r
       JOIN client_exchange_listings l ON l.id = r.listing_id
       WHERE r.id = ?
       LIMIT 1`,
      [requestId]
    );
    const row = rows?.[0];
    if (!row) return res.status(404).json({ error: { message: 'Request not found' } });
    if (!(await assertAgencyAccess(req, row.agency_id))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const uid = Number(req.user.id);
    const canResolve = isBackoffice(req.user.role) || uid === Number(row.current_provider_user_id || 0)
      || (!row.current_provider_user_id && uid === Number(row.posted_by_user_id));
    if (!canResolve) {
      return res.status(403).json({ error: { message: 'Only the current provider or admin/support can resolve this request' } });
    }

    const request = await ClientExchange.resolveRequest({
      requestId,
      action,
      actingUserId: req.user.id,
      actingRole: req.user.role,
      denialReason: req.body?.denialReason || null
    });
    res.json({ request });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, code: e.code }, ...(e.fit ? { fit: e.fit } : {}) });
    const msg = e?.message || 'Failed to resolve request';
    if (/not found|already been resolved|action must be/i.test(msg)) {
      return res.status(400).json({ error: { message: msg } });
    }
    next(e);
  }
}

/** POST /api/client-exchange/requests/:id/approve */
export async function approveRequest(req, res, next) {
  return resolveRequestAction(req, res, next, 'approve');
}

/** POST /api/client-exchange/requests/:id/deny */
export async function denyRequest(req, res, next) {
  return resolveRequestAction(req, res, next, 'deny');
}

/**
 * GET /api/client-exchange/recently-referred?agencyId=&windowDays=
 * Clients awaiting provider acceptance (assigned within windowDays, not yet accepted/declined).
 */
export async function listRecentlyReferredClients(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const requestingUser = await User.findById(req.user.id);
    const isSupervisor = requestingUser && User.isSupervisor(requestingUser);
    if (!isBackoffice(req.user.role) && !isSupervisor) {
      return res.status(403).json({ error: { message: 'Support/admin access required' } });
    }
    const windowDays = safeInt(req.query.windowDays) || 30;
    const clients = await ClientExchange.listPendingAcceptanceClients({ agencyId, windowDays });
    const demo = canViewDemoExchange(req.user.role) ? String(req.query.demo || 'exclude') : 'exclude';
    const visible = clients.filter(client => demo === 'all' || client.isDemo === (demo === 'only'));
    res.json({ clients:visible });
  } catch (e) {
    next(e);
  }
}

/** GET /api/client-exchange/pending-office-clients?agencyId= — support/admin new-client queue */
export async function listPendingOfficeClients(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const requestingUser = await User.findById(req.user.id);
    const isSupervisor = requestingUser && User.isSupervisor(requestingUser);
    if (!isBackoffice(req.user.role) && !isSupervisor) {
      return res.status(403).json({ error: { message: 'Support/admin access required' } });
    }
    const clients = await ClientExchange.listPendingOfficeClients({ agencyId, includeSchool: req.query.includeSchool === 'true' || req.query.includeSchool === '1' });
    const demo = canViewDemoExchange(req.user.role) ? String(req.query.demo || 'exclude') : 'exclude';
    const visible = clients.filter(client => demo === 'all' || client.isDemo === (demo === 'only'));
    res.json({ clients:visible });
  } catch (e) {
    next(e);
  }
}

/** Explicit staff reconciliation for existing enrollments, in bounded batches. */
export async function reconcileEnrollmentStatuses(req, res, next) {
  try {
    const agencyId = safeInt(req.body.agencyId);
    const afterId = Number(req.body.afterId || 0);
    if (!agencyId || !Number.isSafeInteger(afterId) || afterId < 0) return res.status(400).json({error:{message:'Choose an agency and valid batch cursor.'}});
    if (!isBackoffice(req.user.role) || !await assertAgencyAccess(req, agencyId)) return res.status(403).json({error:{message:'Agency administration access required.'}});
    const [clients] = await pool.execute(`SELECT c.id FROM clients c LEFT JOIN client_statuses s ON s.id=c.client_status_id
      WHERE c.agency_id=? AND c.id>? AND c.terminated_at IS NULL AND c.status NOT IN ('ARCHIVED','DECLINED','ON_HOLD')
        AND COALESCE(s.status_key,'') IN ('','prospective','received','packet','pending','in_process','onboarded','ready_to_schedule','scheduled','needs_day_assignment')
      ORDER BY c.id LIMIT 100`, [agencyId, afterId]);
    const {reconcileClientEnrollmentStatus,ensureEnrollmentStatusCatalog}=await import('../services/clientEnrollmentStatus.service.js');
    if (!afterId) await ensureEnrollmentStatusCatalog(agencyId);
    const counts={reviewed:0,changed:0,needsReview:0};
    for (const client of clients) {
      const result=await reconcileClientEnrollmentStatus({clientId:client.id,agencyId,actorUserId:req.user.id});
      counts.reviewed++;
      if(result.changed)counts.changed++;
      if(result.skipped)counts.needsReview++;
    }
    await logAuditEvent(req,{agencyId,actionType:'client_enrollment_statuses_reconciled',targetType:'agency',targetId:agencyId,metadata:counts});
    res.json({...counts,nextCursor:clients.length===100?Number(clients.at(-1).id):null});
  } catch(error){next(error);}
}

/**
 * GET /api/client-exchange/acceptance-metrics?agencyId=&providerUserId=
 * Office referral acceptance: declined if posted to Client Exchange within 30 days of assignment.
 */
export async function getAcceptanceMetrics(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }

    const role = String(req.user?.role || '').toLowerCase();
    const isAdmin = isBackoffice(role);
    let providerUserId = safeInt(req.query.providerUserId);

    if (!isAdmin) {
      // Providers may only see their own acceptance metrics.
      providerUserId = safeInt(req.user.id);
    }

    const OfficeAcceptance = await import('../services/officeClientAcceptance.service.js');
    const windowDays = safeInt(req.query.windowDays) || OfficeAcceptance.WINDOW_DAYS;
    const data = await OfficeAcceptance.getAcceptanceMetrics({
      agencyId,
      providerUserId: providerUserId || null,
      windowDays,
    });

    if (!isAdmin && providerUserId) {
      const mine = data.providers.find((p) => Number(p.providerUserId) === Number(providerUserId));
      return res.json({
        windowDays: data.windowDays,
        provider: mine || {
          providerUserId,
          assignedCount: 0,
          acceptedCount: 0,
          declinedCount: 0,
          pendingCount: 0,
          acceptanceRatio: null,
          acceptanceLabel: 'No office referrals yet',
          events: [],
        },
      });
    }

    res.json(data);
  } catch (e) {
    next(e);
  }
}

/** GET /api/client-exchange/enrollment-packets/queue?agencyId=&status= */
export async function listEnrollmentPacketQueue(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) return res.status(403).json({ error: { message: 'Forbidden' } });
    if (!isBackoffice(req.user?.role)) return res.status(403).json({ error: { message: 'Backoffice access required' } });
    const statusFilter = String(req.query.status || 'ready_to_process').trim();
    const queue = await ClientExchange.listEnrollmentPacketQueue({ agencyId, statusFilter });
    return res.set('Cache-Control', 'no-store').json(queue);
  } catch (e) {
    next(e);
  }
}

// ─── Public digital intake ──────────────────────────────────────────────────

/** GET /api/public/office-intake/:agencySlug */
export async function publicOfficeIntakeInfo(req, res, next) {
  try {
    const agency = await ClientExchange.getPublicOfficeIntakeAgency(req.params.agencySlug);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found' } });
    let branding = null;
    try {
      const {
        buildPublicFormBranding,
        requestBaseUrl
      } = await import('../services/publicFormBranding.service.js');
      branding = await buildPublicFormBranding({
        organization: agency,
        agency,
        baseUrl: requestBaseUrl(req)
      });
    } catch {
      branding = null;
    }
    res.json({ agency, branding });
  } catch (e) {
    next(e);
  }
}

/** POST /api/public/office-intake/:agencySlug */
export async function publicOfficeIntakeCreate(req, res, next) {
  try {
    const { client } = await ClientExchange.createPublicOfficeIntakeClient({
      agencySlugOrId: req.params.agencySlug,
      payload: req.body || {}
    });
    res.status(201).json({
      ok: true,
      confirmation: {
        identifierCode: client.identifier_code,
        submittedAt: client.created_at || new Date().toISOString()
      }
    });
  } catch (e) {
    const msg = e?.message || 'Failed to submit intake';
    if (/Organization not found|Name is required/i.test(msg)) {
      return res.status(400).json({ error: { message: msg } });
    }
    next(e);
  }
}

export async function listReferralProviders(req, res, next) {
  try {
    const agencyId = safeInt(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) return res.status(403).json({ error: { message: 'Forbidden' } });
    res.json({ providers: await ClientExchange.listReferralProviders(agencyId) });
  } catch (error) { next(error); }
}

/** Support-only delivery explanations; ordinary browsing providers cannot inspect colleagues' preferences. */
export async function getListingAudit(req,res,next) {
  try {
    if(!isBackoffice(req.user?.role))return res.status(403).json({error:{message:'Agency support or admin access required'}});
    const id=safeInt(req.params.id);
    if(!id)return res.status(400).json({error:{message:'Invalid listing id'}});
    const [[row]]=await pool.execute('SELECT agency_id FROM client_exchange_listings WHERE id=?',[id]);
    if(!row)return res.status(404).json({error:{message:'Listing not found'}});
    if(!await assertAgencyAccess(req,row.agency_id))return res.status(403).json({error:{message:'Forbidden'}});
    if (!canViewDemoExchange(req.user.role) && await isDemoExchangeListing({listingId:id,agencyId:row.agency_id})) return res.status(404).json({error:{message:'Listing not found'}});
    const {getExchangeAudit}=await import('../services/clientExchangeAudit.service.js');
    const {currentExchangeAudit}=await import('../services/clientExchangeCurrentAudit.service.js');
    res.json(await currentExchangeAudit(await getExchangeAudit(id), row.agency_id));
  }catch(error){next(error);}
}

// Every staff action rechecks the listing's tenant before evaluating providers or sending mail.
async function staffListingContext(req, res) {
  if (!isBackoffice(req.user?.role)) { res.status(403).json({ error: { message: 'Agency staff access is required' } }); return null; }
  const listingId = safeInt(req.params.id), providerUserId = safeInt(req.body?.providerUserId);
  if (!listingId || !providerUserId) { res.status(400).json({ error: { message: 'A listing and provider are required' } }); return null; }
  const [[row]] = await pool.execute('SELECT agency_id FROM client_exchange_listings WHERE id=?', [listingId]);
  if (!row) { res.status(404).json({ error: { message: 'Listing not found' } }); return null; }
  if (!await assertAgencyAccess(req, row.agency_id)) { res.status(403).json({ error: { message: 'Forbidden' } }); return null; }
  return { listingId, providerUserId, agencyId: row.agency_id, actor: req.user };
}
export async function saveMatchingWaiver(req, res, next) {
  try {
    const context = await staffListingContext(req, res); if (!context) return;
    const { changeExchangeWaiver } = await import('../services/clientExchangeWaivers.service.js');
    res.json(await changeExchangeWaiver({ ...context, field: req.body.field, fingerprint: req.body.fingerprint,
      reason: req.body.reason, revokeId: safeInt(req.body.revokeId) }));
  } catch (error) { if (error.status) return res.status(error.status).json({ error: { message: error.message } }); next(error); }
}
export async function previewShare(req, res, next) {
  try {
    const context = await staffListingContext(req, res); if (!context) return;
    const { previewExchangeShare } = await import('../services/clientExchangeSharing.service.js');
    res.json(await previewExchangeShare(context));
  } catch (error) { if (error.status) return res.status(error.status).json({ error: { message: error.message } }); next(error); }
}
export async function shareListing(req, res, next) {
  try {
    const context = await staffListingContext(req, res); if (!context) return;
    const { sendExchangeShare } = await import('../services/clientExchangeSharing.service.js');
    const result = await sendExchangeShare({ ...context, requestKey: req.body.requestKey, expectedShareCount: req.body.expectedShareCount });
    if (result.busy) return res.status(409).json({ error: { message: 'This listing is being updated. Try again shortly.' } });
    res.json(result);
  } catch (error) { if (error.status) return res.status(error.status).json({ error: { message: error.message } }); next(error); }
}

/** End a former assignment without ending agency care or removing the referral. */
export async function keepInExchange(req,res,next) {
  try {
    const listingId=safeInt(req.params.id);
    const listing=listingId && await ClientExchange.getListingById(listingId,{viewerUserId:req.user.id,viewerRole:req.user.role});
    if(!listing || !(await assertAgencyAccess(req,listing.agencyId)))return res.status(403).json({error:{message:'Agency access required'}});
    const {keepClientInExchange}=await import('../services/clientExchangeTransfer.service.js');
    res.json(await keepClientInExchange({listingId,agencyId:listing.agencyId,actor:req.user,restoreArchived:req.body?.restoreArchived===true}));
  } catch(error) { if(error.status)return res.status(error.status).json({error:{message:error.message}});next(error); }
}

export async function saveServicePreferences(req,res,next) {
  try {
    const clientId=safeInt(req.params.clientId),agencyId=safeInt(req.body?.agencyId);
    if(!clientId||!agencyId||!isBackoffice(req.user.role)||!(await assertAgencyAccess(req,agencyId)))return res.status(403).json({error:{message:'Support agency access required'}});
    const {saveStaffExchangePreferences}=await import('../services/clientExchangeStaffPreferences.service.js');
    res.json(await saveStaffExchangePreferences({clientId,agencyId,actor:req.user,input:req.body}));
  }catch(error){if(error.status)return res.status(error.status).json({error:{message:error.message}});next(error);}
}
