import base from './vitest.family-communications.config.js';
export default { ...base, test: { ...base.test,
  include: [...base.test.include, 'src/services/__tests__/familyCommunicationsRelease.mysql.test.js'],
  hookTimeout: 30000, testTimeout: 30000
} };
