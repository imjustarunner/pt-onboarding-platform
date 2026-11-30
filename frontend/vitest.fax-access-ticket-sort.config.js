import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ root: new URL('.', import.meta.url).pathname, plugins: [vue()], test: {
  environment: 'jsdom', maxWorkers: 1, include: [
    'src/components/tickets/__tests__/TicketDeskView.test.js',
    'src/utils/__tests__/ticketQueueSort.test.js'
  ]
} });
