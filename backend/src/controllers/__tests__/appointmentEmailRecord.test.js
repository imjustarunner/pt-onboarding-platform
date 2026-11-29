import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({authorize:vi.fn(),list:vi.fn(),record:vi.fn(),participants:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:()=>()=>{}}));
vi.mock('../../services/appointmentStaffTools.service.js',()=>({default:{authorize:m.authorize}}));
vi.mock('../../services/appointmentReminder.service.js',()=>({processDueReminders:vi.fn(),ingestInboundReply:vi.fn(),listReminders:vi.fn(),listCommunications:m.list,scheduleRemindersForAppointment:vi.fn()}));
vi.mock('../../models/UserCommunication.model.js',()=>({default:{findById:m.record}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{listParticipants:m.participants}}));
import {getAppointmentEmailRecord} from '../bookingPolicies.controller.js';
beforeEach(()=>{vi.clearAllMocks();m.participants.mockResolvedValue([{clientId:8}]);m.authorize.mockResolvedValue({id:20,agencyId:2});m.list.mockResolvedValue([{channel:'email',metadata:{communicationId:30}}]);m.record.mockResolvedValue({id:30,agency_id:2,client_id:8,channel:'email',subject:'Saved subject',body:'<p>Saved branded email</p>'});});
async function read(){const res={set:vi.fn().mockReturnThis(),status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await getAppointmentEmailRecord({user:{id:7,role:'provider'},params:{id:20,communicationId:30}},res,next);return{res,next};}
it('returns the stored message after the same staff authorization used by the session timeline',async()=>{const{res,next}=await read();expect(next).not.toHaveBeenCalled();expect(m.authorize).toHaveBeenCalledWith({id:7,role:'provider'},20);expect(res.set).toHaveBeenCalledWith('Cache-Control','private, no-store');expect(res.json).toHaveBeenCalledWith(expect.objectContaining({subject:'Saved subject',html:'<p>Saved branded email</p>'}));});
it('does not read an email unlinked to that session',async()=>{m.list.mockResolvedValue([]);const{res}=await read();expect(res.status).toHaveBeenCalledWith(404);expect(m.record).not.toHaveBeenCalled();});
it('rejects a different agency receipt even when its ID appears in a log',async()=>{m.record.mockResolvedValue({agency_id:3,channel:'email',body:'Other practice'});const{res}=await read();expect(res.status).toHaveBeenCalledWith(404);expect(JSON.stringify(res.json.mock.calls)).not.toContain('Other practice');});
it('requires staff access before loading message contents',async()=>{m.authorize.mockRejectedValue(Object.assign(new Error('Not assigned'),{status:403}));const{next}=await read();expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(m.record).not.toHaveBeenCalled();});

it('does not expose a different client’s email through a stale or incorrect linkage',async()=>{m.participants.mockResolvedValue([{clientId:99}]);const{res}=await read();expect(res.status).toHaveBeenCalledWith(404);expect(JSON.stringify(res.json.mock.calls)).not.toContain('Saved branded email');});
