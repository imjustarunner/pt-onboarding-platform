import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  // These component tests inspect public URL markup and behavior, not media
  // delivery. Keep public image URLs intact without copying the media library.
  plugins: [vue({ template: { transformAssetUrls: false } })],
  test: {
    environment: 'jsdom', globals: true, setupFiles: ['./src/test/setup.js'],
    include: [
      'src/views/public/__tests__/SchoolCareBridgeWebsite.test.js',
      'src/views/public/__tests__/NluPublicWebsite.test.js',
      'src/views/public/__tests__/PtcoPublicWebsite.test.js',
      'src/utils/__tests__/publicDomainRouting.test.js',
      'src/components/public/__tests__/PublicWebsiteContactForm.test.js'
    ]
  }
});
