import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  resolve: { alias: {'@': new URL('./src', import.meta.url).pathname} },
  test: { environment:'jsdom', setupFiles:['./src/test/setup.js'], restoreMocks:true, include:[
    'src/components/admin/__tests__/ClientNameDuplicatesPanel*.test.js',
    'src/components/clientExchange/__tests__/PostListingModal*.test.js',
    'src/components/guardian/__tests__/FamilyContactReferrals.test.js',
    'src/views/__tests__/PublicIntake{Followup,TutoringScope,CaptchaLifecycle,FinalizePending}.test.js',
    'src/components/public-intake/__tests__/EnrollmentPortalAccess.test.js',
    'src/navigation/__tests__/tutoringEnrollmentPolicy.test.js',
    'src/views/public/__tests__/{NluPublicWebsite,PublicAgencyEnrollment,PublicCareEntry}.test.js',
    'src/components/learning/__tests__/LearningEnrollment.test.js'
  ] }
});
