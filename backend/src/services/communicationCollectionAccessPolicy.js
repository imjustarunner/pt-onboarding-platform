// An HTTP collection is a read of a specific resource organization, not an
// authorization decision based on the selected browser organization's role.
// This factory is dependency-free so its trust boundary can be exercised with
// native tests. The production adapter supplies the same resolver as detail.
export function createCurrentCommunicationReader({ resolvePrincipal, runWithAccess }) {
  return async function withCurrentCommunicationAgency(user, agencyId, work, {
    previewAgencyId = null, restrictBroadMailboxRole = false
  } = {}) {
    const aid = Number(agencyId), uid = Number(user?.id);
    const deny = () => Object.assign(new Error('Communications inbox access required'), { status: 403 });
    if (!Number.isSafeInteger(aid) || aid < 1 || !Number.isSafeInteger(uid) || uid < 1
      || (previewAgencyId != null && Number(previewAgencyId) !== aid)) throw deny();
    let resolved;
    try { resolved = await resolvePrincipal(user, aid, { restrictBroadMailboxRole }); }
    catch (error) {
      if ([401, 403, 404].includes(Number(error.status))) throw deny();
      throw error;
    }
    if (Number(resolved?.principal?.id) !== uid || Number(resolved?.principal?.scopedAgencyId) !== aid) throw deny();
    return runWithAccess(aid, () => work(resolved.principal), {
      userId: uid, access: resolved.access, enforceRole: true
    });
  };
}
