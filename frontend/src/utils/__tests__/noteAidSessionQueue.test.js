import {hasAuthoredDraftPayload,hasAuthoredStructuredChart} from '../noteDraftContent.js';
import {defaultMentalStatusExam,defaultRiskAssessment} from '../noteAidSessionQueue.js';
import { describe, expect, it } from 'vitest';
import {
  isSessionNoteTask,taskToWorkQueueItem,
  participantsLikelyIncludeOthers,
  participantsExplicitlyIncludeOthers,
  defaultDurationMinutesForServiceCode,
  defaultMedicationsBlock
} from '../noteAidSessionQueue.js';
import { formatMedicationsText } from '../noteAidUiHelpers.js';
it('distinguishes explicit attendance from discussed or absent family before allowing a client-only confirmation',()=>{
 expect(participantsExplicitlyIncludeOthers("Client attended the telehealth session via video, accompanied by Client's parent.")).toBe(true);
 expect(participantsExplicitlyIncludeOthers("Provider met with Client and Client's parent via video telehealth.")).toBe(true);
 expect(participantsExplicitlyIncludeOthers('Client discussed conflict with a parent. Mother did not attend the session.')).toBe(false);
 expect(participantsExplicitlyIncludeOthers('Mother was present in the previous session.')).toBe(false);
});

it('leaves new medication findings blank until supplied or confirmed', () => {
  const value = defaultMedicationsBlock();
  expect(value.noneCurrently).toBe(false);
  expect(formatMedicationsText(value)).toBe('');
  expect(formatMedicationsText({ ...value, noneCurrently: true })).toBe('None currently.');
});

describe('participantsLikelyIncludeOthers', () => {
  const familyDiscussion = `
    Client and clinician processed a continuation of what they built on last session.
    The client processed the upcoming changes that her brother is going to endure as he has
    been removed from his father's home. The client processed his interactions and how they
    continue to cause distress in the household and now this is the third brother that has been
    arrested. The client is now in some type of foster care, and the mother won't take him.
    The client expressed significant distress regarding the unknown nature of this sibling's
    situation. The client also processed for other brothers who one is incarcerated.
  `;

  it('does not flag family discussed in session when client only attended', () => {
    expect(participantsLikelyIncludeOthers(familyDiscussion)).toBe(false);
  });

  it('flags explicit presence language', () => {
    expect(participantsLikelyIncludeOthers('Mother was present in the session.')).toBe(true);
    expect(participantsLikelyIncludeOthers('Client accompanied by her father.')).toBe(true);
    expect(participantsLikelyIncludeOthers('Session included the client\'s mother.')).toBe(true);
  });
});

describe('defaultDurationMinutesForServiceCode', () => {
  it('does not invent a therapy duration for H0002 screening', () => {
    expect(defaultDurationMinutesForServiceCode('H0002')).toBeNull();
  });
  it('maps psychotherapy codes to band defaults', () => {
    expect(defaultDurationMinutesForServiceCode('90832')).toBe(30);
    expect(defaultDurationMinutesForServiceCode('90834')).toBe(45);
    expect(defaultDurationMinutesForServiceCode('90837')).toBe(60);
    expect(defaultDurationMinutesForServiceCode('H2014')).toBe(60);
  });
});


describe('structured-only draft authorship',()=>{
 const blank=()=>({clientId:202,medications:defaultMedicationsBlock(),mentalStatusExam:defaultMentalStatusExam(),riskAssessment:defaultRiskAssessment(),diagnoses:[{code:'F41.1'}]});
 it('does not save default templates or existing chart diagnoses as new authorship',()=>expect(hasAuthoredStructuredChart(blank())).toBe(false));
 it('retains medication comments without unrelated narrative',()=>{const chart=blank();chart.medications.commentsHtml='<p>Synthetic comments.</p>';expect(hasAuthoredDraftPayload({clientId:202,outputJson:{meta:{structuredChart:chart},sections:{}}})).toBe(true);});
 it('ignores empty rich text and blank medication rows',()=>{const chart=blank();chart.medications.commentsHtml='<p><br>&nbsp;</p>';chart.medications.items=[{id:'new-row',name:'',dosage:'',frequency:''}];expect(hasAuthoredStructuredChart(chart)).toBe(false);});
 it.each(['none','mse','risk'])('retains an explicit %s assessment decision',kind=>{const chart=blank();if(kind==='none')chart.medications.noneCurrently=true;else if(kind==='mse')chart.mentalStatusExam.allNotAssessed=true;else chart.riskAssessment.patientDeniesAll=true;expect(hasAuthoredStructuredChart(chart)).toBe(true);});
 it('excludes stale other-child assessment content',()=>{const chart=blank();chart.medications.commentsHtml='Other child';expect(hasAuthoredDraftPayload({clientId:303,outputJson:{meta:{structuredChart:chart}}})).toBe(false);});
});

it('opens a prepared school screening as H0002 rather than as a therapy appointment',()=>{
 const task={id:100,task_type:'custom',source_ref_type:'school_intake_review',assigned_to_agency_id:2,reference_id:55,metadata:JSON.stringify({clientId:3,clinicalSessionId:400,clinicalNoteId:500,screeningWorkflow:1})};
 expect(isSessionNoteTask(task)).toBe(true);
 expect(taskToWorkQueueItem(task)).toMatchObject({id:'h0002_task_100',taskId:100,noteKind:'h0002_screening',serviceCode:'H0002',clinicalSessionId:400,clinicalNoteId:500,officeEventId:null});
});
