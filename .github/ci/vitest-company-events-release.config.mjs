import events from '../../backend/vitest.events.config.js';
export default {...events,test:{...events.test,include:[...events.test.include,'src/controllers/__tests__/messaging.conversaTeamAccess.test.js']}};
