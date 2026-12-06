import school from './vitest.school-family-replies.config.js';
import staff from './vitest.staff-meetings.config.js';
import chart from './vitest.client-chart-care.config.js';
import nlu from './vitest.nlu-parent-experience.config.js';
export default {...school,test:{...school.test,fileParallelism:false,maxWorkers:2,
 include:[...new Set([school,staff,chart,nlu].flatMap(config=>config.test.include))]
}};
