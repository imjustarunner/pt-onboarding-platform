import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}},test:{environment:'jsdom',include:[
 'src/components/admin/clientChart/__tests__/*.test.js',
 'src/components/clientExchange/__tests__/ClientExchangePanel.test.js',
 'src/components/clientExchange/__tests__/InternalReferralModal.test.js','src/components/clientExchange/__tests__/QuickPostClientToExchange.test.js',
 'src/components/__tests__/AccountSecurityNotice.holds.test.js','src/components/__tests__/WorkspacePolling.sessionRecovery.test.js',
 'src/composables/__tests__/useClientCreationDrafts.test.js',
 'src/utils/__tests__/queueAttention.test.js','src/utils/__tests__/clientInitials.test.js'
]}});
