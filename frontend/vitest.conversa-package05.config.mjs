import reader from './vitest.conversa-reader.config.mjs';
export default { ...reader, test: { ...reader.test, include: [
  ...reader.test.include,
  'src/store/__tests__/communicationsCounts.test.js',
  'src/utils/__tests__/notificationActions.test.js',
  'src/utils/__tests__/conversaUnreadSnapshot.test.js',
  'src/utils/__tests__/conversaUnreadEvents.test.js',
  'src/utils/__tests__/conversaMessageReceipt.test.js',
  'src/mobile/__tests__/MobileMessages.receipts.test.js',
  'src/components/guardian/__tests__/GuardianSecureConversations.test.js',
  'src/components/messages/__tests__/LegacyChatReaders.receipts.test.js'
] } };
