import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue({ template: { transformAssetUrls: { includeAbsolute: false } } })],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: { environment: 'jsdom', maxWorkers: 2, setupFiles: ['./src/test/setup.js'], include: [
    'src/components/dashboard/__tests__/DashboardWork.test.js',
    'src/components/dashboard/__tests__/OverviewTodaySchedule.test.js',
    'src/components/dashboard/__tests__/OverviewEventsCard.training.test.js',
    'src/components/dashboard/__tests__/AuricwellBillingSummary.test.js',
    'src/components/tasks/__tests__/Outlign*.test.js',
    'src/components/tasks/__tests__/TasksNotesQueue.test.js',
    'src/components/clinical/__tests__/NoteAidWorkQueuePanel.review.test.js',
    'src/composables/__tests__/useNoteAidWorkQueue.test.js',
    'src/composables/__tests__/useDashboardNavigation.test.js',
    'src/composables/__tests__/useDashboardRailOrder.test.js',
    'src/navigation/__tests__/outlignNavigation.test.js',
    'src/views/__tests__/DashboardAccountNavigation.test.js',
    'src/views/__tests__/DashboardScheduleStartup.test.js',
    'src/auricwell/__tests__/Workspace.test.js',
    'src/auricwell/__tests__/PracticeOverview.test.js',
    'src/mobile/__tests__/MobileMyWork.test.js',
    'src/mobile/__tests__/MobileTaskRow.test.js',
    'src/mobile/__tests__/MobileSurfaceVisibility.test.js'
  ] }
});
