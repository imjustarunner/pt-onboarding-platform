import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({call:vi.fn()}));
vi.mock('../geminiText.service.js',()=>({callGeminiText:m.call}));
vi.mock('google-auth-library',()=>({GoogleAuth:class{async getAccessToken(){return 'synthetic-token';}}}));
import {createSessionPrivacyContext,callPrivateSessionText,sessionPrivacyConfigurationStatus,requireSessionPrivacyConfiguration} from '../sessionAiPrivacy.service.js';
const ok=findings=>({ok:true,json:async()=>({result:{findings}})});
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('GCP_PROJECT_ID','synthetic-project');vi.stubEnv('CLINICAL_AI_PRIVACY_APPROVED','true');vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,7).toString('base64'));m.call.mockResolvedValue({text:'Summary',finishReason:'STOP'});});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('session AI privacy boundary',()=>{
 it('keeps clinical onset month/year while redacting full dates, birth month/year, and other identifiers',async()=>{
  const text='Symptoms began in March 2025. DOB: April 2001. Seen May 12, 2025. Contact Pat Smith. {"onsetMonth":"2025-03"}';
  const fetchImpl=async(_url,options)=>{
   const bytes=Buffer.from(JSON.parse(options.body).item.value);
   return ok([['March 2025','DATE'],['April 2001','DATE'],['May 12, 2025','DATE'],['Pat Smith','PERSON_NAME'],['2025-03','DATE']].map(([value,name])=>({infoType:{name},location:{byteRange:{start:bytes.indexOf(value),end:bytes.indexOf(value)+Buffer.byteLength(value)}}})));
  };
  const context=createSessionPrivacyContext({fetchImpl,tokenProvider:async()=> 'test'});
  expect(await context.redact(text)).toBe('Symptoms began in March 2025. DOB: [REDACTED]. Seen [REDACTED]. Contact [REDACTED]. {"onsetMonth":"2025-03"}');
 });
 it('removes known names locally and detected Unicode identifiers before the model, retaining stable local attribution',async()=>{
  const fetchImpl=vi.fn(async(_url,options)=>{
   const text=JSON.parse(options.body).item.value;
   expect(text).not.toMatch(/Amy|amy@example.com/);
   const bytes=Buffer.from(text),needle=Buffer.from('Zoë García'),start=bytes.indexOf(needle);
   return ok(start<0?[]:[{location:{byteRange:{start:String(start),end:String(start+needle.length)}}}]);
  });
  const privacyContext=createSessionPrivacyContext({clientNames:['Amy'],fetchImpl,tokenProvider:async()=> 'test'});
  const text=await privacyContext.redact('[Amy] Contact Zoë García at amy@example.com.');
  await callPrivateSessionText({privacyContext,prompt:text,vertexOnly:false,sensitive:false});
  const sent=m.call.mock.calls[0][0];
  expect(sent.prompt).not.toMatch(/Amy|Zoë|García|example.com/);
  expect(sent).toMatchObject({vertexOnly:true,sensitive:true});
  expect(privacyContext.restore(text)).toBe('[Client] Contact [REDACTED] at [REDACTED].');
 });
 it.each([{ok:false,json:async()=>({private:'Never log this'})}, {ok:true,json:async()=>({result:{findingsTruncated:true}})}, {ok:true,json:async()=>({})}, ok([{location:{byteRange:{end:'999999'}}}])])('does not send anything to the model after failed or incomplete inspection',async response=>{
  const privacyContext=createSessionPrivacyContext({fetchImpl:async()=>response,tokenProvider:async()=> 'test'});
  await expect(callPrivateSessionText({privacyContext,prompt:'Identifying evidence'})).rejects.toMatchObject({code:'SESSION_PRIVACY_UNAVAILABLE'});
  expect(m.call).not.toHaveBeenCalled();
 });
 it('blocks before network when encryption or operator approval is missing',async()=>{
  const fetchImpl=vi.fn();const privacyContext=createSessionPrivacyContext({fetchImpl});
  vi.stubEnv('CLINICAL_AI_PRIVACY_APPROVED','');await expect(privacyContext.redact('evidence')).rejects.toMatchObject({code:'SESSION_PRIVACY_UNAVAILABLE',details:{reason:'APPROVAL_REQUIRED'}});
  vi.stubEnv('CLINICAL_AI_PRIVACY_APPROVED','true');vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64','');await expect(privacyContext.redact('evidence')).rejects.toMatchObject({details:{reason:'ENCRYPTION_REQUIRED'}});
  expect(fetchImpl).not.toHaveBeenCalled();expect(m.call).not.toHaveBeenCalled();
 });
 it('reports only configuration readiness, never key material, and accepts the deployed project alias',()=>{
  vi.stubEnv('GCP_PROJECT_ID','');vi.stubEnv('GCS_PROJECT_ID','synthetic-project');
  expect(sessionPrivacyConfigurationStatus()).toEqual({approved:true,projectConfigured:true,encryptionConfigured:true});
  expect(requireSessionPrivacyConfiguration()).toBe('synthetic-project');
  vi.stubEnv('GCS_PROJECT_ID','');vi.stubEnv('PROJECT_ID','');
  expect(()=>requireSessionPrivacyConfiguration()).toThrow(expect.objectContaining({details:{reason:'PROJECT_REQUIRED'}}));
 });
 it('inspects overlapping windows without losing Unicode or leaking a name across their boundary',async()=>{
  const name='Zoë García',text='é'.repeat(11998)+name+' remaining';
  const fetchImpl=vi.fn(async(_url,opts)=>{const b=Buffer.from(JSON.parse(opts.body).item.value),n=Buffer.from(name),start=b.indexOf(n);return ok(start<0?[]:[{location:{byteRange:{start,end:start+n.length}}}]);});
  const privacy=createSessionPrivacyContext({contentType:'meeting',fetchImpl,tokenProvider:async()=> 'test'});
  const result=await privacy.redact(text);expect(result).not.toContain(name);expect(privacy.restore(result)).toBe(text);expect(fetchImpl).toHaveBeenCalledTimes(2);
 });
 it('retains non-session participant names under one shared policy and uses Client/Provider for sessions',async()=>{
  const fetchImpl=vi.fn(async(_url,options)=>{const body=JSON.parse(options.body);expect(body.inspectConfig.infoTypes.some(t=>t.name==='PERSON_NAME')).toBe(false);return ok([]);});
  const meeting=createSessionPrivacyContext({contentType:'meeting',fetchImpl,tokenProvider:async()=> 'test'});
  expect(await meeting.redact('[Amy Jones] Pat Smith will update the agenda.')).toBe('[Amy Jones] Pat Smith will update the agenda.');
  const session=createSessionPrivacyContext({clientNames:['Amy Jones','AJ'],providerNames:['Pat Smith'],fetchImpl:async()=>ok([]),tokenProvider:async()=> 'test'});
  const text=await session.redact('[Amy Jones] Pat Smith helped AJ.');
  expect(text).toBe('[Client] Provider helped Client.');expect(session.restore(text)).toBe(text);
 });
 it('redacts a clinical abbreviation that collides with a known name without assigning a speaker',async()=>{
  const privacy=createSessionPrivacyContext({providerNames:['Qa'],fetchImpl:async()=>ok([]),tokenProvider:async()=>'test'});
  expect(await privacy.redact('The QA worksheet was discussed.')).toBe('The [REDACTED] worksheet was discussed.');
  const neutral=createSessionPrivacyContext({fetchImpl:async()=>ok([]),tokenProvider:async()=>'test'});
  expect(await neutral.redact('The QA worksheet was discussed.')).toBe('The QA worksheet was discussed.');
 });
 it('supports optional cancellation without model dispatch or exposing inspected text',async()=>{
  const controller=new AbortController(),reason=Object.assign(new Error('slice'),{reportSlice:true});
  const fetchImpl=vi.fn(async(_url,{signal})=>new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});controller.abort(reason);}));
  const privacyContext=createSessionPrivacyContext({fetchImpl,tokenProvider:async()=> 'test',signal:controller.signal});
  await expect(callPrivateSessionText({privacyContext,prompt:'synthetic',signal:controller.signal})).rejects.toBe(reason);expect(m.call).not.toHaveBeenCalled();
 });
 it('does not propagate provider errors or their content',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>ok([])));m.call.mockRejectedValue(new Error('Private transcript echoed'));
  await expect(callPrivateSessionText({prompt:'private'})).rejects.toThrow('Secure session generation failed');
 });
});

describe('meeting placeholder restoration',()=>{
 it('restores issued tokens with missing brackets or Markdown escapes without guessing other identities',async()=>{
  const context=createSessionPrivacyContext({contentType:'meeting',identifiers:['Aunya','Ryn'],fetchImpl:async()=>ok([]),tokenProvider:async()=> 'test'});
  const redacted=await context.redact('[Aunya] Ryn agreed.');
  const tokens=redacted.match(/\[PRIVATE_[a-z]+_\d+\]/g);
  const [aunya,ryn]=tokens;
  expect(context.restore(`${aunya.slice(1,-1)} said hello to ${ryn}.`)).toBe('Aunya said hello to Ryn.');
  expect(context.restore(aunya.replace(/_/g,'\\_'))).toBe('Aunya');
  expect(context.restore(aunya.replace(/[\[\]_]/g,c=>'\\'+c))).toBe('Aunya');
  const foreign='PRIVATE_unissued_1';
  expect(context.restore(foreign)).toBe(foreign);
  expect(context.restore(aunya.slice(1,-1)+'0')).toBe(aunya.slice(1,-1)+'0');
 });
});

it('restores documented dates and schools locally after AI processing while direct identifiers stay redacted', async () => {
  const source = 'Next hearing June 12, 2026 at Example Middle School. DOB: July 1, 2014. Home: 123 Example Road.';
  const fetchImpl = async (_url, options) => {
    const bytes = Buffer.from(JSON.parse(options.body).item.value);
    const findings = [
      ['June 12, 2026', 'DATE'], ['Example Middle School', 'LOCATION'],
      ['July 1, 2014', 'DATE'], ['123 Example Road', 'STREET_ADDRESS'], ['123 Example Road', 'LOCATION']
    ].filter(([value]) => bytes.includes(Buffer.from(value))).map(([value, name]) => ({
      infoType: { name }, location: { byteRange: { start: bytes.indexOf(value), end: bytes.indexOf(value) + Buffer.byteLength(value) } }
    }));
    return ok(findings);
  };
  const privacyContext = createSessionPrivacyContext({ retainClinicalDetails: true, fetchImpl, tokenProvider: async () => 'synthetic' });
  const masked = await privacyContext.redact(source);
  expect(masked).not.toMatch(/June 12|Example Middle|July 1|123 Example/);
  expect(privacyContext.restore(masked)).toBe('Next hearing June 12, 2026 at Example Middle School. DOB: [REDACTED]. Home: [REDACTED].');
  m.call.mockImplementation(async ({ prompt }) => {
    expect(prompt).not.toMatch(/June 12|Example Middle|July 1|123 Example/);
    const tokens = prompt.match(/\[PRIVATE_[a-z]+_\d+\]/g);
    expect(tokens).toHaveLength(2);
    return { text: 'Next hearing ' + tokens[0] + ' at ' + tokens[1] + '.', finishReason: 'STOP' };
  });
  const result = await callPrivateSessionText({ privacyContext, prompt: source });
  expect(result.text).toBe('Next hearing June 12, 2026 at Example Middle School.');
  expect(m.call.mock.calls[0][0]).toMatchObject({ vertexOnly: true, sensitive: true });
  expect(createSessionPrivacyContext().restore(masked)).toBe(masked);
});

it.each([false, true])('restores clinical details inside JSON without breaking escaped source text, fenced=%s', async fenced => {
  const school = 'Example "North" School';
  const fetchImpl = async (_url, options) => {
    const bytes = Buffer.from(JSON.parse(options.body).item.value);
    const start = bytes.indexOf(school);
    return ok(start < 0 ? [] : [{ infoType: { name: 'LOCATION' }, location: { byteRange: { start, end: start + Buffer.byteLength(school) } } }]);
  };
  const privacyContext = createSessionPrivacyContext({ retainClinicalDetails: true, fetchImpl, tokenProvider: async () => 'synthetic' });
  m.call.mockImplementation(async ({ prompt }) => {
    const text = JSON.stringify({ narrative: 'At ' + prompt.match(/\[PRIVATE_[a-z]+_\d+\]/)[0] + '.', details: ['Source context.'] });
    const fence = String.fromCharCode(96).repeat(3);
    return { text: fenced ? fence + 'json\n' + text + '\n' + fence : text };
  });
  const result = await callPrivateSessionText({ privacyContext, prompt: 'School: ' + school });
  expect(JSON.parse(result.text)).toEqual({ narrative: 'At ' + school + '.', details: ['Source context.'] });
});
