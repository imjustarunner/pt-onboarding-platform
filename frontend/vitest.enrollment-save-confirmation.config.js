import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname, plugins: [vue()],
  test: { environment: 'jsdom', restoreMocks: true, include: [
    'src/utils/__tests__/legacyGuardianHttpRedirect.test.js',
    'src/views/admin/__tests__/UnfinishedDigitalFormsView.test.js',
    'src/views/admin/__tests__/SavedEnrollmentAcceptance.test.js',
    'src/views/__tests__/PublicIntakePacketContinue.test.js',
    'src/views/__tests__/PublicIntakeInsuranceContinue.test.js',
    'src/components/public-intake/__tests__/InsurancePaymentEnrollment.test.js',
    'src/components/billing/__tests__/InsurancePolicyFields.test.js',
    'src/components/billing/__tests__/InsurancePolicyFields.payers.test.js',
    'src/components/guardian/__tests__/FamilyPortalHandoff.test.js',
    'src/views/__tests__/PublicIntakeLegalLocale.test.js',
    'src/views/__tests__/PublicIntakeSchoolChildren.test.js',
    'src/views/__tests__/PublicIntakeProviderSelection.test.js',
    'src/views/__tests__/PublicIntakeGuardianResume.test.js',
    'src/components/public/__tests__/PacketSectionConsentFlow.test.js',
    'src/components/public/__tests__/SharedSchoolSigning.test.js',
    'src/components/public/__tests__/SmartDisclosureFlow.test.js',
    'src/utils/__tests__/intakeProgressWriter.test.js'
  ] }
});
