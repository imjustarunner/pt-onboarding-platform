import { orgMatchesSlug } from './organizationTypes.js';

// A clinical request can belong to a different tenant than the navigation shell.
// An explicit request context must never be overwritten by persisted shell state.
export function requestAgencyId(config, fallback) {
  const headers = config?.headers || {};
  const explicit = typeof headers.get === 'function' ? headers.get('X-Agency-Id') : headers['X-Agency-Id'] ?? headers['x-agency-id'];
  const body = config?.data;
  const bodyId = typeof body?.get === 'function' ? body.get('agencyId') || body.get('agency_id') : body?.agencyId ?? body?.agency_id;
  const queryId = config?.params?.agencyId ?? config?.params?.agency_id;
  const resource = String(config?.url || '');
  const targetId = resource.match(/^\/?(?:agencies|billing|presence\/agency|plotline\/companies)\/(\d+)(?:[/?]|$)/)?.[1];
  // A stored tenant is only a default for an established workspace. Login
  // establishes identity, and public slug lookups already name their target.
  const namedSlug = resource.match(/^\/?agencies\/(?:portal|slug)\/([^/?]+)/)?.[1];
  const login = /^\/?auth\/(?:identify|login|approved-employee-login|passwordless-login)(?:[/?]|$)/.test(resource);
  const defaultId = config?.skipStoredAgency || login || (namedSlug && !orgMatchesSlug(fallback, namedSlug))
    ? null : (fallback?.id ?? fallback);
  const value = explicit ?? queryId ?? bodyId ?? targetId ?? defaultId;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
