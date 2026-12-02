import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendNotificationEmail:vi.fn(),sendEmailFromIdentity:vi.fn()}));
import { hiringPortalReminders } from '../hiringPortalReminder.service.js';

let user,agency,routing,records,service,deps,connection;
const input={actorUserId:8,agencyId:2,userId:715};
const key='12345678-1234-4234-8234-123456789abc';
beforeEach(()=>{
  user={id:715,first_name:'Casey',email:'casey@example.com',status:'PREHIRE_OPEN',role:'provider',is_active:1,is_archived:0,hiring_profile_id:18,stage:'hired',packet_agency_id:2,journey_agency_id:2,job_description_id:15,company_job_id:15};
  agency={id:2,name:'ITSCO',logo_url:'https://itsco.health/logo.png',color_palette:{primary:'#123456'}};
  routing={senderIdentityId:9,peopleOperationsEmail:'po@itsco.health',foundersEmail:'founders@itsco.health'};
  records=[];
  connection={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,params)=>{
    if(sql.includes('FROM users u JOIN'))return [[user].filter(Boolean)];
    if(sql.includes('FROM user_communications'))return [[]];
    if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
    if(sql.includes('FROM hiring_portal_reminders'))return [[...records].reverse().filter(r=>!sql.includes('request_key=?') || r.request_key===params[2]).slice(0,1)];
    if(sql.startsWith('INSERT INTO hiring_portal_reminders')){records.push({id:1,request_key:params[3],preview_hash:params[4],phase:params[5],status:'sending',created_at:new Date('2026-12-02T20:00:00Z')});return [{insertId:1}];}
    if(sql.startsWith('UPDATE hiring_portal_reminders')){Object.assign(records[0],{status:params[0],communication_id:params[1]});return [{affectedRows:1}];}
    return [{affectedRows:1}];
  })};
  deps={db:{execute:connection.execute,getConnection:vi.fn(async()=>connection)},authorize:vi.fn(),writable:vi.fn(),agency:vi.fn(async()=>agency),routing:vi.fn(async()=>routing),
    token:vi.fn(async()=>({token:'private-test-token'})),send:vi.fn(async()=>({id:'provider-accepted',communicationId:91,redirected:true})),now:()=>new Date('2026-12-02T20:00:00Z')};
  service=hiringPortalReminders(deps);
});
async function send(){const draft=await service.preview(input);return service.send({...input,previewHash:draft.previewHash,requestKey:key});}
describe('manual hiring portal reminders',()=>{
  it('previews the exact company identity without exposing or creating a live link',async()=>{
    const draft=await service.preview(input);
    expect(draft).toMatchObject({recipientEmail:'casey@example.com',peopleOperationsEmail:'po@itsco.health',phase:'pre_hire'});
    for(const value of ['Plotline','A People Operations Platform','ITSCO','https://itsco.health/logo.png','mailto:po@itsco.health','https://preview.invalid/pre-hire'])expect(draft.html).toContain(value);
    expect(draft.subject).toContain('reminder');expect(draft.html).not.toContain('extend a job offer');
    expect(deps.token).not.toHaveBeenCalled();expect(deps.send).not.toHaveBeenCalled();expect(records).toEqual([]);
  });
  it('sends one reminder through the configured People Operations trigger and saves attribution/receipt',async()=>{
    expect(await send()).toMatchObject({status:'sent',communicationId:91,redirected:true});
    expect(deps.send).toHaveBeenCalledWith(expect.objectContaining({to:'casey@example.com',replyToOverride:'po@itsco.health',senderIdentityId:9,triggerKey:'pre_hire_admin_review_access',templateType:'hiring_portal_update',generatedByUserId:8,agencyId:2,userId:715}));
    expect(deps.send.mock.calls[0][0].html).toContain('private-test-token');
    expect(deps.token).toHaveBeenCalledWith(715,336,'prehire_portal',connection);
    expect(connection.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO hiring_portal_reminders'))[1]).toContain(8);
    expect(connection.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO user_activity_log'))[1]).toEqual(['hiring_portal_reminder_requested',8,2,JSON.stringify({candidateUserId:715,reminderId:1,phase:'pre_hire'})]);
    expect(JSON.stringify(records)).not.toContain('private-test-token');
  });
  it('supports onboarding without recreating an offer or changing any progress',async()=>{
    user.status='ONBOARDING';const draft=await service.preview(input);expect(draft.phase).toBe('onboarding');
    expect(draft.html).toContain('Continue your onboarding');expect(draft.text).toContain('saved information, completed forms and signatures');
    await send();expect(connection.execute.mock.calls.some(([sql])=>/UPDATE users|INSERT INTO tasks|UPDATE hire_journeys/.test(sql))).toBe(false);
  });
  it('accepts a person awaiting pre-hire review with a message explaining there is no need to resubmit',async()=>{
    user.status='PREHIRE_REVIEW';expect((await service.preview(input)).text).toContain('You do not need to complete it again');
  });
  it('can remind a submitted onboarding person without reopening their completed work',async()=>{
    user.status='ONBOARDING';user.onboarding_completed_at='2026-12-01';expect((await service.preview(input)).text).toContain('People Operations will review');await send();expect(deps.send).toHaveBeenCalledOnce();
  });
  it.each(['ACTIVE_EMPLOYEE','INACTIVE','PROSPECTIVE'])('blocks a closed or unstarted journey (%s)',async status=>{
    user.status=status;await expect(send()).rejects.toMatchObject({status:409});expect(deps.token).not.toHaveBeenCalled();expect(deps.send).not.toHaveBeenCalled();
  });
  it.each([{is_active:0},{is_archived:1},{role:'client_guardian'},{role:'CLIENT_GUARDIAN'},{stage:'not_hired'}])('blocks ineligible people %j',async patch=>{
    Object.assign(user,patch);await expect(send()).rejects.toMatchObject({status:409});expect(deps.send).not.toHaveBeenCalled();
  });
  it.each([{packet_agency_id:6},{journey_agency_id:6},{company_job_id:null},{hiring_profile_id:null}])('rejects foreign or missing hiring evidence %j',async patch=>{
    Object.assign(user,patch);await expect(send()).rejects.toMatchObject({status:404});expect(deps.send).not.toHaveBeenCalled();
  });
  it('checks fresh staff permissions on preview and send, including replay',async()=>{
    const draft=await service.preview(input);deps.authorize.mockRejectedValue(Object.assign(Error('Denied'),{status:403}));
    await expect(service.send({...input,previewHash:draft.previewHash,requestKey:key})).rejects.toMatchObject({status:403});expect(deps.send).not.toHaveBeenCalled();
  });
  it('does not use a reminder to bypass an incomplete initial pre-hire preparation',async()=>{
    user.packet_agency_id=null;user.journey_agency_id=null;await expect(send()).rejects.toMatchObject({status:409});expect(deps.send).not.toHaveBeenCalled();expect(deps.token).not.toHaveBeenCalled();
  });
  it('rejects stale recipient, phase, personal note or company branding before generating a token',async()=>{
    const draft=await service.preview(input);user.personal_email='changed@example.com';
    await expect(service.send({...input,previewHash:draft.previewHash,requestKey:key})).rejects.toMatchObject({status:409});expect(deps.token).not.toHaveBeenCalled();
  });
  it('escapes optional notes and requires a fresh preview after editing',async()=>{
    const draft=await service.preview({...input,note:'<script>bad</script>'});expect(draft.html).toContain('&lt;script&gt;');
    await expect(service.send({...input,note:'Changed',previewHash:draft.previewHash,requestKey:key})).rejects.toMatchObject({status:409});
  });
  it('replays the same durable request after a timeout without sending again',async()=>{
    const draft=await service.preview(input);const request={...input,previewHash:draft.previewHash,requestKey:key};
    await service.send(request);expect(await service.send(request)).toMatchObject({status:'sent',replay:true,communicationId:91});expect(deps.send).toHaveBeenCalledOnce();expect(deps.token).toHaveBeenCalledOnce();
  });
  it('blocks a new ID during cooldown and exposes the existing receipt in preview',async()=>{
    await send();const draft=await service.preview(input);expect(draft.blockedReason).toContain('10 minutes');expect(draft.lastReminder.communicationId).toBe(91);
    await expect(service.send({...input,previewHash:draft.previewHash,requestKey:'87654321-1234-4234-8234-123456789abc'})).rejects.toMatchObject({status:409});expect(deps.send).toHaveBeenCalledOnce();
  });
  it.each([[{pendingApproval:true,communicationId:92},'pending'],[{blocked:true},'failed'],[{},'review']])('records honest delivery outcomes %j',async(result,status)=>{
    deps.send.mockResolvedValue(result);expect(await send()).toMatchObject({status});expect(records[0].status).toBe(status);
  });
  it('keeps ambiguous transport and crashed requests blocked even after cooldown',async()=>{
    deps.send.mockRejectedValue(Object.assign(Error('timeout'),{communicationId:93}));expect(await send()).toMatchObject({status:'review',communicationId:93});
    deps.now=()=>new Date('2026-12-04');service=hiringPortalReminders(deps);expect((await service.preview(input)).blockedReason).toContain('delivery review');
  });
  it('leaves a durable sending receipt if storing the provider result fails',async()=>{
    const execute=connection.execute.getMockImplementation();connection.execute.mockImplementation((sql,p)=>sql.startsWith('UPDATE hiring_portal_reminders')?Promise.reject(Error('DB failure')):execute(sql,p));
    await expect(send()).rejects.toThrow('DB failure');expect(records[0].status).toBe('sending');expect((await service.preview(input)).blockedReason).toContain('delivery review');
  });
  it('does not dispatch until request attribution is durably recorded',async()=>{
    const execute=connection.execute.getMockImplementation();connection.execute.mockImplementation((sql,p)=>sql.includes('INSERT INTO user_activity_log')?Promise.reject(Error('audit failure')):execute(sql,p));
    await expect(send()).rejects.toThrow('audit failure');expect(connection.rollback).toHaveBeenCalled();expect(deps.send).not.toHaveBeenCalled();expect(deps.token).not.toHaveBeenCalled();
  });
  it('denies a concurrent request without generating a second token',async()=>{
    const execute=connection.execute.getMockImplementation();connection.execute.mockImplementation((sql,p)=>sql.includes('GET_LOCK')?[[{acquired:0}]]:execute(sql,p));
    await expect(send()).rejects.toMatchObject({status:409});expect(deps.token).not.toHaveBeenCalled();expect(connection.release).toHaveBeenCalled();
  });
});
