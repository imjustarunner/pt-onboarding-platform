// Inputs are in database cursor order, with one lookahead beyond the scan cap.
// Speculatively evaluate a bounded group but consume only its ordered prefix.
// A cursor may never advance beyond a matching row omitted from the response.
export async function scanOrderedReviewPage(profiles, evaluate, { limit = null, concurrency = 6, scanLimit = 100 } = {}) {
  const batch = profiles.slice(0, scanLimit);
  const rows = [];
  for (let start = 0; start < batch.length; start += concurrency) {
    const group = batch.slice(start, start + concurrency);
    const settled = await Promise.allSettled(group.map(profile => Promise.resolve().then(() => evaluate(profile))));
    // Preserve failure semantics. Do not return a successful-looking partial page.
    const failure = settled.find(item => item.status === 'rejected');
    if (failure) throw failure.reason;
    for (let i = 0; i < settled.length; i++) {
      if (settled[i].value) rows.push(settled[i].value);
      if (limit != null && rows.length >= limit) {
        const index = start + i;
        return { rows, nextAfter: index + 1 < profiles.length ? batch[index].id : null };
      }
    }
  }
  return { rows, nextAfter: profiles.length > batch.length ? batch[batch.length - 1].id : null };
}
