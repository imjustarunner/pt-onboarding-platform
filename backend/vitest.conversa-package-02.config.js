import candidate from './vitest.conversa-candidate.config.js';
import pulse from './vitest.conversa-pulse.config.js';
import related from './vitest.four-handoff-release.config.js';

export default {
  ...related,
  test: {
    ...related.test,
    include: [...new Set([
      ...candidate.test.include, ...pulse.test.include, ...related.test.include,
      'src/controllers/__tests__/unifiedInbox*.test.js',
      'src/services/__tests__/messagesHub*.test.js',
      'src/services/mobile/__tests__/{chat.preview,conversa.mysql}.test.js'
    ])]
  }
};
