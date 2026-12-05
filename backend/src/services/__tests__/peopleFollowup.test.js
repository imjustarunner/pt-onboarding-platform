import {beforeEach,describe,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendNotificationEmail:vi.fn(),sendEmailFromIdentity:vi.fn()}));
import {peopleFollowup} from '../peopleFollowup.service.js';
const input={actorUserId:8,agencyId:2,userId:715};
let ctx,rows,events,conn,dependencies,service;
beforeEach(()=>{
  rows=new Map();events=[];
  ctx={facts:{userId:715,organization:'Example Practice',firstName:'Alex',jobTitle:'Provider',stageLabel:'Pre-hire in progress',rawStatus:'PREHIRE_OPEN',hiringStage:'hired',offerExists:true,agreementSigned:false,employmentBegun:false,employment:'not_started',outstanding:['Review agreement'],caseStatus:'open',revision:0,lastOutreachAt:null,lastResponseAt:null},
    agency:{id:2,name:'Example Practice'},to:'alex@example.test',routing:{senderIdentityId:10,peopleOperationsEmail:'po@example.test'},events:[],mail:[],caseRow:{}};
  conn={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,p=[])=>{
    if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
    if(sql.startsWith('INSERT INTO hiring_followup_drafts')){const [id,agency,user,actor,selection,facts,subject,body,required,generator]=p;rows.set(id,{id,agency_id:agency,candidate_user_id:user,created_by_user_id:actor,selection_json:selection,facts_hash:facts,subject,body,required_parts_json:required,generator,delivery_status:'draft'});return [{affectedRows:1}];}
    if(sql.startsWith('SELECT * FROM hiring_followup_drafts WHERE id=')){const row=rows.get(p[0]);return [[row].filter(row=>row && row.agency_id===p[1] && row.candidate_user_id===p[2])];}
    if(sql.startsWith('SELECT id FROM hiring_followup_drafts') || sql.startsWith('SELECT d.id FROM'))return [[...rows.values()].filter(row=>['sending','pending','review'].includes(row.delivery_status)).slice(0,1)];
    if(sql.includes('FROM hiring_followup_drafts d LEFT'))return [[...rows.values()]];
    if(sql.startsWith('UPDATE hiring_followup_drafts SET subject=')){Object.assign(rows.get(p[3]),{subject:p[0],body:p[1],selection_json:p[2]});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE hiring_followup_drafts SET delivery_status=')){const row=rows.get(p.at(-1));row.delivery_status=p[0];if(sql.includes('communication_id'))row.communication_id=p[1];else row.action_applied_at='2026-12-04';return [{affectedRows:1}];}
    if(sql.startsWith('INSERT INTO hiring_followup_events')){events.push({agency:p[0],user:p[1],actor:p[2],type:p[3],detail:JSON.parse(p[4])});return [{insertId:events.length}];}
    if(sql.startsWith('INSERT INTO tasks'))return [{insertId:92}];
    return [{affectedRows:1,insertId:1}];
  })};
  dependencies={db:{execute:conn.execute,getConnection:vi.fn(async()=>conn)},authorize:vi.fn(),writable:vi.fn(),context:vi.fn(async()=>structuredClone(ctx)),
    decision:vi.fn(async()=>({ok:true})),send:vi.fn(async()=>({id:'provider-accepted',communicationId:91})),now:()=>new Date('2026-12-04T18:00:00Z')};
  service=peopleFollowup(dependencies);
});
async function prepare(patch={}){return service.generate({...input,goal:'clarify',action:'checkin',tone:'firm',employment:'not_started',...patch});}
async function confirm(draft,patch={}){return service.confirm({...input,draftId:draft.id,reviewHash:draft.reviewHash,confirmed:true,...patch});}
describe('reviewed per-person follow-up workflow',()=>{
  it('loads real-context projections and stage-specific goals without sending',async()=>{
    const state=await service.load(input);expect(state.facts.stageLabel).toBe('Pre-hire in progress');expect(state.actionsByEmployment.not_started.some(item=>item.id==='withdraw')).toBe(true);expect(state.goals.map(item=>item.id)).toEqual(['retain','clarify','close']);expect(dependencies.send).not.toHaveBeenCalled();
  });
  it('saves drafts separately from sends with current actor attribution',async()=>{
    const draft=await prepare({direction:''});expect(rows.get(draft.id).created_by_user_id).toBe(8);expect(events[0]).toMatchObject({actor:8,type:'draft_created'});expect(dependencies.send).not.toHaveBeenCalled();
  });
  it('sends the reviewed content from this company’s People Operations sender exactly once',async()=>{
    const draft=await prepare();expect(await confirm(draft)).toMatchObject({status:'sent',communicationId:91});
    expect(dependencies.send).toHaveBeenCalledWith(expect.objectContaining({to:'alex@example.test',subject:draft.subject,text:draft.body,generatedByUserId:8,agencyId:2,userId:715,senderIdentityId:10,replyToOverride:'po@example.test',source:'manual'}));
    expect(await confirm(draft)).toMatchObject({replay:true,status:'sent'});expect(dependencies.send).toHaveBeenCalledOnce();
  });
  it('requires a reviewed decision reason for closing, preserves existing decision behavior and shares its transaction',async()=>{
    const draft=await prepare({action:'withdraw',goal:'close'});await expect(confirm(draft,{reviewedDecision:true})).rejects.toThrow('decision reason');
    const revised=await service.revise({...input,draftId:draft.id,subject:draft.subject,body:draft.body,reason:'Reviewed documented offer and communication history.'});
    await confirm(revised,{reviewedDecision:true});expect(dependencies.decision).toHaveBeenCalledWith(expect.objectContaining({actorUserId:8,candidateUserId:715,agencyId:2}),{connection:conn});
  });
  it('creates an employee separation review without sending a termination notice or changing access',async()=>{
    Object.assign(ctx.facts,{employmentBegun:true,employment:'started',agreementSigned:true,rawStatus:'ACTIVE_EMPLOYEE'});
    const draft=await prepare({action:'separation',employment:'started',goal:'close',reason:'Recorded outreach and work status reviewed.'});
    expect(await confirm(draft,{reviewedDecision:true})).toMatchObject({status:'review_only',reviewTaskId:92,emailSent:false});
    expect(dependencies.send).not.toHaveBeenCalled();expect(dependencies.decision).not.toHaveBeenCalled();
  });
  it('creates a deadline review task instead of automatic rescission',async()=>{
    const draft=await prepare({action:'response',deadline:'2026-12-11T00:00:00.000Z'});await confirm(draft);
    const task=conn.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO tasks'));
    expect(task[1]).toContain('Review follow-up response deadline');expect(task[1].join(' ')).toContain('No automatic employment decision');expect(dependencies.decision).not.toHaveBeenCalled();
  });
  it('requires explicit approval of any offered incentive or flexibility',async()=>{
    const draft=await prepare({goal:'retain',offer:'A later start date can be discussed.'});await expect(confirm(draft)).rejects.toThrow('authorized to offer');
    await confirm(draft,{offerApproved:true});expect(dependencies.send.mock.calls[0][0].text).toContain('A later start date');
  });
  it.each(['recipient','stage','reply','brand'])('rejects stale %s before any decision or send',async kind=>{
    const draft=await prepare();if(kind==='recipient')ctx.to='other@example.test';if(kind==='stage')ctx.facts.stageLabel='Onboarding';if(kind==='reply')ctx.facts.lastResponseAt='2026-12-04';if(kind==='brand')ctx.agency.name='Changed';
    await expect(confirm(draft)).rejects.toMatchObject({status:409});expect(dependencies.send).not.toHaveBeenCalled();expect(dependencies.decision).not.toHaveBeenCalled();
  });
  it('requires a fresh review after editing and retains locked factual statements',async()=>{
    const draft=await prepare();await expect(service.revise({...input,draftId:draft.id,subject:draft.subject,body:'Replacement with invented facts.'})).rejects.toThrow('Keep the recorded facts');
    await service.revise({...input,draftId:draft.id,subject:'Edited subject',body:draft.body});await expect(confirm(draft)).rejects.toMatchObject({status:409});
  });
  it('rechecks permissions on reads, draft creation and confirmation',async()=>{
    const draft=await prepare();dependencies.authorize.mockRejectedValue(Object.assign(Error('Denied'),{status:403}));
    for(const op of [()=>service.load(input),()=>prepare(),()=>confirm(draft)])await expect(op()).rejects.toMatchObject({status:403});expect(dependencies.send).not.toHaveBeenCalled();
  });
  it('cannot send a draft under a different person or company',async()=>{
    const draft=await prepare();await expect(service.confirm({...input,userId:716,draftId:draft.id,confirmed:true,reviewHash:draft.reviewHash})).rejects.toMatchObject({status:404});expect(dependencies.send).not.toHaveBeenCalled();
  });
  it('does not send if audit persistence fails',async()=>{
    const draft=await prepare();const original=conn.execute.getMockImplementation();conn.execute.mockImplementation((sql,p)=>sql.includes('INSERT INTO user_activity_log')?Promise.reject(Error('Audit unavailable')):original(sql,p));
    await expect(confirm(draft)).rejects.toThrow('Audit unavailable');expect(conn.rollback).toHaveBeenCalled();expect(dependencies.send).not.toHaveBeenCalled();
  });
  it('records a response and completes the previous review task without modifying signatures or task completions',async()=>{
    ctx.caseRow.review_task_id=88;
    expect(await service.logContact({...input,method:'email',outcome:'response',note:'Confirmed intention to continue.'})).toMatchObject({responsePaused:true});
    expect(events[0]).toMatchObject({actor:8,type:'contact',detail:{outcome:'response'}});
    expect(conn.execute.mock.calls.some(([sql])=>sql.includes('UPDATE tasks') && sql.includes("status='completed'"))).toBe(true);
    expect(conn.execute.mock.calls.some(([sql])=>/DELETE FROM|UPDATE signed|UPDATE users/.test(sql))).toBe(false);
  });
  it.each([[{pendingApproval:true,communicationId:91},'pending'],[{blocked:true},'failed'],[{},'review']])('reports honest delivery status %j',async(result,status)=>{
    dependencies.send.mockResolvedValue(result);expect(await confirm(await prepare())).toMatchObject({status});
  });
  it('keeps ambiguous sends durable and prevents a blind resend',async()=>{
    dependencies.send.mockRejectedValue(Error('transport timeout'));const draft=await prepare();expect(await confirm(draft)).toMatchObject({status:'review'});expect(await confirm(draft)).toMatchObject({status:'review',replay:true});
    await expect(confirm(await prepare())).rejects.toThrow('previous message');expect(dependencies.send).toHaveBeenCalledOnce();
  });
  it('blocks a concurrent request and releases the connection',async()=>{
    const original=conn.execute.getMockImplementation();conn.execute.mockImplementation((sql,p)=>sql.includes('GET_LOCK')?[[{acquired:0}]]:original(sql,p));
    await expect(service.logContact({...input,method:'email',outcome:'response',note:'Reply'})).rejects.toMatchObject({status:409});expect(conn.release).toHaveBeenCalled();
  });
});
