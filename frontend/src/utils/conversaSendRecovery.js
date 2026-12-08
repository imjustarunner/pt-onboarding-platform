// Composer-owned status, separate from timeline/read errors. No message content
// is persisted here and no network event automatically dispatches a message.
export function beforeConversaDispatch(online = globalThis.navigator?.onLine) {
  return online === false ? { kind: 'not_sent', message: 'Not sent — you are offline. Your message is still in the composer. Reconnect and choose Retry.' } : null;
}

export function conversaDispatchFailure(error, { dispatched = true, accepted = false } = {}) {
  if (accepted) return { kind: 'recorded', message: 'Submission recorded. Refresh the conversation to see its status; do not send it again.' };
  if (!dispatched) return { kind: 'not_sent', message: 'Not sent — the send could not start. Your message is preserved. Review the error and choose Retry.' };
  // An HTTP status or browser network state alone cannot prove that a POST
  // never committed. Native sends do not yet have a durable submission fence.
  return { kind: 'review', message: 'Send not confirmed. Your message is preserved. Check the conversation or scheduled messages before sending again.' };
}

export function canRetryConversaSend(status) { return status?.kind === 'not_sent'; }

// A separate map lets an acknowledged failure survive reader polling and
// switching. Its owner must be the immutable, authorized composer scope.
export function createConversaSendRecovery() {
  const states = new Map();
  return {
    get: key => key ? states.get(key) || null : null,
    set(key, state) { if (key) { if (state) states.set(key, state); else states.delete(key); } },
    clear() { states.clear(); }
  };
}

export function blocksConversaSend(status) { return ['sending','review','recorded'].includes(status?.kind); }
