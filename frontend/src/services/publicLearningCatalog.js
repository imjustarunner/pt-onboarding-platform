import api from './api';

// Only the public catalog is shared. Never cache enrollment answers or availability.
const catalogs = new Map();
const ttl = 60_000;
const keyFor = (slug, providerId) => JSON.stringify([String(slug), providerId ? String(providerId) : null]);
export function cachedLearningCatalog(slug, providerId) {
  const entry = catalogs.get(keyFor(slug, providerId));
  return entry?.expires > Date.now() ? entry.value : null;
}
export function clearPublicLearningCatalogCache() { catalogs.clear(); }
export async function loadPublicLearningCatalog(slug, providerId) {
  if (!slug) return null;
  const key = keyFor(slug, providerId);
  const existing = catalogs.get(key);
  if (existing?.expires > Date.now()) return existing.value;
  if (existing?.pending) return existing.pending;
  if (catalogs.size >= 32) catalogs.delete(catalogs.keys().next().value);
  const entry = {};
  catalogs.set(key, entry);
  entry.pending = api.get(`/public/agency-services/${encodeURIComponent(slug)}/learning-catalog`, {
    params: providerId ? {providerId: Number(providerId)} : undefined,
    skipAuthRedirect: true, skipGlobalLoading: true, timeout: 10000
  }).then(({data}) => {
    entry.value = data?.catalog || {packages: []};
    entry.expires = Date.now() + ttl;
    return entry.value;
  }).catch(error => { if (catalogs.get(key) === entry) catalogs.delete(key); throw error; })
    .finally(() => { delete entry.pending; });
  return entry.pending;
}

export function publishedTutoringFees(catalog, locale = 'en-US') {
  const money = cents => new Intl.NumberFormat(locale, {style: 'currency', currency: 'USD', maximumFractionDigits: cents % 100 ? 2 : 0}).format(cents / 100);
  return ['virtual', 'in-person', 'small-group'].flatMap(format => {
    const values = [...(catalog?.tiers || []).map(t => t.fees?.[format]),
      ...(catalog?.rates || []).filter(r => r.service === 'tutoring' && r.format === format).map(r => r.hourlyRateCents)]
      .filter(n => Number.isSafeInteger(n) && n >= 0);
    if (!values.length) return [];
    const min = Math.min(...values), max = Math.max(...values);
    return [{format, price: min === max ? money(min) : `${money(min)}–${money(max)}`}];
  });
}
