import { beforeEach, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({ready:vi.fn(),access:vi.fn(),shared:vi.fn(),owner:vi.fn()}));
vi.mock('../agencyAccessProfiles.service.js',()=>({accessProfileSchemaReady:mocks.ready,readAgencyAccess:mocks.access}));
vi.mock('../sharedSupportEmailAccess.service.js',()=>({canWorkSharedPlatformSupportTicket:mocks.shared,sharedPlatformSupportSenderIds:vi.fn()}));
vi.mock('../../utils/independentPracticeOwner.js',()=>({isIndependentPracticeOwner:mocks.owner}));
vi.mock('../../config/database.js',()=>({default:{}}));
import { listEligibleTicketAssignees } from '../ticketAssignment.service.js';
import { supportTicketReplyRole } from '../supportTicketEmail.service.js';
const ticket={id:1041,agency_id:2,source_channel:'email'},db={};
beforeEach(()=>{vi.clearAllMocks();mocks.ready.mockResolvedValue(true);mocks.shared.mockResolvedValue(false);mocks.owner.mockResolvedValue(false);});
it.each(['admin','support'])('honors a current company %s role for a global provider',async role=>{
 mocks.access.mockResolvedValue({role});
 const actor={id:5,role:'provider'};
 expect(await supportTicketReplyRole(actor,ticket,db)).toBe(role);
 expect(mocks.access).toHaveBeenCalledWith(5,2,db);
 expect(actor.role).toBe('provider');
});
it('enforces a company downgrade of an old global admin',async()=>{
 mocks.access.mockResolvedValue({role:'provider'});
 expect(await supportTicketReplyRole({id:5,role:'admin'},ticket,db)).toBe('provider');
});
it('rejects revoked access and checks the ticket company on every request',async()=>{
 mocks.access.mockImplementation(async(_id,agencyId)=>agencyId===2?{role:'admin'}:null);
 expect(await supportTicketReplyRole({id:5,role:'provider'},ticket,db)).toBe('admin');
 expect(await supportTicketReplyRole({id:5,role:'admin'},{...ticket,agency_id:6},db)).toBeNull();
 mocks.access.mockResolvedValue(null);
 expect(await supportTicketReplyRole({id:5,role:'admin'},ticket,db)).toBeNull();
});
it('keeps verified global superadmin and explicit shared support grants',async()=>{
 expect(await supportTicketReplyRole({id:5,role:'super_admin'},ticket,db)).toBe('super_admin');
 mocks.shared.mockResolvedValue(true);
 expect(await supportTicketReplyRole({id:5,role:'provider'},ticket,db)).toBe('support');
});

it('lists company admins and support as assignees and excludes revoked or downgraded global admins',async()=>{
 const db={execute:vi.fn(async()=>[[{id:5,role:'provider',is_active:1,membership_active:1},{id:6,role:'admin',is_active:1,membership_active:1},{id:7,role:'support',is_active:1,membership_active:1}]])};
 mocks.access.mockImplementation(async id=>id===5?{role:'admin'}:id===6?{role:'provider'}:null);
 expect((await listEligibleTicketAssignees(2,db)).map(row=>[row.id,row.role])).toEqual([[5,'admin']]);
});
