import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import { schoolTransitionAccess, schoolTransitionDate, readSchoolTransition, saveSchoolTransition } from './schoolAppointmentTransition.service.js';
import { clientSessionBookingAccess } from './clientSessionBookingRollout.service.js';
const fail = (status, message) => Object.assign(new Error(message), { status });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function targets({ actor, agencyId, providerIds }) {
  if (!['admin', 'support', 'super_admin'].includes(actor?.role)) throw fail(403, 'Practice scheduling staff access is required.');
  if (actor.role !== 'super_admin' && !(await User.getAgencies(actor.id)).some(row => Number(row.id) === agencyId)) throw fail(403, 'You do not administer this practice.');
  const [providers] = await pool.execute(`SELECT DISTINCT u.id,u.first_name,u.last_name FROM users u
    JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
    WHERE u.id IN (${providerIds.map(() => '?').join(',')}) AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 ORDER BY u.id`, [agencyId, ...providerIds]);
  if (providers.length !== providerIds.length) throw fail(409, 'A selected provider is no longer active in this practice. Refresh the provider list.');
  const [schools] = await pool.execute(`SELECT DISTINCT psa.provider_user_id,psa.school_organization_id,s.name FROM provider_school_assignments psa
    JOIN agencies s ON s.id=psa.school_organization_id AND s.organization_type='school'
    WHERE psa.provider_user_id IN (${providerIds.map(() => '?').join(',')}) AND psa.is_active=TRUE
      AND (EXISTS(SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=s.id AND oa.agency_id=? AND oa.is_active=TRUE)
        OR EXISTS(SELECT 1 FROM agency_schools a WHERE a.school_organization_id=s.id AND a.agency_id=? AND a.is_active=TRUE))
    ORDER BY psa.provider_user_id,psa.school_organization_id`, [...providerIds, agencyId, agencyId]);
  return { providers, schools };
}
export function createSchoolTransitionBatch(overrides = {}) {
  const deps = { targets, access: schoolTransitionAccess, read: readSchoolTransition, save: saveSchoolTransition, booking: clientSessionBookingAccess, ...overrides };
  async function preview({ actor, input }) {
    const agencyId = Number(input.agencyId), effectiveDate = schoolTransitionDate(input.effectiveDate);
    const providerIds = [...new Set((Array.isArray(input.providerIds) ? input.providerIds : []).map(Number))].sort((a, b) => a - b);
    if (!Number.isSafeInteger(agencyId) || agencyId < 1 || !providerIds.length || providerIds.length > 50 || providerIds.some(id => !Number.isSafeInteger(id) || id < 1)) throw fail(400, 'Select 1–50 providers from this practice.');
    const { providers, schools } = await deps.targets({ actor, agencyId, providerIds });
    const rows = [];
    for (const provider of providers) {
      const selected = schools.filter(school => Number(school.provider_user_id) === Number(provider.id));
      const providerName = [provider.first_name, provider.last_name].filter(Boolean).join(' ');
      if (!selected.length) { rows.push({ providerId: Number(provider.id), providerName, schoolId: null, status: 'no_school', message: 'No active school assignment in this practice.' }); continue; }
      for (const school of selected) {
        const row = { providerId: Number(provider.id), providerName, schoolId: Number(school.school_organization_id), schoolName: school.name, effectiveDate };
        try {
          const context = await deps.access({ actor, schoolId: row.schoolId, providerId: row.providerId, manage: true });
          if (context.agencyId !== agencyId) throw fail(403, 'This school belongs to another practice.');
          const current = await deps.read(context);
          row.revision = current?.revision || 0; row.previousDate = current?.effectiveDate || null;
          if (current?.effectiveDate && current.effectiveDate <= effectiveDate) { row.status = 'already_active'; row.message = 'Already active on this date; earlier activation is retained.'; }
          else {
            const booking = await deps.booking(agencyId, row.providerId, undefined, { actorUserId: actor.id });
            if (!booking.enabled) throw fail(409, booking.reason);
            row.status = 'ready';
          }
        } catch (error) { row.status = 'blocked'; row.message = error.status ? error.message : 'School setup could not be verified. Retry or contact support.'; }
        rows.push(row);
      }
    }
    const fingerprint = digest([Number(actor.id), agencyId, providerIds, effectiveDate, rows]);
    return { agencyId, effectiveDate, providerIds, rows, fingerprint, ready: rows.filter(row => row.status === 'ready').length, blocked: rows.filter(row => row.status === 'blocked').length };
  }
  async function apply({ actor, input }) {
    if (input.reviewed !== true) throw fail(400, 'Review the provider names, schools, and effective date before saving.');
    const checked = await preview({ actor, input });
    if (checked.fingerprint !== input.fingerprint) throw fail(409, 'The provider or school setup changed. Review the batch again.');
    const rows = [];
    for (const row of checked.rows) {
      if (row.status !== 'ready') { rows.push(row); continue; }
      try {
        const context = await deps.access({ actor, schoolId: row.schoolId, providerId: row.providerId, manage: true });
        if (context.agencyId !== checked.agencyId) throw fail(409, 'The school changed practices. Review its setup.');
        const transition = await deps.save({ context, actorUserId: actor.id, input: { effectiveDate: checked.effectiveDate, revision: row.revision, reviewed: true } });
        rows.push({ ...row, status: 'saved', transition });
      } catch (error) { rows.push({ ...row, status: 'blocked', message: error.status ? error.message : 'This school could not be saved. Review it before retrying.' }); }
    }
    return { ...checked, rows, saved: rows.filter(row => row.status === 'saved').length, blocked: rows.filter(row => row.status === 'blocked').length };
  }
  return { preview, apply };
}
export const schoolTransitionBatch = createSchoolTransitionBatch();
