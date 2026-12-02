import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({access:vi.fn(),sessions:vi.fn(),tasks:vi.fn()}));
vi.mock('../../services/clientRecordAccess.service.js',()=>({resolveClientRecordAccess:m.access}));
vi.mock('../../services/clientServiceEnrollment.service.js',()=>({clientAgencyMembership:vi.fn(async(id,agencyId)=>agencyId===2)}));
vi.mock('../../services/clientSessionSnapshot.service.js',()=>({clientSessionSnapshots:m.sessions}));
vi.mock('../../services/clientUnreadFamilyMessages.service.js',()=>({clientUnreadFamilyCounts:vi.fn(async()=>new Map()),clientUnreadCorrespondenceCounts:vi.fn(async()=>({counts:new Map()}))}));
vi.mock('../../models/Task.model.js',()=>({default:{findByUser:m.tasks}}));
import {clientUnreadFamilyCounts,clientUnreadCorrespondenceCounts} from '../../services/clientUnreadFamilyMessages.service.js';
beforeEach(()=>vi.clearAllMocks());
import {caseloadSessionDates,clientQuickViewTasks} from '../clientQuickView.controller.js';
function response(){const res={set:vi.fn(),json:vi.fn(),status:vi.fn()};res.set.mockReturnValue(res);res.status.mockReturnValue(res);return res;}
it('omits unauthorized charts before querying dates, and passes the agency to every access check',async()=>{
 m.access.mockImplementation(async({clientId})=>clientId===13?{ok:false,status:403,message:'denied'}:{ok:true});
 m.sessions.mockResolvedValue([]);const res=response(),next=vi.fn();
 await caseloadSessionDates({user:{id:9,role:'staff'},body:{agencyId:2,clientIds:[12,13]}},res,next);
 expect(m.sessions).toHaveBeenCalledWith(2,[12],undefined,undefined,null);expect(next).not.toHaveBeenCalled();
});
it('returns only open tasks that the actor can already view for the exact client and agency',async()=>{
 m.access.mockResolvedValue({ok:true});m.tasks.mockResolvedValue([
  {id:1,title:'Call client',status:'pending',metadata:{clientId:12,agencyId:2}},
  {id:2,title:'Other agency',status:'pending',metadata:{clientId:12,agencyId:3}},
  {id:3,title:'Done',status:'completed',metadata:{clientId:12,agencyId:2}},
  {id:4,title:'Other client',status:'pending',metadata:{clientId:13,agencyId:2}}]);
 const res=response();await clientQuickViewTasks({user:{id:9,role:'staff'},params:{id:'12'},query:{agencyId:'2'}},res,vi.fn());
 expect(m.tasks).toHaveBeenCalledWith(9,{});expect(res.json.mock.calls[0][0].tasks.map(t=>t.id)).toEqual([1]);
});

it('rejects a selected agency outside the authenticated scope before querying calendar dates',async()=>{
 const res=response(),next=vi.fn();
 await caseloadSessionDates({user:{id:9,role:'provider',scopedAgencyId:3},body:{agencyId:2,clientIds:[12]}},res,next);
 expect(res.json).toHaveBeenCalledWith({items:[]});
});

it('returns dates without waiting for either message-count source',async()=>{
 m.access.mockResolvedValue({ok:true});m.sessions.mockResolvedValue([{clientId:12,nextAt:'2026-12-10T12:00:00Z'}]);
 const res=response();await caseloadSessionDates({user:{id:9,role:'provider'},body:{agencyId:2,clientIds:[12],detail:'dates'}},res,vi.fn());
 expect(clientUnreadFamilyCounts).not.toHaveBeenCalled();expect(clientUnreadCorrespondenceCounts).not.toHaveBeenCalled();
 expect(res.json).toHaveBeenCalledWith({items:[{clientId:12,agencyId:2,nextAt:'2026-12-10T12:00:00Z'}]});
 expect(m.sessions).toHaveBeenCalledWith(2,[12],undefined,undefined,9);
});
it('reads message counts separately without repeating calendar aggregation',async()=>{
 m.access.mockResolvedValue({ok:true});const res=response();
 await caseloadSessionDates({user:{id:9,role:'support'},body:{agencyId:2,clientIds:[12],detail:'messages'}},res,vi.fn());
 expect(m.sessions).not.toHaveBeenCalled();expect(clientUnreadFamilyCounts).toHaveBeenCalledOnce();expect(clientUnreadCorrespondenceCounts).toHaveBeenCalledOnce();
 expect(res.json.mock.calls[0][0].items[0]).toMatchObject({clientId:12,unreadFamilyMessages:0,unreadCorrespondence:0});
});
it('checks charts concurrently within a fixed bound and preserves authorized input order',async()=>{
 let active=0,maximum=0,release;const gate=new Promise(resolve=>{release=resolve;});
 m.access.mockImplementation(async({clientId})=>{active++;maximum=Math.max(maximum,active);await gate;active--;return clientId===14?{ok:false,status:403}:{ok:true};});
 m.sessions.mockResolvedValue([]);const ids=Array.from({length:20},(_,i)=>i+10),res=response();
 const pending=caseloadSessionDates({user:{id:9,role:'support'},body:{agencyId:2,clientIds:ids,detail:'dates'}},res,vi.fn());
 await Promise.resolve();expect(maximum).toBe(6);release();await pending;
 expect(maximum).toBe(6);expect(m.access).toHaveBeenCalledTimes(20);
 expect(m.sessions).toHaveBeenCalledWith(2,ids.filter(id=>id!==14),undefined,undefined,null);
});
it('rejects invalid detail modes before reading any charts',async()=>{
 const res=response();await caseloadSessionDates({user:{id:9,role:'support'},body:{agencyId:2,clientIds:[12],detail:'anything'}},res,vi.fn());
 expect(res.status).toHaveBeenCalledWith(400);expect(m.access).not.toHaveBeenCalled();
});
