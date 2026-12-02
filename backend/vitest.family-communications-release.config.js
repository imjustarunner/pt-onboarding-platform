import base from './vitest.family-communications.config.js';
export default { ...base, test: { ...base.test,
  include: [...base.test.include, 'src/services/__tests__/familyCommunicationsRelease.mysql.test.js',
    'src/services/__tests__/guardianAccess.sharedMessages.test.js',
    'src/controllers/__tests__/chat.secureSubjects.mysql.test.js',
    'src/routes/__tests__/publicPortalTransitionTexts.test.js'],
  hookTimeout: 30000, testTimeout: 30000
} };
