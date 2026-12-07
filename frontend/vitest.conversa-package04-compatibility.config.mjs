import reader from './vitest.conversa-reader.config.mjs';
export default { ...reader, test: { ...reader.test, include: [
  'src/components/unifiedInbox/__tests__/UnifiedConversationThread.test.js',
  'src/components/unifiedInbox/__tests__/UnifiedContextPanel.ticketWork.test.js',
  'src/components/unifiedInbox/__tests__/GroupEmailWorkflow.test.js',
  'src/components/unifiedInbox/__tests__/UnifiedInboxShell.test.js'
] } };
