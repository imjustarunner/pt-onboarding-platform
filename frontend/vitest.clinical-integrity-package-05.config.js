import previous from './vitest.clinical-integrity-package-04.config.js';
export default { ...previous, test: { ...previous.test, include: [...new Set([...previous.test.include,
  'src/components/admin/__tests__/PhiDocumentsPanel.upload.test.js',
  'src/components/admin/clientChart/__tests__/ClientDocumentsGallery.test.js',
  'src/composables/__tests__/useMedicalRecordHistory.communications.test.js'
])] } };
