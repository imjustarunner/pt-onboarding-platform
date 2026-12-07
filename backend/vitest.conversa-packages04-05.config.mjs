import prior from './vitest.conversa-candidate.config.js';
import work from './vitest.conversa-package04.config.mjs';
import routing from './vitest.conversa-routing.config.js';
import unread from './vitest.conversa-package05.config.js';
import receipts from './vitest.conversa-read-archive.config.js';
export default {
  root:new URL('.',import.meta.url).pathname,
  resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
  test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},restoreMocks:true,fileParallelism:false,maxWorkers:1,
    include:[...new Set([prior,work,routing,unread,receipts].flatMap(config=>config.test.include))]}
};
