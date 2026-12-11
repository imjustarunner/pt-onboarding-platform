export function createScopedListRead(timeoutMs = 15000) {
  let active;
  function cancel() {
    active?.abort();
  }
  async function read(request) {
    cancel();
    const controller = new AbortController();
    active = controller;
    let timer;
    const interrupted = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      timer = setTimeout(() => controller.abort(new Error('The request timed out.')), timeoutMs);
    });
    try {
      return await Promise.race([interrupted, request(controller.signal)]);
    } finally {
      clearTimeout(timer);
      if (active === controller) active = null;
    }
  }
  return { read, cancel };
}
