const MAX_EPOCH = 18446744073709551615n;
export function validReadEpoch(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (!/^\d+$/.test(String(value)) || typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  const epoch = BigInt(value);
  return epoch <= MAX_EPOCH ? epoch.toString() : null;
}
export function responseReadEpoch(response) {
  return validReadEpoch(response?.data?.readEpoch ?? response?.headers?.['x-conversa-read-epoch']);
}
// A multi-request subject open acknowledges against its oldest body snapshot.
// Manual Mark unread between batches must invalidate the whole older open.
export function earliestReadEpoch(values) {
  if (!values.length) return null;
  const epochs = values.map(validReadEpoch);
  if (epochs.some(value => value == null)) return null;
  return epochs.reduce((oldest, value) => BigInt(value) < BigInt(oldest) ? value : oldest);
}

/** A bounded receipt derived only from the body that this reader rendered.
 * Explicit zero ticket/native positions prevent a missing projected message
 * from being interpreted by the server as an unbounded Mark read action. */
export function conversationBodyReadReceipt(data) {
  const observedReadEpoch = validReadEpoch(data?.readEpoch);
  if (observedReadEpoch == null || !Array.isArray(data?.messages)) return null;
  const visible = data.messages.filter(message => !['cancelled', 'preparing'].includes(String(message?.send_status || '').toLowerCase()));
  const maxId = values => Math.max(0, ...values.filter(value => /^\d+$/.test(String(value ?? '')))
    .map(Number).filter(value => Number.isSafeInteger(value) && value > 0));
  const messageId = maxId(visible.map(message => message.id));
  const ticketMessageId = maxId(visible.map(message => message.support_ticket_message_id));
  const smsMessageLogId = data?.conversation?.channel === 'sms'
    ? maxId(visible.filter(message => message.direction === 'inbound' && !message.is_internal_note)
      .map(message => /^sms-log-(\d+)$/.exec(String(message.id || ''))?.[1])) : 0;
  if (!messageId && !ticketMessageId && !smsMessageLogId) return null;
  return { markRead: true, observedReadEpoch, messageId, ticketMessageId,
    ...(smsMessageLogId ? { smsMessageLogId } : {}) };
}
