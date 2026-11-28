import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ root: new URL('.', import.meta.url).pathname, plugins: [vue()], test: {
  environment: 'jsdom', include: [
    'src/components/clients/__tests__/FaxClientIntake.test.js',
    'src/components/communications/__tests__/AgencyFaxInbox.test.js',
    'src/views/admin/__tests__/ClientCreationFlow.test.js',
    'src/utils/__tests__/clientCreationOutcome.test.js',
    'src/utils/__tests__/faxWorkflowLinks.test.js'
  ]
} });
