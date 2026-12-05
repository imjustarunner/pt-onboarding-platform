// Coalesce background saves while preserving the latest required Continue.
// Only successful saves are deduplicated; failures can always be retried.
export function createIntakeProgressWriter(write) {
  let tail = Promise.resolve();
  let lastSaved = '';
  let latest = null;
  return function save(payload) {
    const fingerprintPayload = structuredClone(payload);
    if (fingerprintPayload.intakeData?.progressSnapshot) delete fingerprintPayload.intakeData.progressSnapshot.savedAt;
    const fingerprint = JSON.stringify(fingerprintPayload);
    latest = { payload, fingerprint };
    const pending = tail.catch(() => {}).then(async () => {
      const next = latest;
      if (next.fingerprint === lastSaved) return;
      await write(next.payload);
      lastSaved = next.fingerprint;
    });
    tail = pending;
    return pending;
  };
}
