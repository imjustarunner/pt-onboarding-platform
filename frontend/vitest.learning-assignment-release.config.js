import base from './vitest.meeting-pdf-timezone-release.config.js';
export default {...base,test:{...base.test,include:["src/components/training/__tests__/DocumentLearning.test.js", "src/views/__tests__/MyLearning.test.js"]}};
