import {builtinModules} from 'node:module';
import school from './vitest.school-family-replies.config.js';
import staff from './vitest.staff-meetings.config.js';
import chart from './vitest.client-chart-care.config.js';
import nlu from './vitest.nlu-enrollment-retest.config.js';
export default {...school,resolve:{alias:[
 {find:'vitest',replacement:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname},
 ...builtinModules.filter(name=>!name.startsWith('node:')).map(name=>({find:name,replacement:`node:${name}`}))
]},test:{...school.test,fileParallelism:false,maxWorkers:2,hookTimeout:60000,
 include:[...new Set([...([school,staff,chart,nlu].flatMap(config=>config.test.include)), 'src/services/__tests__/noteContextFollowup.mysql.test.js'])]
}};
