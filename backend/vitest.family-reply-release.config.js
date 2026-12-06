import base from './vitest.four-handoff-release.config.js';
export default {...base,test:{...base.test,include:[
 'src/services/__tests__/familyNotificationReplyRouting.test.js',
 'src/services/__tests__/familyNotificationReplyRelease*.test.js',
 'src/services/__tests__/schoolSessionReplies.mysql.test.js',
 'src/services/__tests__/messaging.senderReclassification.test.js',
 'src/services/__tests__/messaging.inboundHtml.test.js',
 'src/services/__tests__/messaging.personalThreadPolicy.test.js',
 'src/services/__tests__/privateMailboxAccess.test.js',
 'src/services/__tests__/messaging.conversationModel.test.js'
]}};
