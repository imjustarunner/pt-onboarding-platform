/** Constrain the family notice controls independently of the recurring reminder policy. */
export function moveNoticeOptions(choice) {
  if (choice == null) return {};
  if (!['default', 'now', 'none'].includes(choice.timing)
      || !['default', 'email', 'sms', 'both'].includes(choice.channel)) {
    throw Object.assign(new Error('Choose a notification time and delivery channel.'), { status: 400 });
  }
  return { facts: { separateMoveNotice: choice.timing !== 'default' || choice.channel !== 'default', notificationMode: choice.timing === 'none' ? 'none' : 'send' },
    channels: choice.channel === 'default' ? null : choice.channel === 'both' ? ['email', 'sms'] : [choice.channel],
    sendImmediately: choice.timing === 'now' };
}
