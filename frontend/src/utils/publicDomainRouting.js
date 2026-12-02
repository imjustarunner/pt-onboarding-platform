import { productDomainPaths } from './productDomains.js';
import { isFundthredHost, fundthredPaths } from './fundthred.js';
import { isPlotlineHost, plotlinePaths } from './plotline.js';
import { officePaths } from './officeSite.js';
import { isSchoolCareBridgeHost, isSchoolCareBridgePath } from './schoolCareBridge.js';
import {isSstcPublicHost, sstcPublicPaths} from '../sstc/website/routing.mjs';
/** Public-domain address adapter. App and Quick View hosts are deliberately excluded. */
export const ITSCO_PUBLIC_HOSTS = ['itsco.health', 'www.itsco.health'];
export const ITSCO_PUBLIC_SECTIONS = ['', 'community-standards', 'live-chat-support', 'services', 'providers', 'schools', 'about', 'growth', 'impact', 'team', 'insurance', 'resources', 'referral-network', 'enroll', 'make-a-referral', 'referral', 'referrals', 'contact', 'internships', 'founders', 'supervisors', 'internship-fair'];
export function isItscoPublicHost(host = '') {
  return ITSCO_PUBLIC_HOSTS.includes(String(host).toLowerCase().split(':')[0]);
}
export function cleanItscoPath(value) {
  return String(value).replace(/^\/p\/itsco(?=\/|[?#]|$)/, '').replace(/^\/careers\/itsco(?=\/|[?#]|$)/, '/careers').replace(/^([?#]|$)/, '/$1');
}
export function internalItscoPath(value) {
  const path = String(value);
  if (/^\/careers(?:\/jobs\/[^/?#]+)?\/?(?:[?#]|$)/.test(path)) return path.replace(/^\/careers/, '/careers/itsco');
  const pathname = path.split(/[?#]/)[0].replace(/\/$/, '');
  if (/^\/providers\/[a-z0-9-]+-[1-9][0-9]*$/.test(pathname)) return `/p/itsco${path}`;
  if (ITSCO_PUBLIC_SECTIONS.some(s => pathname === (s ? `/${s}` : ''))) return `/p/itsco${path === '/' ? '' : path}`;
  return path;
}
export const PUBLIC_SITE_DOMAINS = {
 'nextleveluplcc.com': 'nlu',
 'plottwistco.com': 'ptco',
 'mentalrange.org': 'range',
 'mh4kidz.org': 'mh4kidz',
 'theinnerstrengthinstitute.com': 'tisi',
 'kimicain.com': 'kimi',
 'risereviveco.com': 'rise'
};
export function publicSiteSlug(host = '') {
 const normalized = String(host).toLowerCase().split(':')[0].replace(/^www\./, '');
 return PUBLIC_SITE_DOMAINS[normalized] || null;
}
/** Marketing or ITSCO public host → agency support page slug (never SSTC). */
export function publicSupportSlugFromHost(host = '') {
 if (isItscoPublicHost(host)) return 'itsco';
 return publicSiteSlug(host);
}
export function publicSitePaths(host) {
 if (isFundthredHost(host)) return fundthredPaths;
 if (isPlotlineHost(host)) return plotlinePaths;
 const product = productDomainPaths(host);
 if (product) return product;
 if (isSstcPublicHost(host)) return sstcPublicPaths;
 const office = officePaths(host);
 if (office) return office;
 if (isSchoolCareBridgeHost(host)) return {
  clean: value => String(value).replace(/^\/schoolcarebridge(?=\/|[?#]|$)/, '').replace(/^([?#]|$)/, '/$1'),
  internal: value => {
   const path = String(value);
   if (isSchoolCareBridgePath(path) || /^\/(api|assets|uploads|p|intake|i|school-onboarding|preferences-form|life-balance-form)(\/|$)/.test(path)) return path;
   if (/^\/login\/?(?=[?#]|$)/.test(path)) return path.replace(/^\/login\/?/, '/schoolcarebridge/app');
   if (/^\/(?:app|session-ended|for-schools|for-agencies|for-families|how-it-works|partners|programs|resources|about|security|pricing|contact|terms|privacypolicy|platformhipaa|messaging)(?:[/?#]|$)/.test(path) || /^\/(?=[?#]|$)/.test(path)) return `/schoolcarebridge${/^\/(?=[?#]|$)/.test(path) ? path.slice(1) : path}`;
   return path;
  }
 };

 if (isItscoPublicHost(host)) return {clean: cleanItscoPath, internal: internalItscoPath};
 const slug = publicSiteSlug(host);
 if (!slug) return null;
 const prefix = `/p/${slug}`;
 return {
  clean(value) {
   const path = String(value);
   if (slug === 'tisi' && /^\/tisi\/providers(?:[/?#]|$)/.test(path)) return path.replace(/^\/tisi\/providers/, '/providers');
   if (slug === 'tisi' && /^\/careers\/tisi(?:[/?#]|$)/.test(path)) return path.replace(/^\/careers\/tisi/, '/careers');
   if (slug === 'nlu' && /^\/careers\/nlu(?:[/?#]|$)/.test(path)) {
    return path.replace(/^\/careers\/nlu/, '/careers');
   }
   const supportPrefix = `/support/${slug}`;
   if (path === supportPrefix || path.startsWith(`${supportPrefix}/`) || path.startsWith(`${supportPrefix}?`) || path.startsWith(`${supportPrefix}#`)) {
    return `/support${path.slice(supportPrefix.length)}`;
   }
   return path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '?') || path.startsWith(prefix + '#')
    ? (path.slice(prefix.length).replace(/^([?#]|$)/, '/$1')) : path;
  },
  internal(value) {
   const path = String(value);
   if (slug === 'tisi' && /^\/providers\/?(?:[?#]|$)/.test(path)) return path.replace(/^\/providers/, '/tisi/providers');
   if (slug === 'tisi' && /^\/careers(?:\/jobs\/[^/?#]+)?\/?(?:[?#]|$)/.test(path)) return path.replace(/^\/careers/, '/careers/tisi');
   if (slug === 'nlu' && /^\/careers(?:\/jobs\/[^/?#]+)?\/?(?:[?#]|$)/.test(path)) {
    return path.replace(/^\/careers/, '/careers/nlu');
   }
   if (/^\/fundthred(?:[/?#]|$)/.test(path)) return path;
   if (isSchoolCareBridgePath(path)) return path;
   const pathname = path.split(/[?#]/)[0];
   const rest = path.slice(pathname.length);
   // Plot Twist service detail pages must also survive direct visits and reloads.
   if (slug === 'ptco' && /^\/services\/[^/]+\/?$/.test(pathname)) return prefix + path;
   // Only root and single-segment marketing pages are adapted. Enrollment,
   // provider directories, API and cross-site /p links retain their routes.
   if (pathname === '/' || pathname === '') return prefix + path.replace(/^\//, '');
   // Keep /support on the SPA support route, with the tenant slug in params
   // so nextleveluplcc.com/support is NLU — never SSTC/Strava.
   if (pathname === '/support' || pathname === '/support/') return `/support/${slug}${rest}`;
   if (/^\/[^/]+\/?$/.test(pathname) && !/^\/(login|app|logout|dashboard|support|join|intake|careers|api|uploads)(\/|$)/.test(pathname)) return prefix + path;
   return path;
  }
 };
}
/** Keep route identity/params and analytics stable; expose clean URLs in browser and links. */
export function publicDomainHistory(history, host) {
 const paths = publicSitePaths(host);
 if (!paths) return history;
 return {
  ...history,
  get location() { return paths.internal(history.location); },
  get state() { return history.state; },
  push(to, data) { history.push(paths.clean(to), data); },
  replace(to, data) { history.replace(paths.clean(to), data); },
  createHref(to) { return history.createHref(paths.clean(to)); },
  listen(callback) { return history.listen((to, from, info) => callback(paths.internal(to), paths.internal(from), info)); }
 };
}
