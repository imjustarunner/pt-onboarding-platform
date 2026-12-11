import { resolveClaimProviders } from './resolveClaimProviders.service.js';
import { resolveClaimMdBillingProfile } from './claimMdBillingProfile.service.js';

/** Current configuration for financial users. A signed claim retains its own identifiers. */
export async function readNoteClaimConfiguration({agencyId, sessionId, session, dateOfService}, {
  providers = resolveClaimProviders, office = resolveClaimMdBillingProfile
} = {}) {
  const providerId = session.rendering_provider_user_id || session.provider_user_id;
  const [provider, profile] = await Promise.allSettled([
    providerId && dateOfService ? providers({agencyId, renderingProviderUserId:providerId, serviceCode:session.service_code, dateOfService}) : null,
    office(agencyId, sessionId, {required:false, requireComplete:false})
  ]);
  const providerResult = provider.status === 'fulfilled' ? provider.value : null;
  return {
    billingNpi:profile.status === 'fulfilled' ? profile.value?.billingNpi || null : null,
    renderingNpi:providerResult?.renderingNpi || null
  };
}
