import { fileURLToPath } from 'node:url';
import config from '../../frontend/vitest.family-billing-assessments-release.config.js';

// Family portal components use the same source alias as the production build.
export default {
  ...config,
  resolve: {
    ...config.resolve,
    alias: {
      ...config.resolve?.alias,
      '@': fileURLToPath(new URL('../../frontend/src', import.meta.url)),
    },
  },
};
