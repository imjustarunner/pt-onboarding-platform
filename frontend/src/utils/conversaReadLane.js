// Keep one read in flight for each workspace resource. A new scope supersedes
// the old request. Callers may reuse a recent successful result for passive reads.
export function createConversaReadLane() {
  let current = null;
  let lastSuccess = null;
  function cancel() {
    current?.controller.abort();
    current = null;
    lastSuccess = null;
  }
  function run(key, read, { recentMs = 0, fresh = false } = {}) {
    if (current?.key === key) {
      // A mutation waits for the older read, then starts a fresh coalesced read.
      return fresh ? current.promise.catch(() => false).then(() => run(key, read)) : current.promise;
    }
    if (current) cancel();
    if (recentMs && lastSuccess?.key === key && Date.now() - lastSuccess.at < recentMs) {
      return Promise.resolve(true);
    }
    const controller = new AbortController();
    const entry = { key, controller, promise: null };
    current = entry;
    entry.promise = Promise.resolve().then(() => {
      if (controller.signal.aborted) return false;
      return read(controller.signal);
    }).then(success => {
      if (success !== false && current === entry) lastSuccess = { key, at: Date.now() };
      return success;
    }).finally(() => {
      if (current === entry) current = null;
    });
    return entry.promise;
  }
  return { run, cancel };
}
