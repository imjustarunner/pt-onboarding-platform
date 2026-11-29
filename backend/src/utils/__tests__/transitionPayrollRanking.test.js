import { expect,it } from 'vitest';
import { rankPayrollProviders,applyPayrollTransitionRanking } from '../transitionPayrollRanking.js';
import { emptyTransitionState } from '../../content/transitionWeek.js';
const providers=Array.from({length:8},(_,i)=>({id:i+1,name:`Provider ${i+1}`}));
const summary=(id,direct,total=direct)=>({user_id:id,direct_hours:direct,total_hours:total,tier_credits_current:direct,total_units:direct});
const data=people=>({people,payroll:{periods:[{id:3},{id:2},{id:1}],description:'Three fictional payroll periods'}});
it('ranks only providers with payroll activity, keeps decimals and batches five at a time',()=>{
 const rows=rankPayrollProviders(providers,[summary(1,10),summary(1,2.25),summary(2,1.5),summary(3,0,2),summary(4,9),summary(5,3),summary(6,4),summary(7,20),summary(99,1)],[]);
 expect(rows.map(r=>r.providerId)).toEqual([3,2,5,6,4,1,7]);expect(rows.map(r=>r.cohort)).toEqual([1,1,1,1,1,2,2]);
 expect(rows.find(r=>r.providerId===1).directCreditHours).toBe(12.25);
 expect(rows.find(r=>r.providerId===1).periodsWithActivity).toBe(2);
});
it('includes a provider with source service activity and no calculated credits without inventing hours',()=>{
 const rows=rankPayrollProviders(providers,[],[{user_id:3,service_entries:2}]);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({providerId:3,directCreditHours:0,totalCreditHours:0,serviceEntries:2});
});
it('uses total credits/hours then service entries and stable ID to break ties',()=>{
 const rows=rankPayrollProviders(providers,[summary(1,2,4),summary(2,2,3),summary(3,2,3),summary(4,2,3)],[{user_id:2,service_entries:9}]);
 expect(rows.map(r=>r.providerId)).toEqual([3,4,2,1]);
});
it('archives the rejected old group order without reassigning completed work to new people',()=>{
 const state=emptyTransitionState();state.ranking={rows:[{providerId:99,cohort:1}]};state.cohorts={1:{observed:{at:'old'}}};state.workspace.groups={1:{checks:{meeting:{done:true}}}};state.workspace.people={1:{ownerUserId:99}};state.workspace.clients={'1:41':{note:'Retain'}};
 const next=applyPayrollTransitionRanking(state,data(rankPayrollProviders(providers,[summary(1,2)],[])));
 expect(next.ranking.rows[0].providerId).toBe(1);expect(next.workspace.groups).toEqual({});expect(next.cohorts).toEqual({});
 expect(next.rankingHistory[0].ranking).toEqual(state.ranking);expect(next.rankingHistory[0].cohorts).toEqual(state.cohorts);
 expect(next.workspace.people).toEqual(state.workspace.people);expect(next.workspace.clients).toEqual(state.workspace.clients);
 expect(state.ranking.rows[0].providerId).toBe(99);
});
it('retains acceptance for unchanged provider groups and archives it when payroll order changes',()=>{
 const first=applyPayrollTransitionRanking(emptyTransitionState(),data(rankPayrollProviders(providers,[summary(1,1),summary(2,2)],[])));
 first.cohorts={1:{clinical_ready:{evidence:'Checked'}}};first.workspace.groups={1:{note:'Keep'}};
 const same=applyPayrollTransitionRanking(first,data(rankPayrollProviders(providers,[summary(1,3),summary(2,4)],[])));
 expect(same.cohorts).toEqual(first.cohorts);expect(same.rankingHistory).toHaveLength(0);
 const changed=applyPayrollTransitionRanking(first,data(rankPayrollProviders(providers,[summary(2,1),summary(1,2)],[])));
 expect(changed.cohorts).toEqual({});expect(changed.rankingHistory).toHaveLength(1);expect(changed.ranking.key).not.toBe(first.ranking.key);
});
it('adds closeout staff to Group 8 without shifting the existing 37 payroll providers or inventing activity',()=>{
 const roster=Array.from({length:37},(_,i)=>({id:i+1,name:`Provider ${i+1}`}));
 const summaries=roster.map(p=>summary(p.id,p.id));
 const members=[{id:91,name:'Megan Geil-Crader'},{id:92,name:'Rachel Finch'}];
 const original=rankPayrollProviders(roster,summaries,[]);
 const rows=rankPayrollProviders(roster,summaries,[],{groupEightMembers:members});
 expect(rows.slice(0,37)).toEqual(original);
 expect(rows.filter(p=>p.cohort===8).map(p=>p.id)).toEqual([36,37,91,92]);
 expect(rows.slice(37)).toEqual(members.map((p,i)=>expect.objectContaining({...p,cohort:8,rank:38+i,groupAssignment:'explicit',directCreditHours:0,totalCreditHours:0,serviceEntries:0})));
});
it('includes each explicitly assigned member once and preserves their actual payroll totals',()=>{
 const megan={id:91,name:'Megan Geil-Crader'};
 const rows=rankPayrollProviders([...providers,megan],[summary(1,2),summary(91,3.25,4)],[],{groupEightMembers:[megan,megan]});
 expect(rows.filter(p=>p.id===91)).toHaveLength(1);expect(rows.find(p=>p.id===91)).toMatchObject({cohort:8,directCreditHours:3.25,totalCreditHours:4});
});
it('preserves Groups 1–7 acceptance when only Group 8 membership expands and archives its prior evidence',()=>{
 const roster=Array.from({length:37},(_,i)=>({id:i+1,name:`Provider ${i+1}`}));
 const summaries=roster.map(p=>summary(p.id,p.id));
 const oldRows=rankPayrollProviders(roster,summaries,[]);
 const first=applyPayrollTransitionRanking(emptyTransitionState(),data(oldRows));
 first.workspace.groups={1:{note:'Keep Group 1'},7:{checks:{training:{done:true}}},8:{checks:{training:{done:true}}}};
 first.cohorts={7:{clinical_ready:{evidence:'Verified'}},8:{clinical_ready:{evidence:'Old membership'}}};
 first.workspace.people={36:{note:'Individual work'}};first.workspace.clients={'36:41':{note:'Chart work'}};
 const rows=rankPayrollProviders(roster,summaries,[],{groupEightMembers:[{id:91,name:'Megan'},{id:92,name:'Rachel'}]});
 const next=applyPayrollTransitionRanking(first,data(rows));
 expect(next.workspace.groups).toEqual({1:first.workspace.groups[1],7:first.workspace.groups[7]});
 expect(next.cohorts).toEqual({7:first.cohorts[7]});expect(next.rankingHistory[0].groups[8]).toEqual(first.workspace.groups[8]);
 expect(next.workspace.people).toEqual(first.workspace.people);expect(next.workspace.clients).toEqual(first.workspace.clients);
 expect(next.ranking.key).not.toBe(first.ranking.key);
 const unchanged=applyPayrollTransitionRanking(next,data(rows));expect(unchanged.rankingHistory).toHaveLength(1);
});
it('changes the ranking key when the same people are assigned to a different group',()=>{
 const first=applyPayrollTransitionRanking(emptyTransitionState(),data([{providerId:1,cohort:1}]));
 const next=applyPayrollTransitionRanking(first,data([{providerId:1,cohort:8}]));
 expect(next.ranking.key).not.toBe(first.ranking.key);
});
