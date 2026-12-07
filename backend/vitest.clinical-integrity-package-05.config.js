import previous from './vitest.clinical-integrity-package-04.config.js';
export default { ...previous, test: { ...previous.test, include: [...new Set([...previous.test.include,
  'src/controllers/__tests__/chartDocumentExtraction.test.js', 'src/services/__tests__/clientPaperChartArtifacts.test.js',
  'src/services/__tests__/chartDocumentOcr.test.js', 'src/models/__tests__/chartDocumentOcr.mysql.test.js'
])] } };
