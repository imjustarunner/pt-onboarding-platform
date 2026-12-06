// A read is allowed to publish only while it still owns both the request slot
// and the actor/resource scope that initiated it. Abort is an optimization;
// checking isCurrent also protects against clients that deliver after abort.
export function createConversaReadContext(currentScope) {
  let active = null;

  function cancel() {
    active?.controller.abort();
    active = null;
  }

  function begin() {
    cancel();
    const controller = new AbortController();
    const scope = currentScope();
    const request = {
      controller,
      signal: controller.signal,
      scope,
      isLatest: () => active === request && !controller.signal.aborted,
      isCurrent: () => active === request && !controller.signal.aborted && currentScope() === scope
    };
    active = request;
    return request;
  }

  return { begin, cancel };
}
