import {createPinia,setActivePinia} from 'pinia';
import {mount,flushPromises} from '@vue/test-utils';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),push:vi.fn(),replace:vi.fn(),query:{}}));
vi.mock('../../../../services/api',()=>({default:{get:mocks.get,post:mocks.post}}));
vi.mock('../../../../store/agency',()=>({useAgencyStore:()=>({currentAgency:{slug:'demo'}})}));
vi.mock('vue-router',()=>({useRouter:()=>({push:mocks.push,replace:mocks.replace,currentRoute:{value:{query:mocks.query}}})}));
vi.mock('../../../clinical/NoteAidIntakeImportReview.vue',()=>({default:{template:'<div />'}}));
vi.mock('../ClientChartAvatar.vue',()=>({default:{template:'<div />'}}));
import Panel from '../ClientIntakeNotePanel.vue';
const draft={id:1,status:'ready',serviceCode:'90791',diagnosisAction:'confirmed',confirmedDiagnosis:{code:'R69'},sections:[{key:'mse',label:'Mental Status Examination',body:'Not observed. '.repeat(30)},{key:'risk',label:'Risk Assessment',body:'Not assessed.'}],sourceReview:{fingerprint:'current',sourceText:'Guardian reports sleep concerns.'}};
let wrapper;
const mountPanel=()=>{wrapper=mount(Panel,{props:{clientId:2304,assignedProvider:true,client:{full_name:'QA',date_of_birth:'2015-05-18T00:00:00.000Z',gender:'F'}}});return wrapper;};
beforeEach(()=>{setActivePinia(createPinia());vi.clearAllMocks();mocks.query={};mocks.get.mockResolvedValue({data:{draft:structuredClone(draft),history:[],appointmentOptions:[{clinicalSessionId:77,appointmentId:135,startsAt:'2026-11-03T23:00:00Z',timeZone:'America/Denver',serviceCode:'90791'}]}});mocks.post.mockResolvedValue({data:{draft:{...draft,status:'final'}}});});
afterEach(()=>wrapper?.unmount());
it('finalizes an imported note with one review and no appointment or diagnosis when the source has none', async () => {
 const imported={...draft,status:'draft',recordsImport:true,nonBillable:true,diagnosisAction:'confirmed',confirmedDiagnosis:{},suggestedDiagnosis:null};
 mocks.get.mockResolvedValue({data:{draft:imported,history:[],appointmentOptions:[]}});
 mocks.post.mockResolvedValue({data:{draft:{...imported,status:'final'}}});
 mountPanel(); await flushPromises();
 expect(wrapper.text()).toContain('No diagnosis is documented in this intake.');
 expect(wrapper.text()).not.toContain('Confirm diagnosis');
 expect(wrapper.findAll('.cin-note-section')).toHaveLength(2);
 expect(wrapper.text()).toContain('Not assessed.');
 expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(1);
 const finish=wrapper.findAll('button').find(button=>button.text()==='Finalize intake');
 expect(finish.attributes('disabled')).toBeDefined();
 await wrapper.get('input[type=checkbox]').setValue(true);
 await finish.trigger('click'); await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/2304/intake-note/1/finalize',{sourceReview:expect.objectContaining({allSectionsReviewed:true,clinicalSessionId:null})});
 expect(wrapper.text()).toContain('Imported intake finalized');
});
it('does not label long unreviewed sections complete or enable finalization on diagnosis alone',async()=>{
 mountPanel();await flushPromises();expect(wrapper.text()).toContain('Needs source review');expect(wrapper.text()).not.toContain('Ready to finalize');expect(wrapper.text()).toContain('May 18, 2015');expect(wrapper.text()).toContain('Female');expect(wrapper.findAll('button').find(button=>button.text()==='Finalize intake only').attributes('disabled')).toBeDefined();
});
it('requires section reviews and appointment selection, then submits a review bound to the displayed source',async()=>{
 mountPanel();await flushPromises();

 for(const input of wrapper.findAll('input[type="checkbox"]'))await input.setValue(true);
 const finalize=wrapper.findAll('button').find(button=>button.text()==='Finalize intake only');expect(finalize.attributes('disabled')).toBeDefined();
 await wrapper.find('select').setValue('77');expect(finalize.attributes('disabled')).toBeUndefined();await finalize.trigger('click');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/2304/intake-note/1/finalize',{sourceReview:{fingerprint:'current',allSectionsReviewed:true,sourceCompared:true,unsupportedClaimsRemoved:true,appointmentReviewed:true,clinicalSessionId:77}});
});
it('clears review after diagnosis changes return a new content fingerprint',async()=>{
 mocks.get.mockResolvedValue({data:{draft:{...draft,diagnosisAction:null,confirmedDiagnosis:null,suggestedDiagnosis:{code:'R69'}},appointmentOptions:[{clinicalSessionId:77,appointmentId:135,startsAt:'2026-11-03T23:00:00Z'}]}});
 mountPanel();await flushPromises();for(const input of wrapper.findAll('input[type="checkbox"]'))await input.setValue(true);await wrapper.find('select').setValue('77');
 mocks.post.mockResolvedValue({data:{draft:{...draft,sourceReview:{...draft.sourceReview,fingerprint:'changed'}}}});await wrapper.findAll('button').find(button=>button.text()==='Confirm diagnosis').trigger('click');await flushPromises();
 expect(wrapper.emitted('review-updated')).toHaveLength(1);
 expect(wrapper.findAll('input[type="checkbox"]').every(input=>!input.element.checked)).toBe(true);expect(wrapper.findAll('button').find(button=>button.text()==='Finalize intake only').attributes('disabled')).toBeDefined();
});

it('keeps source visible but prevents finalization when appointment information is unavailable',async()=>{
 mocks.get.mockResolvedValue({data:{draft:structuredClone(draft),history:[],appointmentOptions:[],appointmentOptionsUnavailable:true}});mountPanel();await flushPromises();
 expect(wrapper.text()).toContain('Appointment information could not be loaded');expect(wrapper.text()).not.toContain('No matching appointment is available');
 for(const input of wrapper.findAll('input[type="checkbox"]'))await input.setValue(true);
 expect(wrapper.findAll('button').find(button=>button.text()==='Finalize intake only').attributes('disabled')).toBeDefined();
});
it('renders imported sections for an authorized admin without a clinician and separates service date from added date',async()=>{
 mocks.get.mockResolvedValue({data:{draft:{...draft,status:'draft',recordsImport:true,nonBillable:true,dateOfService:'2026-07-29',createdAt:'2026-11-17T12:00:00Z'},history:[],appointmentOptions:[]}});
 mountPanel();await wrapper.setProps({assignedProvider:false});await flushPromises();
 expect(wrapper.text()).toContain('No clinician is assigned');expect(wrapper.text()).toContain('Jul 29, 2026');expect(wrapper.text()).toContain('Added');expect(wrapper.findAll('.cin-note-section')).toHaveLength(2);
 expect(wrapper.text()).toContain('Not observed.');expect(wrapper.text()).not.toContain('Assign a clinician to generate');
});
it('opens the exact intake selected in Notes or Medical record',async()=>{
 mountPanel();await wrapper.setProps({initialDraftId:23});await flushPromises();expect(mocks.get).toHaveBeenLastCalledWith('/clients/2304/intake-note',{params:{draftId:23},skipGlobalLoading:true});
});

it('reviews the imported diagnosis before intake approval and lets the provider decline the helper', async () => {
 const imported = { ...draft, status: 'draft', recordsImport: true, diagnosisAction: null, confirmedDiagnosis: null, suggestedDiagnosis: { code: 'F90.2' } };
 mocks.query = { planReview: 'intake', reviewPlanId: '45', agencyId: '7', resumeSession: JSON.stringify({ agencyId: 7, clientId: 2304, clinicalSessionId: 77, launchIntent: 'progress_note' }) };
 mocks.get.mockResolvedValue({ data: { draft: imported } });
 mocks.post.mockResolvedValueOnce({ data: { draft: { ...imported, diagnosisAction: 'confirmed', confirmedDiagnosis: { code: 'F90.2' } } } })
   .mockResolvedValueOnce({ data: { draft: { ...imported, status: 'final' } } });
 mountPanel();
 await flushPromises();
 await wrapper.get('[aria-label="Review imported diagnosis"] button').trigger('click');
 await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/2304/intake-note/1/diagnosis', { action: 'confirmed' });
 expect(wrapper.get('[aria-label="Intake approval"]').text()).toContain('Do you approve this intake?');
 await wrapper.get('[aria-label="Intake approval"] button').trigger('click');
 expect(mocks.replace).not.toHaveBeenCalled();
 await wrapper.get('.cin-finalize input[type="checkbox"]').setValue(true);
 await wrapper.get('.cin-finalize button').trigger('click');
 await flushPromises();
 expect(mocks.replace).toHaveBeenCalledWith({ query: { ...mocks.query, tab: 'treatment-plans', planReview: 'plan' } });
});

it('requests the event month when confirming an imported adjustment diagnosis', async () => {
 const imported={...draft,status:'diagnosis_pending',recordsImport:true,dateOfService:'2026-12-02',
   diagnosisAction:null,confirmedDiagnosis:null,suggestedDiagnosis:{code:'F43.22',description:'Adjustment disorder with anxiety'}};
 mocks.get.mockResolvedValue({data:{draft:imported,history:[],appointmentOptions:[]}});
 mocks.post.mockResolvedValue({data:{draft:{...imported,status:'ready',diagnosisAction:'confirmed',
   confirmedDiagnosis:{...imported.suggestedDiagnosis,stressorEventMonth:'2026-10'}}}});
 mountPanel();await flushPromises();
 const confirm=()=>wrapper.findAll('button').find(button=>button.text()==='Confirm diagnosis');
 await confirm().trigger('click');await flushPromises();
 expect(mocks.post).not.toHaveBeenCalled();
 expect(wrapper.text()).toContain('Enter the documented precipitating event month and year');
 await wrapper.get('select[aria-label="Event year"]').setValue('2026');
 await wrapper.get('select[aria-label="Event month"]').setValue('10');await confirm().trigger('click');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/2304/intake-note/1/diagnosis',
   {action:'confirmed',stressorEventMonths:{'F43.22':'2026-10'}});
 expect(wrapper.text()).toContain('Diagnosis confirmed');
});

it('renders readable plan objectives alongside legacy text without displaying storage fields', async () => {
  const goal = { goal_text: 'Practice one strategy', objectives: [
    { objective_text: 'Describe the strategy', content_fingerprint: 'internal sentinel', goal_id: 12,
      scale_start: 0, scale_target: 4, measurement_method: 'Weekly self-report', interventions: ['Practice'] },
    { objectiveText: 'Try it independently' }
  ] };
  mocks.get.mockResolvedValue({data:{draft, treatmentPlan: {goals: [goal, 'Plain text plan']}}});
  mountPanel(); await flushPromises();
  const plan = wrapper.get('.cin-tp').text();
  for (const value of ['Practice one strategy', 'Describe the strategy', 'Start 0', 'Target 4', 'Weekly self-report', 'Practice', 'Try it independently', 'Plain text plan']) expect(plan).toContain(value);
  for (const field of ['internal sentinel', 'goal_id', 'content_fingerprint', '[object Object]']) expect(plan).not.toContain(field);
});
it('does not infer an unassigned clinician from missing context or display a stale intake after navigation', async () => {
  let finish;
  mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({data:{draft:{...draft,sections:[{key:'note',label:'Note',body:'Second record'}]}}});
  mountPanel();
  await wrapper.setProps({clientId:2305, client:{full_name:'Fictional Second'},assignedProvider:null});
  await flushPromises();
  finish({data:{draft:{...draft,sections:[{key:'note',label:'Note',body:'Earlier record'}]}}});
  await flushPromises();
  expect(wrapper.text()).toContain('Second record');
  expect(wrapper.text()).not.toContain('Earlier record');
  expect(wrapper.text()).not.toContain('No clinician is assigned');
  await wrapper.setProps({assignedProvider:false});
  expect(wrapper.text()).toContain('No clinician is assigned');
});
