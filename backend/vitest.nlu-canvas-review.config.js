import base from './vitest.nlu-rollout.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,'src/services/__tests__/teachingCanvasAuthorization.test.js']}};
