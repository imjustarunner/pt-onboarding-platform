import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},test:{environment:'jsdom',setupFiles:['./src/test/setup.js'],restoreMocks:true,include:[
 'src/views/__tests__/PublicIntake{TutoringScope,OptionalLabels,FinalizePending,CaptchaLifecycle,InsuranceContinue,SchoolChildren,GuardianResume,CoGuardianInsurance}.test.js',
 'src/views/public/__tests__/{JoinEnrollmentExperience,PublicCareEntry,PublicAgencyEnrollment}.test.js',
 'src/components/{public-intake,learning,adaptive-intake,digital-form}/__tests__/{EnrollmentPortalAccess,InsurancePaymentEnrollment,LearningEnrollment,AdaptiveJoinLanding,IntakeQuestionOptional}.test.js',
 'src/utils/__tests__/{intakeProgressWriter,enrollmentCoverage,officeQuestionnaireRecommend}.test.js',
 'src/navigation/__tests__/tutoringEnrollmentPolicy.test.js'
]}});
