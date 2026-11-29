// Video callbacks can arrive just after the browser connects. Retry only that
// explicit server condition; every attempt still verifies presence and permission.
export async function admitWithPresenceRetry(admit, stillCurrent, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (let attempt = 0; ; attempt++) {
    if (!stillCurrent()) throw Object.assign(new Error('Reconnect this session before admitting your student.'), { stale: true });
    try { return await admit(); }
    catch (error) {
      if (error.response?.data?.error?.code !== 'PROVIDER_CONNECTION_PENDING' || attempt >= 2) throw error;
      await wait(1500);
    }
  }
}
