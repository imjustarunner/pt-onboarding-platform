import {assertLearningClientAccess} from '../utils/learningAccess.js';
import {tutoringBookingSubjects} from '../services/tutoringBookingContext.service.js';
import { isIndependentPracticeOwner } from '../utils/independentPracticeOwner.js';
import { schedulingResponseForUser } from '../services/schedulingBillingAccess.service.js';
import AgencyBusinessType, { BUSINESS_TYPE_CODES } from '../models/AgencyBusinessType.model.js';
import TenantService from '../models/TenantService.model.js';
import StaffServiceAssignment from '../models/StaffServiceAssignment.model.js';
import {requireTestingEligibility} from '../services/testingEligibility.service.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import { resolveSelfPayQuote } from '../services/selfPayRates.service.js';
import { canSetTutoringSessionPrice } from '../services/tutoringSessionPrice.service.js';
import { resolveBookingOptions } from '../services/appointment.service.js';
import {
  buildCapabilitiesPayload,
  getCapabilitiesForAgency
} from '../services/businessTypeCapabilities.service.js';
import { ensureTenantServiceSuitesForAgency } from '../services/tenantServiceSuiteDefaults.service.js';
import { ensureDefaultsForEnabledBusinessTypes } from '../services/practiceCategories.service.js';

async function assertAgencyAccess(req, agencyId) {
  const aid = Number(agencyId || 0);
  if (!aid) return false;
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin' || role === 'superadmin') return true;
  const membership = await User.getAgencyMembership?.(req.user.id, aid);
  if (membership) return true;
  try {
    const agencies = await User.getAgencies(req.user.id);
    return (agencies || []).some((a) => Number(a.id) === aid);
  } catch {
    return false;
  }
}

function canManageCatalog(role) {
  const r = String(role || '').toLowerCase();
  return ['super_admin', 'superadmin', 'admin', 'agency_admin', 'backoffice_admin'].includes(r);
}

export const listBusinessTypeCatalog = async (_req, res) => {
  res.json({ ok: true, businessTypes: BUSINESS_TYPE_CODES });
};

export const listAgencyBusinessTypes = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const agency = await Agency.findById(agencyId);
    const ensureDefaults = String(req.query.ensureDefaults || 'true') === 'true';
    let rows = await AgencyBusinessType.listForAgency(agencyId);
    if (ensureDefaults && !rows.length) {
      const caps = await getCapabilitiesForAgency(agencyId, {
        ensureDefaults: true,
        organizationType: agency?.organization_type || agency?.organizationType
      });
      rows = await AgencyBusinessType.listForAgency(agencyId);
    }
    const enabled = rows.filter((t) => t.isEnabled);
    const suites = await ensureTenantServiceSuitesForAgency(agencyId, {
      businessTypes: enabled.map((t) => t.businessType)
    });
    res.json({
      ok: true,
      businessTypes: rows,
      catalog: BUSINESS_TYPE_CODES,
      capabilities: buildCapabilitiesPayload(enabled),
      suites
    });
  } catch (e) {
    next(e);
  }
};

export const putAgencyBusinessTypes = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!(canManageCatalog(req.user?.role) || await isIndependentPracticeOwner(req.user?.id, agencyId))) {
      return res.status(403).json({ error: { message: 'Only admins can edit business types' } });
    }
    const rows = await AgencyBusinessType.setForAgency(agencyId, req.body?.businessTypes || req.body?.types || []);
    bookingOptionsDefaultsSeededUntil.delete(agencyId);
    const enabled = rows.filter((t) => t.isEnabled);
    const suites = await ensureTenantServiceSuitesForAgency(agencyId, {
      businessTypes: enabled.map((t) => t.businessType)
    });
    const practiceCategoryDefaults = await ensureDefaultsForEnabledBusinessTypes(agencyId).catch(() => null);
    res.json({
      ok: true,
      businessTypes: rows,
      capabilities: buildCapabilitiesPayload(enabled),
      suites,
      practiceCategoryDefaults
    });
  } catch (e) {
    next(e);
  }
};

export const listTenantServices = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const includeInactive = String(req.query.includeInactive || '') === 'true';
    if (String(req.query.ensureSuites || 'true') === 'true') {
      await ensureTenantServiceSuitesForAgency(agencyId);
      try {
        const { reconcileAgencyServiceCodeCatalog } = await import('../services/agencyServiceCodeCatalog.service.js');
        await reconcileAgencyServiceCodeCatalog(agencyId, { actorUserId: req.user?.id || null });
      } catch (cause) {
        const { catalogSynchronizationError } = await import('../services/agencyServiceCodeCatalog.service.js');
        throw catalogSynchronizationError(cause);
      }
    }
    const services = await TenantService.listForAgency(agencyId, { includeInactive });
    res.json(await schedulingResponseForUser(req.user, agencyId, { ok: true, services }));
  } catch (e) {
    next(e);
  }
};

export const createTenantService = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!(canManageCatalog(req.user?.role) || await isIndependentPracticeOwner(req.user?.id, agencyId))) {
      return res.status(403).json({ error: { message: 'Only admins can create services' } });
    }
    if (!['admin', 'super_admin'].includes(req.user?.role) && (req.body?.priceCents != null || req.body?.price_cents != null)) {
      return res.status(403).json({ error: { message: 'Only admin or superadmin can set service rates' } });
    }
    const agency = await Agency.findById(agencyId);
    const caps = await getCapabilitiesForAgency(agencyId, {
      ensureDefaults: true,
      organizationType: agency?.organization_type || agency?.organizationType
    });
    const bt = AgencyBusinessType.normalizeType(req.body?.businessType || req.body?.business_type);
    if (caps.enabledBusinessTypes.length && bt && !caps.enabledBusinessTypes.includes(bt)) {
      return res.status(400).json({
        error: { message: `Business type "${bt}" is not enabled for this tenant.` }
      });
    }
    const service = await TenantService.create(agencyId, req.body || {});
    if (service?.serviceCode) {
      try {
        const { syncClinicalCodePresent } = await import('../services/agencyServiceCodeCatalog.service.js');
        await syncClinicalCodePresent(agencyId, service.serviceCode, {
          actorUserId: req.user?.id || null,
          businessType: service.businessType
        });
      } catch (cause) {
        const { catalogSynchronizationError } = await import('../services/agencyServiceCodeCatalog.service.js');
        throw catalogSynchronizationError(cause);
      }
    }
    res.status(201).json({ ok: true, service });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const updateTenantService = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    const serviceId = parseInt(req.params.serviceId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!(canManageCatalog(req.user?.role) || await isIndependentPracticeOwner(req.user?.id, agencyId))) {
      return res.status(403).json({ error: { message: 'Only admins can update services' } });
    }
    if (!['admin', 'super_admin'].includes(req.user?.role) && ['priceCents', 'price_cents'].some(key => Object.hasOwn(req.body || {}, key))) {
      return res.status(403).json({ error: { message: 'Only admin or superadmin can set service rates' } });
    }
    const before = await TenantService.findById(serviceId, agencyId);
    const service = await TenantService.update(serviceId, agencyId, req.body || {});
    if (!service) return res.status(404).json({ error: { message: 'Service not found' } });
    try {
      const { syncClinicalCodePresent, removeServiceCodeEverywhere } = await import('../services/agencyServiceCodeCatalog.service.js');
      const prevCode = String(before?.serviceCode || '').trim().toUpperCase();
      const nextCode = String(service.serviceCode || '').trim().toUpperCase();
      if (prevCode && prevCode !== nextCode) {
        // Drop the old shared code from payroll/medical/other tenant rows.
        await removeServiceCodeEverywhere(agencyId, prevCode, { forceAllSurfaces: true });
        // Re-ensure the row we just edited still exists if its code changed away
        // (remove may have soft-deleted siblings only; current row already has nextCode).
      }
      if (nextCode) {
        await syncClinicalCodePresent(agencyId, nextCode, {
          actorUserId: req.user?.id || null,
          businessType: service.businessType
        });
      }
    } catch (cause) {
      const { catalogSynchronizationError } = await import('../services/agencyServiceCodeCatalog.service.js');
      throw catalogSynchronizationError(cause);
    }
    res.json({ ok: true, service });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const deleteTenantService = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    const serviceId = parseInt(req.params.serviceId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!(canManageCatalog(req.user?.role) || await isIndependentPracticeOwner(req.user?.id, agencyId))) {
      return res.status(403).json({ error: { message: 'Only admins can delete services' } });
    }
    const existing = await TenantService.findById(serviceId, agencyId);
    if (!existing) return res.status(404).json({ error: { message: 'Service not found' } });
    if (existing.serviceCode) {
      // Shared clinical code: remove from payroll + medical + all tenant rows with this code.
      try {
        const { removeServiceCodeEverywhere } = await import('../services/agencyServiceCodeCatalog.service.js');
        await removeServiceCodeEverywhere(agencyId, existing.serviceCode, { forceAllSurfaces: true });
      } catch (cause) {
        const { catalogSynchronizationError } = await import('../services/agencyServiceCodeCatalog.service.js');
        throw catalogSynchronizationError(cause);
      }
    } else {
      const ok = await TenantService.softDelete(serviceId, agencyId);
      if (!ok) return res.status(404).json({ error: { message: 'Service not found' } });
    }
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const listServiceStaff = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    const serviceId = parseInt(req.params.serviceId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const staff = await StaffServiceAssignment.listForService(agencyId, serviceId);
    res.json({ ok: true, staff });
  } catch (e) {
    next(e);
  }
};

export const putServiceStaff = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    const serviceId = parseInt(req.params.serviceId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!(canManageCatalog(req.user?.role) || await isIndependentPracticeOwner(req.user?.id, agencyId))) {
      return res.status(403).json({ error: { message: 'Only admins can assign staff' } });
    }
    const service = await TenantService.findById(serviceId, agencyId);
    if (!service) return res.status(404).json({ error: { message: 'Service not found' } });
    const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds : [];
    for(const userId of userIds)await requireTestingEligibility({agencyId,userId:Number(userId),serviceCodes:[service.serviceCode],checkCodeAssignments:false});
    const staff = await StaffServiceAssignment.replaceForService(agencyId, serviceId, userIds);
    res.json({ ok: true, staff });
  } catch (e) {
    next(e);
  }
};

const bookingOptionsDefaultsSeededUntil = new Map();
const BOOKING_OPTIONS_SEED_TTL_MS = 15 * 60 * 1000;

export const getBookingOptions = async (req, res, next) => {
  try {
    const agencyId = parseInt(req.params.agencyId, 10);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    // Match listTenantServices: seed business types + default suites once per TTL window per agency.
    if ((bookingOptionsDefaultsSeededUntil.get(agencyId) || 0) <= Date.now()) {
      try {
        const agency = await Agency.findById(agencyId);
        await getCapabilitiesForAgency(agencyId, {
          ensureDefaults: true,
          organizationType: agency?.organization_type || agency?.organizationType
        });
        await ensureTenantServiceSuitesForAgency(agencyId);
        bookingOptionsDefaultsSeededUntil.set(agencyId, Date.now() + BOOKING_OPTIONS_SEED_TTL_MS);
      } catch {
        /* best-effort suite seed */
      }
    }
    const options = await resolveBookingOptions({
      agencyId,
      serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
      providerId: req.query.providerId ? Number(req.query.providerId) : null,
      clientId: req.query.clientId ? Number(req.query.clientId) : null,
      ...(req.query.sessionOnly === '1' ? { sessionOnly: true } : {})
    });
    if(req.query.quote==='1' && Number(req.query.providerId)>0) {
      for(const service of options.services||[])if(service.businessType==='tutoring') {
        service.quotes={};
        for(const modality of ['TELEHEALTH','IN_PERSON']) {
          try {const quote=await resolveSelfPayQuote({agencyId,providerId:Number(req.query.providerId),service,modality,learningFormat:modality==='IN_PERSON'?'in-person':'virtual',durationMinutes:service.defaultDurationMinutes});service.quotes[modality]=quote?.amountCents!=null?quote:null;}
          catch(error){if(![400,409].includes(error.status))throw error;service.quotes[modality]=null;}
        }
      }
    }
    const response=await schedulingResponseForUser(req.user, agencyId, { ok: true, ...options });
    response.canSetTutoringSessionPrice = Number(req.query.providerId)>0
      && await canSetTutoringSessionPrice(req.user, agencyId, Number(req.query.providerId));
    // A bookable customer quote is needed to schedule tutoring. It does not
    // confer billing access or expose employee pay, claims, or account balances.
    if(req.query.quote==='1' && Number(req.query.providerId)>0) {
      for(const service of response.services||[]) {
        const quoted=(options.services||[]).find(item=>item.id===service.id&&item.businessType==='tutoring');
        if(!quoted?.quotes)continue;
        service.quotes=Object.fromEntries(Object.entries(quoted.quotes).map(([format,quote])=>[format,quote?{
          amountCents:quote.amountCents,rateCents:quote.rateCents,rateUnit:quote.rateUnit,...(quote.source?{source:quote.source}:{})
        }:null]));
      }
    }
    if(Number(req.query.clientId)>0&&Number(req.query.providerId)>0&&(options.services||[]).some(service=>service.businessType==='tutoring')){
      if(['provider','provider_plus','intern','intern_plus'].includes(req.user.role)&&Number(req.query.providerId)!==Number(req.user.id))throw Object.assign(new Error('Use your own assigned tutoring students when choosing subjects and packages.'),{status:403});
      await assertLearningClientAccess(req,Number(req.query.clientId),agencyId);
      response.tutoringSubjects=await tutoringBookingSubjects({agencyId,providerId:Number(req.query.providerId),clientId:Number(req.query.clientId)});
    }
    res.json(response);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};
