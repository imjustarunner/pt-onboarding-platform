import { needsUnreadLegacyReader } from './conversaUnreadBatchScope.js';
// The global badge counts conversations, not messages or work obligations.
// The caller supplies current, authorized organization reads; no caller-supplied
// organization list is accepted by the production endpoint. One chat aggregate
// counts cross-organization event threads once, independently of email scopes.
export function createConversaUnreadSnapshot({ listOrganizations, readEmail, readEmailBatch = null, readChat, now = () => new Date() }) {
  return async function readUnreadSnapshot({ user, previewAgencyId = null, signal = null } = {}) {
    const organizations = await listOrganizations(user, previewAgencyId);
    const ids = [...new Set(organizations.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))].sort((a, b) => a - b);
    const channels = {};
    const emailResults = new Array(ids.length);
    let unavailable = 0;
    const validate = counts => {
      if (!counts || typeof counts !== 'object' || Array.isArray(counts)) throw new Error('Unread count unavailable.');
      const result = {};
      for (const [channel, raw] of Object.entries(counts)) {
        if (typeof raw !== 'number' && !(typeof raw === 'string' && /^\d+$/.test(raw))) throw new Error('Unread count unavailable.');
        const count = Number(raw);
        if (!Number.isSafeInteger(count) || count < 0) throw new Error('Unread count unavailable.');
        result[channel] = count;
      }
      return result;
    };
    const add = counts => {
      for (const [channel, count] of Object.entries(validate(counts))) {
        channels[channel] = (channels[channel] || 0) + count;
        if (!Number.isSafeInteger(channels[channel])) throw new Error('Unread count unavailable.');
      }
    };
    const chat = Promise.resolve().then(() => readChat(user, previewAgencyId));
    // Attach the rejection handler immediately, before organization reads wait.
    const chatResult = chat.then(value => ({ value }), error => ({ error }));
    let useLegacy = typeof readEmailBatch !== 'function';
    if (!useLegacy && ids.length > 0) {
      if (!signal?.aborted) {
        try {
          const counts = await readEmailBatch(user, ids, previewAgencyId == null, previewAgencyId);
          add(counts);
        } catch (error) {
          if (needsUnreadLegacyReader(error)) useLegacy = true;
          else unavailable++;
        }
      }
    }
    if (useLegacy) {
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(2, ids.length) }, async () => {
        while (!signal?.aborted && next < ids.length) {
          const index = next++;
          try {
            const counts = await readEmail(user, ids[index], previewAgencyId == null && index === 0, previewAgencyId);
            emailResults[index] = validate(counts);
          } catch (error) {
            // A revoked organization contributes nothing. A storage/timeout failure
            // makes the entire number incomplete, never an apparently successful 0.
            if (![401, 403, 404].includes(Number(error?.status))) unavailable++;
          }
        }
      }));
      // The first membership can be revoked between enumeration and its current
      // authorization check. In that case move the one global-email partition to
      // a surviving organization, replacing (not adding) its scoped result.
      if (previewAgencyId == null && ids.length && !emailResults[0] && unavailable === 0) {
        for (let index = 1; index < ids.length && !signal?.aborted; index++) {
          if (!emailResults[index]) continue;
          try {
            emailResults[index] = validate(await readEmail(user, ids[index], true, previewAgencyId));
            break;
          } catch (error) {
            emailResults[index] = undefined;
            if (![401, 403, 404].includes(Number(error?.status))) { unavailable++; break; }
          }
        }
      }
      for (const counts of emailResults) {
        if (counts) { try { add(counts); } catch { unavailable++; } }
      }
    }
    const settledChat = await chatResult;
    try {
      if (settledChat.error) throw settledChat.error;
      add(settledChat.value);
    } catch { unavailable++; }
    if (signal?.aborted) throw Object.assign(new Error('Unread request cancelled.'), { name: 'AbortError' });
    const total = Object.values(channels).reduce((sum, value) => sum + value, 0);
    const complete = unavailable === 0 && Number.isSafeInteger(total);
    return {
      version: 1,
      scope: 'all_authorized_organizations',
      unit: 'unread_conversations',
      status: complete ? 'complete' : 'partial',
      unread: complete ? total : null,
      // Never publish incomplete component totals as an authoritative badge.
      unreadByChannel: complete ? channels : null,
      observedAt: now().toISOString()
    };
  };
}
