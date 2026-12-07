import { describe, expect, it } from 'vitest';
import {
  buildNoteAidQuery,
  noteAidPath,
  openedDraftRouteQuery,
  toDateOfService,
  treatmentPlanUpdaterQuery,
  intakeDraftEditorQuery
} from '../noteAidLaunch.js';

describe('noteAidLaunch', () => {
  it('replaces old queue and encounter identifiers with the opened draft without carrying note text', () => {
    expect(openedDraftRouteQuery({
      draftId: '501', clinicalSessionId: '934', office_event_id: '83', appointmentId: '123',
      billingEncounterId: '145', client_id: '31', agency_id: '7', workQueueId: 'old-task',
      noteId: '60', quickSign: '1', reviewRequest: '61', launchIntent: 'cosign',
      dateOfService: '2026-11-01', inputText: 'Synthetic narrative'
    }, { draftId: 511, clinicalSessionId: 942, clientId: 52, agencyId: 9, workQueueId: 'new-task' })).toEqual({
      agencyId: '9', clientId: '52', draftId: '511', clinicalSessionId: '942', workQueueId: 'new-task'
    });
  });
  it('removes the previous session when the opened draft has no encounter link', () => {
    expect(openedDraftRouteQuery({ clinicalSessionId: '934', officeEventId: '83' }, { draftId: 511, clientId: 52 }))
      .toEqual({ clientId: '52', draftId: '511' });
  });
  it('preserves the user-owned queue key and tenant when opening a ToDo', () => {
    expect(buildNoteAidQuery({ workQueueId: 'import_123', agencyId: 7, launchIntent: 'work_queue' })).toEqual({
      workQueueId: 'import_123', agencyId: '7', launchIntent: 'work_queue'
    });
  });
  it('uses saved record identifiers when opening a draft without putting clinical context in the URL', () => {
    expect(buildNoteAidQuery({
      agencyId: 7, clientId: 42, draftId: 19, clinicalSessionId: 9,
      dateOfService: '2026-11-30', serviceCode: '90837', scheduledStartAt: '2026-11-30T14:00:00Z',
      inputText: 'Example narrative'
    })).toEqual({ agencyId: '7', clientId: '42', draftId: '19', clinicalSessionId: '9' });
  });
  it('normalizes progress-note launch params', () => {
    const q = buildNoteAidQuery({
      clientId: 42,
      officeEventId: 9,
      dateOfService: '2026-08-25T15:00:00Z',
      serviceCode: '90837',
      launchIntent: 'progress_note'
    });
    expect(q).toEqual({
      clientId: '42',
      officeEventId: '9',
      dateOfService: '2026-08-25',
      serviceCode: '90837',
      launchIntent: 'progress_note'
    });
  });

  it('builds treatment plan updater query', () => {
    expect(treatmentPlanUpdaterQuery(7)).toEqual({
      clientId: '7',
      launchIntent: 'update_treatment_plan',
      noteAid: 'psychotherapy_plan'
    });
    expect(treatmentPlanUpdaterQuery(7, { serviceCode: 'H0004' })).toEqual({
      clientId: '7',
      launchIntent: 'update_treatment_plan',
      serviceCode: 'H0004',
      noteAid: 'h0004_plan'
    });
    expect(treatmentPlanUpdaterQuery(7, { planId: 99 })).toEqual({
      clientId: '7',
      launchIntent: 'update_treatment_plan',
      noteAid: 'psychotherapy_plan',
      planId: '99'
    });
  });

  it('builds intake draft editor query', () => {
    expect(intakeDraftEditorQuery(12, { intakeDraftId: 55 })).toEqual({
      clientId: '12',
      launchIntent: 'intake_draft',
      noteAid: '90791_intake_plan',
      serviceCode: '90791',
      intakeDraftId: '55'
    });
  });

  it('resolves org-scoped path', () => {
    expect(noteAidPath({ organizationSlug: 'itsco' })).toBe('/itsco/note-aid');
    expect(noteAidPath({})).toBe('/note-aid');
  });

  it('parses DOS from Date and strings', () => {
    expect(toDateOfService('2026-01-02')).toBe('2026-01-02');
    expect(toDateOfService(new Date('2026-03-04T12:00:00Z'))).toBe('2026-03-04');
    expect(toDateOfService('')).toBe(null);
  });
});


it('preserves a Quick Sign request only for the existing co-sign review launch',()=>{
 expect(buildNoteAidQuery({noteId:81,agencyId:7,launchIntent:'cosign',quickSignRequested:true})).toEqual({noteId:'81',agencyId:'7',launchIntent:'cosign',quickSign:'1'});
 expect(buildNoteAidQuery({noteId:81,agencyId:7,launchIntent:'progress_note',quickSignRequested:true})).not.toHaveProperty('quickSign');
});
