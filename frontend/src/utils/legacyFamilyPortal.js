const familyRoles = new Set(['guardian','client_guardian','client']);
const validPath = value => typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u0020]/.test(value);

// Old emails still circulate. Move only ITSCO family routes to the family host;
// authentication and authorization remain with the destination application.
export function legacyFamilyPortalDestination({hostname,fullPath,authenticated=false,role=null}) {
  if(String(hostname || '').toLowerCase() !== 'app.itsco.health' || !validPath(fullPath))return null;
  if(authenticated && !familyRoles.has(String(role || '').toLowerCase()))return null;
  const source=new URL(fullPath,'https://app.itsco.health');
  if(source.searchParams.has('previewMode') || source.searchParams.has('portal') && source.searchParams.get('portal').toLowerCase()!=='itsco')return null;
  const familyPath = url => /^\/(?:itsco\/)?guardian(?:\/|$)/.test(url.pathname);
  let destination=source;
  if(!familyPath(source)) {
    if(!/^\/(?:itsco\/)?login\/?$/.test(source.pathname))return null;
    const redirect=source.searchParams.get('redirect');
    if(!validPath(redirect))return null;
    destination=new URL(redirect,source.origin);
    if(!familyPath(destination)||destination.searchParams.has('previewMode') || destination.searchParams.has('portal') && destination.searchParams.get('portal').toLowerCase()!=='itsco')return null;
  }
  const path=destination.pathname.replace(/^\/itsco(?=\/)/,'');
  return `https://auricwell.com/itsco${path}${destination.search}${destination.hash}`;
}
