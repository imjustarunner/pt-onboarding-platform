import access from './vitest.conversa-resource-access.config.js';
import attachments from './vitest.conversa-attachments.config.js';
import emailWork from './vitest.conversa-email-work.config.js';
import tenantContext from './vitest.conversa-tenant-context.config.js';

export default {
  ...access,
  test: {
    environment: 'node', env: { SKIP_DB_CONNECT: '1' },
    restoreMocks: true, fileParallelism: false, maxWorkers: 1,
    include: [...new Set([access, attachments, emailWork, tenantContext].flatMap(config => config.test.include))]
  }
};
