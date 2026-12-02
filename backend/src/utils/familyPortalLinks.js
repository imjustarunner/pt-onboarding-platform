import {buildPublicAppUrl} from './publicPortalUrl.js';

// Repair family destinations in queued/previously reviewed email without
// rewriting staff, school, other-tenant, or external conference destinations.
export function clinicalFamilyPortalContent(content, context) {
  if (!context?.clinical || typeof context.url !== 'function' || !context.portal) return content;
  const legacy = new URL(buildPublicAppUrl(context.portal));
  const canonical = new URL(context.url(''));
  const slug = String(context.portal.portal_url || context.portal.slug || '').toLowerCase();
  const familyPaths = new Set(['guardian','client-dashboard','new_account']);
  function rewrite(raw) {
    const escaped = raw.includes('&amp;');
    try {
      const url = new URL(raw.replaceAll('&amp;','&'));
      if (url.origin !== legacy.origin || canonical.hostname !== 'auricwell.com') return raw;
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments[0]?.toLowerCase() === slug) segments.shift();
      const login = segments[0] === 'login' && url.searchParams.get('portal')?.toLowerCase() === slug;
      if (!familyPaths.has(segments[0]) && !login) return raw;
      const portal = url.searchParams.get('portal');
      if (portal && portal.toLowerCase() !== slug) return raw;
      const target = new URL(segments.join('/') + url.search + url.hash, canonical.href.replace(/\/?$/, '/'));
      return escaped ? target.href.replaceAll('&','&amp;') : target.href;
    } catch { return raw; }
  }
  const replace = value => typeof value === 'string' ? value.replace(/https?:\/\/[^\s<>"']+/gi,rewrite) : value;
  return {...content,text:replace(content.text),html:replace(content.html),linkUrl:content.linkUrl ? rewrite(content.linkUrl) : content.linkUrl};
}
