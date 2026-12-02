// Cache only agency-wide numeric badge counts, never messages, users, or access
// decisions. Callers still authorize every request. Full quality review is fresh.
export function createCommunicationQualityCountCache(load, { ttlMs = 15000, maxEntries = 100, now = Date.now } = {}) {
  const entries = new Map();
  return {
    clear() { entries.clear(); },
    read(agencyId) {
      const id = Number(agencyId);
      if (!Number.isSafeInteger(id) || id < 1) return Promise.reject(new Error('Invalid quality-count agency'));
      const current = entries.get(id);
      if (current && (current.running || current.expiresAt > now())) return current.promise;
      if (current) entries.delete(id);
      while (entries.size >= maxEntries) entries.delete(entries.keys().next().value);
      const entry = { running: true, expiresAt: 0 };
      entry.promise = Promise.resolve().then(() => load(id)).then(count => {
        entry.running = false;
        entry.expiresAt = now() + ttlMs;
        return count;
      }, error => {
        if (entries.get(id) === entry) entries.delete(id);
        throw error;
      });
      entries.set(id, entry);
      return entry.promise;
    }
  };
}
