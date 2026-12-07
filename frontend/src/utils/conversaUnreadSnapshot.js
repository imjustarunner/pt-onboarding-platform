export function completeUnreadSnapshot(value) {
  if (value?.version !== 1 || value?.scope !== 'all_authorized_organizations'
    || value?.unit !== 'unread_conversations' || value?.status !== 'complete'
    || !Number.isSafeInteger(value.unread) || value.unread < 0) return null;
  const channels = value.unreadByChannel;
  if (!channels || typeof channels !== 'object' || Array.isArray(channels)
    || Object.values(channels).some(count => !Number.isSafeInteger(count) || count < 0)
    || Object.values(channels).reduce((sum, count) => sum + count, 0) !== value.unread) return null;
  return { unread: value.unread, unreadByChannel: { ...channels }, observedAt: value.observedAt || null };
}

export function unreadBadgePresentation({ count, status, known }) {
  if (status === 'unavailable' || status === 'stale' || status === 'partial') return {
    text: known ? `${count}?` : '?',
    title: known
      ? `Unread count is not current. Last confirmed: ${count} unread conversations across your authorized organizations.`
      : 'Unread count is unavailable. Open Messages and refresh to try again.'
  };
  if (!known) return { text: '', title: 'Loading unread conversations across your authorized organizations.' };
  return { text: count > 0 ? String(count) : '', title: `${count} unread conversations across your authorized organizations.` };
}
