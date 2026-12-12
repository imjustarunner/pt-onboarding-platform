import base from './vitest.diagnosis-editor.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
  'src/services/__tests__/clientClinicalRecordsImport.test.js',
  'src/controllers/__tests__/claimMdNotesToSign.test.js',
  'src/services/__tests__/aqc29Queue.mysql.test.js'
]}};
