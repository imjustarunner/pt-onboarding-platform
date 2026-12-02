import { expect, it, vi } from 'vitest';
vi.mock('../messagingJobLock.service.js', () => ({withMessagingJobLock:vi.fn()}));
import { affiliatedSchoolEmailRecipients, ensureAffiliatedSchoolEmailPosting } from '../affiliatedSchoolEmail.service.js';

const userId=41, agencyId=2;
const identity={agency_id:agencyId,identity_key:`personal_${userId}`,from_email:'work@itsco.health'};
const user={role:'provider',status:'ACTIVE',is_active:1,agency_active:1,membership_active:1,
  organization_type:'agency',slug:'itsco',login_is_group_email:1};
const school={id:85,name:'Test school',email:'school@itsco.health',affiliated:1};
const list=(rows=[school],account=user)=>({execute:vi.fn(async sql=>sql.includes('FROM users u')?[[account]]:
  sql.includes('SELECT school.id')?[rows]:[{insertId:1}])});
const workspace=(member, policy='ALL_MEMBERS_CAN_POST')=>({getGroupPostingPolicy:vi.fn(async()=>policy),getClient:vi.fn(async()=>({members:{hasMember:vi.fn(async()=>({data:{isMember:member}}))}})),
  getGroup:vi.fn(async({groupEmail})=>({email:groupEmail})),addGroupMember:vi.fn(async()=>({id:'nested-group'}))});

it('offers only currently affiliated school groups for a password-login work account', async () => {
 const db=list([school,{...school,id:86,affiliated:0},{...school,id:87,email:'external@example.test'}]);
 expect(await affiliatedSchoolEmailRecipients({agencyId,userId},db)).toEqual([{id:85,name:school.name,email:school.email}]);
 expect(await affiliatedSchoolEmailRecipients({agencyId,userId},list([school],{...user,login_is_group_email:0}))).toEqual([]);
});

it('provisions verified work-group posting without subscribing it to school mail',async()=>{
 const db=list(), directory=workspace(false);
 await ensureAffiliatedSchoolEmailPosting({identity,userId,recipients:[school.email]},{db,directory});
 expect(directory.addGroupMember).toHaveBeenCalledOnce();
 expect(directory.addGroupMember.mock.calls[0][0]).toMatchObject({memberEmail:identity.from_email,groupEmail:school.email,
   memberType:'GROUP',role:'MEMBER',deliverySettings:'NONE'});
 expect(db.execute.mock.calls.at(-1)[0]).toContain('NULL');
});

it('uses the existing work group sender when the school already permits posting',async()=>{
 const directory=workspace(false,'ANYONE_CAN_POST');
 await ensureAffiliatedSchoolEmailPosting({identity,userId,recipients:[school.email]},{db:list(),directory});
 expect(directory.addGroupMember).not.toHaveBeenCalled();
});

it('preserves existing membership and rejects an unaffiliated school before a directory mutation',async()=>{
 const directory=workspace(true);
 await ensureAffiliatedSchoolEmailPosting({identity,userId,recipients:[school.email]},{db:list(),directory});
 await expect(ensureAffiliatedSchoolEmailPosting({identity,userId,recipients:[school.email]},
   {db:list([{...school,affiliated:0}]),directory})).rejects.toHaveProperty('status',403);
 expect(directory.addGroupMember).not.toHaveBeenCalled();
});
