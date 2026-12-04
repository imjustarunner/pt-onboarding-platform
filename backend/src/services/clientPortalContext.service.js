import { readChartTypes } from './clientChartTypes.service.js';
import { getMedicalBillingFlags } from './medicalBillingFlags.service.js';
import Agency from '../models/Agency.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import AgencySchool from '../models/AgencySchool.model.js';
import { resolvePreferredSenderIdentityForAgency } from './emailSenderIdentityResolver.service.js';
import { preferredIdentityKeysForTemplateType } from '../constants/automatedEmailCatalog.js';
import { buildPublicAppUrl } from '../utils/publicPortalUrl.js';
const typeOf = org => String(org?.organization_type || '').toLowerCase();
const slugOf = org => String(org?.portal_url || org?.slug || '').trim();
const fail = message => Object.assign(new Error(message), { status: 503 });

export async function resolveClientPortalContext(client, {agencyId=Number(client.agency_id)} = {}) {
  const owningAgency = Number(client.agency_id) === Number(agencyId);
  if (!owningAgency) {
    const {clientAgencyMembership} = await import('./clientServiceEnrollment.service.js');
    if (!client.id || !await clientAgencyMembership(client.id,agencyId)) throw fail('Client is not affiliated with this portal agency.');
  }
  let tenant = await Agency.findById(Number(agencyId));
  if (!tenant) throw fail('The client’s tenant portal is not configured.');
  const organization = Number(client.organization_id) === Number(tenant.id) ? tenant
    : owningAgency && client.organization_id ? await Agency.findById(Number(client.organization_id)) : null;
  if (['school', 'program', 'learning', 'clinical'].includes(typeOf(tenant))) {
    const parentId = await OrganizationAffiliation.getActiveAgencyIdForOrganization(tenant.id)
      || await AgencySchool.getActiveAgencyIdForSchool(tenant.id);
    tenant = parentId ? await Agency.findById(parentId) : null;
    if (!tenant || ['school', 'program', 'learning', 'clinical'].includes(typeOf(tenant))) {
      throw fail('The client’s main tenant must be configured before sending invitations.');
    }
  }
  // School affiliations never become a clinical client's sign-in portal.
  // Learning organizations retain their dedicated tutoring experience.
  const clientType = String(client.client_type || '').toLowerCase();
  const profile = client.id
    ? await readChartTypes(client.id,agencyId,undefined,{checkContact:false}) : null;
  const clinical = profile ? profile.portalSetup?.portal === 'auricwell'
    : ['clinical','mental_health','school'].includes(clientType) || ['clinical','school'].includes(typeOf(organization));
  const learning = !clinical && (profile ? profile.types.includes('learning')
    : ['learning','tutoring'].includes(clientType) || typeOf(organization) === 'learning');
  const portal = learning && typeOf(organization) === 'learning'
    ? { ...organization, parent_portal_url: slugOf(tenant), parent_custom_domain: tenant.custom_domain }
    : clinical ? { ...tenant, clinical_portal: true } : tenant;
  if (!slugOf(portal)) throw fail('The client’s portal address is not configured.');
  return { tenant, portal, learning, clinical };
}

export function clientPortalAppUrl(portal, path = 'guardian') {
  const usesClinicalHost = !!portal?.clinical_portal;
  if (String(path).replace(/^\//, '').startsWith('billing/complete/')) {
    const origin = usesClinicalHost ? 'https://auricwell.com' : new URL(buildPublicAppUrl(portal)).origin;
    const url = new URL(`/${String(path).replace(/^\//, '')}`, origin);
    url.searchParams.set('portal',slugOf(portal));
    return url.toString();
  }
  if (usesClinicalHost) return `https://auricwell.com/${encodeURIComponent(slugOf(portal))}/${String(path).replace(/^\//, '')}`;
  return buildPublicAppUrl(portal, path);
}

export function clientPortalTaskPath(portal, clientId, panel='documents') {
  if(!Number.isSafeInteger(Number(clientId))||Number(clientId)<=0) throw new Error('Invalid task client.');
  if(!['documents','updates'].includes(panel))throw new Error('Invalid task panel.');
  return `/${encodeURIComponent(slugOf(portal))}/guardian?${new URLSearchParams({portal:slugOf(portal),panel,clientId:String(clientId)})}`;
}

export function clientPortalInviteUrl({ portal, token, existingAccount, taskClientId, taskPanel }) {
  const url = new URL(clientPortalAppUrl(portal, existingAccount ? 'login' : `new_account/${encodeURIComponent(token)}`));
  url.searchParams.set('portal', slugOf(portal));
  if (existingAccount) {
    const dashboard = ['life_coach', 'consultant'].includes(typeOf(portal)) ? 'client-dashboard' : 'guardian';
    url.searchParams.set('redirect', `/${encodeURIComponent(slugOf(portal))}/${dashboard}?portal=${encodeURIComponent(slugOf(portal))}`);
  }
  if(taskClientId)url.searchParams.set('redirect',clientPortalTaskPath(portal,taskClientId,taskPanel));
  return url.toString();
}

export async function resolveClientPortalSender(tenantId) {
  const identity = await resolvePreferredSenderIdentityForAgency({ agencyId: tenantId,
    templateType: 'hub_portal_invite', preferredKeys: preferredIdentityKeysForTemplateType('hub_portal_invite'),
    includePlatformDefaults: false, onlyActive: true });
  // A misconfigured default must never turn a client invitation into an email
  // from another tenant or the platform account.
  if (!identity?.id || Number(identity.agency_id) !== Number(tenantId) || [0, false].includes(identity.is_active)) {
    throw fail('Configure an active portal invitation email sender for the client’s main tenant.');
  }
  return identity;
}

/** Public enrollment has client types before a guardian session exists. */
export function intakeClientPortal(agency, {clients=[],channel,school=false}={}) {
  const types=clients.flatMap(client=>Array.isArray(client?.types) ? client.types : [client?.client_type]).filter(Boolean).map(type=>String(type).toLowerCase());
  const clinical=school || types.some(type=>['clinical','mental_health','school'].includes(type))
    || ['counseling','clinical'].includes(channel)
    || (!types.length && !['tutoring','learning','coaching','consulting'].includes(channel)
      && (channel==='office' || getMedicalBillingFlags(agency?.feature_flags||{}).clinicalChartEnabled));
  return {...agency,clinical_portal:!!clinical};
}

/** A submitted intake can refer to a pre-existing mixed-service chart. */
export async function intakePortalForClients(agency, {clients=[], ...options}={}) {
  const scoped = await Promise.all(clients.map(async client => {
    if (!client?.id || !agency?.id) return client;
    const profile = await readChartTypes(Number(client.id),Number(agency.id),undefined,{checkContact:false});
    return {types:profile.types};
  }));
  return intakeClientPortal(agency,{...options,clients:scoped});
}

/** Family appointment links need chart/tenant context, not the staff app host. */
export async function clientFamilyPortalUrl({agencyId,clientId,path='guardian'}) {
  const Client=(await import('../models/Client.model.js')).default;
  const client=await Client.findById(clientId);
  if(!client)throw fail('The client’s portal context is unavailable.');
  const {portal}=await resolveClientPortalContext(client,{agencyId:Number(agencyId)});
  return clientPortalAppUrl(portal,path);
}
