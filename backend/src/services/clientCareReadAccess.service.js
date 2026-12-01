import { providerHasAssignedClientAccess, userHasClientScopeMembership } from './clientRecordAccess.service.js';
import { supervisorCanAccessClient } from '../utils/supervisorSchoolAccess.js';

const careRoles = new Set(['provider', 'provider_plus', 'intern', 'intern_plus', 'facilitator', 'qbha', 'supervisor']);

/** Read permission only. Supervision is an assignment, not a replacement job role. */
export async function canReadClientCareContext({ userId, role, client }) {
  const normalized = String(role || '').toLowerCase();
  if (!careRoles.has(normalized) || !Number(userId) || !Number(client?.id)) return false;
  if (normalized !== 'supervisor' && await providerHasAssignedClientAccess({ userId, clientId: client.id, client })) return true;
  return await userHasClientScopeMembership({ userId, client })
    && await supervisorCanAccessClient({ supervisorUserId: userId, client });
}
