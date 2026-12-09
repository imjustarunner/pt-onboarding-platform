import { auricwellLoginDestination } from './loginHandoff';

const slugOf = org => String(org?.portal_url || org?.slug || org?.portalUrl || '').trim().toLowerCase();
const typeOf = org => String(org?.organization_type || org?.organizationType || '').toLowerCase();

// URL context can select an existing membership, never grant a new one.
export function resolveFamilyPortalOrganization(organizations, requestedSlug) {
  const list = Array.isArray(organizations) ? organizations : [];
  const requested = String(requestedSlug || '').trim().toLowerCase();
  const match = requested ? list.find(org => slugOf(org) === requested) : null;
  if (match && ['agency', 'learning', 'life_coach', 'consultant', ''].includes(typeOf(match))) return match;
  return null;
}

export function familyPortalDashboardPath(organization) {
  const slug = slugOf(organization);
  if (!slug) return null;
  const panel = ['life_coach', 'consultant'].includes(typeOf(organization)) ? 'client-dashboard' : 'guardian';
  return `/${encodeURIComponent(slug)}/${panel}?portal=${encodeURIComponent(slug)}`;
}

export function familyPortalClients(clients, organization) {
  const list = Array.isArray(clients) ? clients : [];
  const id = Number(organization?.id || 0);
  if (!id) return list;
  const childOrganization = ['school', 'program', 'learning', 'clinical'].includes(typeOf(organization));
  return list.flatMap(client=>{
    const context=client.care_contexts?.find(c=>Number(c.agency_id)===id);
    if(context){const primary=Number(client.agency_id)===id;return [{...client,...context,primary_agency_id:client.agency_id,organization_type:primary?client.organization_type:context.organization_type,organization_id:primary?client.organization_id:(context.organization_id||null),school_affiliations:primary?client.school_affiliations:[],services:context.services||[]}];}
    return (childOrganization?Number(client.organization_id)===id:Number(client.agency_id)===id)?[client]:[];
  });
}

export function familyCareAgencies(profiles){
 const agencies=new Map();
 for(const profile of profiles||[])for(const c of profile.care_contexts?.length?profile.care_contexts:[profile]){
  const id=Number(c.agency_id);if(id)agencies.set(id,{id,name:c.agency_name,slug:c.agency_slug,logo_url:c.agency_logo_url,organization_type:c.organization_type==='learning'?'learning':'agency'});
 }
 return [...agencies.values()];
}

// The AuricWell /app entry currently serves the administrator preview. Family
// accounts use the same authorized portal for setup and subsequent sign-ins.
export function auricWellAccountDestination({hostname,role,organizations,requestedSlug,redirectPath,auricwellEntry=false}) {
  if (/^\/conversa\/events\/[a-z0-9-]+\/[a-z0-9-]+(?:[?#]|$)/.test(String(redirectPath || '')) && !String(redirectPath).includes('\\')) return null;
  const publicHost=/^(www\.)?auricwell\.com$/i.test(hostname || '');
  const appRedirect=auricwellLoginDestination(redirectPath,hostname);
  if (!publicHost && !appRedirect && !auricwellEntry) return null;
  const normalizedRole=String(role || '').toLowerCase();
  const redirect=typeof redirectPath==='string' && redirectPath.startsWith('/') && !redirectPath.startsWith('//') && !redirectPath.includes('\\') ? redirectPath : null;
  if (normalizedRole==='super_admin') {
    const organization=resolveFamilyPortalOrganization(organizations,requestedSlug);
    const base=publicHost?'/app':'/auricwell/app';
    return {path:appRedirect || redirect || (organization?`${base}/${encodeURIComponent(slugOf(organization))}/overview`:base),hardNavigate:true,organization:organization || null};
  }
  if (!['client_guardian','client'].includes(normalizedRole)) return null;
  const organization=resolveFamilyPortalOrganization(organizations,requestedSlug)
    || (Array.isArray(organizations)?organizations:[]).find(org=>resolveFamilyPortalOrganization([org],slugOf(org)));
  const familyRedirect=redirect && !appRedirect ? redirect : null;
  return {path:familyRedirect || familyPortalDashboardPath(organization) || '/guardian',hardNavigate:false,organization:organization || null};
}


// The overview's flags come from the server's guardian relationship checks.
// A linked profile is not permission to preload its private record panels.
export function familyProfileHasRecordAccess(profile) {
  if (!profile || profile.no_view || profile.guardian_portal_locked) return false;
  try {
    const permissions = typeof profile.permissions_json === 'string' ? JSON.parse(profile.permissions_json) : profile.permissions_json;
    return !permissions?.billingOnly && !permissions?.noView && !permissions?.noViewOtherGuardian;
  } catch {
    return false;
  }
}

// Inspect all authorized service contexts before choosing learning-only copy.
// A selected tutoring service must not hide a dual-service family's coverage.
export function familyProfilesLearningOnly(profiles) {
 const list=Array.isArray(profiles)?profiles:[];
 return list.length>0&&list.every(profile=>{
  const contexts=profile.care_contexts?.length?profile.care_contexts:[profile];
  return contexts.every(context=>{
   const kinds=context.services?.length?context.services.map(service=>service.service_kind)
    :[context.client_type||profile.client_type||context.organization_type||profile.organization_type];
   return kinds.length>0&&kinds.every(kind=>['learning','tutoring'].includes(String(kind||'').toLowerCase()));
  });
 });
}

// Group only identities explicitly reviewed on the server, never names, phones
// or birth dates. Chart permissions and actions remain on the original row.
export function familyPeople(profiles, selectedClientId = null) {
  const groups = new Map();
  for (const profile of profiles || []) {
    const key = profile.caseload_identity ? `identity:${profile.caseload_identity}` : `chart:${profile.client_id}`;
    if (!groups.has(key)) groups.set(key, { key, charts: [], person: profile });
    const group = groups.get(key);
    if (!group.charts.some(row => Number(row.client_id) === Number(profile.client_id))) group.charts.push(profile);
    if (Number(profile.client_id) === Number(selectedClientId)) group.person = profile;
  }
  return [...groups.values()];
}
