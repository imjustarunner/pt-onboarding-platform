import {afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({create:vi.fn(async input=>({...input,id:70}))}));
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../../models/Notification.model.js',()=>({default:{create:m.create}}));
vi.mock('../vonage.service.js',()=>({default:{}}));
import Dispatcher from '../notificationDispatcher.service.js';
afterEach(()=>vi.restoreAllMocks());
it('keeps an in-app-only calendar notice from dispatching an extra text',async()=>{
 const sms=vi.spyOn(Dispatcher,'dispatchForNotification').mockResolvedValue({dispatched:true});const push=vi.spyOn(Dispatcher,'dispatchPushForNotification').mockResolvedValue({});
 await Dispatcher.createNotificationAndDispatch({type:'team_meeting_scheduled',userId:11,agencyId:2},{context:{inAppOnly:true}});
 expect(m.create).toHaveBeenCalled();expect(sms).not.toHaveBeenCalled();expect(push).toHaveBeenCalled();
});
it('preserves existing SMS dispatch for notifications without the in-app-only setting',async()=>{
 const sms=vi.spyOn(Dispatcher,'dispatchForNotification').mockResolvedValue({dispatched:true});vi.spyOn(Dispatcher,'dispatchPushForNotification').mockResolvedValue({});
 await Dispatcher.createNotificationAndDispatch({type:'team_meeting_scheduled',userId:11,agencyId:2});expect(sms).toHaveBeenCalled();
});
