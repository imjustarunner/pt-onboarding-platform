import prior from './vitest.conversa-candidate.config.mjs';
import work from './vitest.conversa-package04.config.mjs';
import unread from './vitest.conversa-package05.config.mjs';
import compatibility from './vitest.conversa-package04-compatibility.config.mjs';
export default {...prior,test:{...prior.test,include:[...new Set([
  ...[prior,work,unread,compatibility].flatMap(config=>config.test.include),
  'src/components/messages/__tests__/HubSmsComposer.test.js',
  'src/mobile/__tests__/MobileMessages.test.js',
  'src/components/events/__tests__/EventConversation.test.js',
  'src/components/school/redesign/__tests__/SchoolPortalMessagesPanel.attachments.test.js',
  'src/router/__tests__/organizationSelection.release.test.js',
  'src/components/messages/__tests__/MessagesHubShell.draftIsolation.test.js',
  'src/components/messages/__tests__/MessagesWorkspace.draftIsolation.test.js',
  'src/components/messages/__tests__/MessageThread.draftIsolation.test.js'
])]}};
