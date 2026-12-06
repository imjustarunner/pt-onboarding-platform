export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',restoreMocks:true,include:[
  'src/services/__tests__/clinicalSmsDirectory.browse.test.js',
  'src/services/mobile/__tests__/conversa.routes.test.js'
 ]}
};
