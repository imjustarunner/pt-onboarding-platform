import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeMedicalRecordSources,recordedNoteDiagnosis } from '../medicalRecordTimeline.service.js';

it('uses the signed encounter diagnosis snapshot instead of a later chart diagnosis',()=>{
 assert.equal(recordedNoteDiagnosis({metadata_json:{structuredChart:{diagnoses:[{icd10Code:'F41.9',description:'Synthetic diagnosis'}]}},diagnosis_text:'Later chart label'}),'F41.9 — Synthetic diagnosis');
 assert.equal(recordedNoteDiagnosis({note_diagnosis_code:'F41.9',note_diagnosis_description:'Linked diagnosis'}),'F41.9 — Linked diagnosis');
});

describe('mergeMedicalRecordSources', () => {
  it('keeps calendar sessions without billing and attaches later billing on same date+code', () => {
    const sessions = [
      {
        id: 10,
        client_id: 5,
        agency_id: 2,
        service_code: '90837',
        scheduled_start_at: '2026-06-11 10:00:00',
        office_event_id: 44
      }
    ];
    const officeEvents = [
      {
        id: 44,
        client_id: 5,
        service_code: '90837',
        start_at: '2026-06-11 10:00:00',
        clinical_session_id: 10,
        first_name: 'Michael',
        last_name: 'Mendez'
      }
    ];
    const unbilled = mergeMedicalRecordSources({ billing: [], sessions, officeEvents });
    assert.equal(unbilled.length, 1);
    assert.equal(unbilled[0].billing_attached, false);
    assert.equal(unbilled[0].service_code, '90837');
    assert.equal(unbilled[0].clinical_session_id, 10);

    const billing = [
      {
        id: 99,
        client_id: 5,
        service_date: '2026-06-11',
        service_code: '90837',
        diagnosis_text: 'F41.1'
      }
    ];
    const merged = mergeMedicalRecordSources({ billing, sessions, officeEvents });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].billing_attached, true);
    assert.equal(merged[0].billing_encounter_id, 99);
    assert.equal(merged[0].clinical_session_id, 10);
    assert.equal(merged[0].office_event_id, 44);
  });

  it('keeps calendar appointments that have a date even without a service code', () => {
    const officeEvents = [
      {
        id: 88,
        client_id: 5,
        start_at: '2026-05-07 09:00:00'
      }
    ];
    const rows = mergeMedicalRecordSources({ billing: [], sessions: [], officeEvents });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].service_code, 'SESSION');
    assert.equal(rows[0].office_event_id, 88);
  });

  it('includes unified appointments and marks future dates as planned', () => {
    const appointments = [
      {
        id: 6,
        client_id: 2095,
        agency_id: 419,
        service_code: '90837',
        start_at: '2099-01-15 15:00:00',
        provider_user_id: 595,
        provider_first_name: 'Robin',
        provider_last_name: 'Williams'
      }
    ];
    const rows = mergeMedicalRecordSources({ appointments });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, 'appointment');
    assert.equal(rows[0].service_code, '90837');
    assert.equal(rows[0].display_state, 'planned');
    assert.equal(rows[0].note_status, 'planned');
  });

  it('merges provider schedule events with appointments on same date+code', () => {
    const appointments = [
      {
        id: 6,
        client_id: 2095,
        agency_id: 419,
        service_code: '90837',
        start_at: '2026-09-10 15:00:00'
      }
    ];
    const scheduleEvents = [
      {
        id: 224,
        client_id: 2095,
        agency_id: 419,
        start_at: '2026-09-10 13:00:00',
        title: 'Virtual session'
      }
    ];
    const rows = mergeMedicalRecordSources({ appointments, scheduleEvents });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].appointment_id, 6);
    assert.equal(rows[0].provider_schedule_event_id, 224);
  });
});

it('keeps an evening appointment on the local service date and attaches date-only billing', () => {
  const rows = mergeMedicalRecordSources({
    appointments: [{id: 9, client_id: 5, agency_id: 2, service_code: '90837', start_at: '2026-10-02 02:00:00', source_timezone: 'America/Denver'}],
    billing: [{id: 10, client_id: 5, service_date: '2026-10-01', service_code: '90837'}]
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].service_date, '2026-10-01');
  assert.equal(rows[0].appointment_id, 9);
});

it('uses appointment end time to distinguish today’s elapsed 90837 from upcoming sessions without asserting attendance', () => {
  const rows = mergeMedicalRecordSources({ now: new Date('2026-11-15T20:00:00Z'), appointments: [
    { id: 40, client_id: 5, service_code: '90837', start_at: '2026-11-15 17:00:00', end_at: '2026-11-15 18:00:00', status: 'SCHEDULED' },
    { id: 41, client_id: 5, service_code: '90837', start_at: '2026-11-29 17:00:00', end_at: '2026-11-29 18:00:00', status: 'SCHEDULED' }
  ] });
  const past = rows.find(r => r.appointment_id === 40);
  assert.equal(past.display_state, 'past');
  assert.notEqual(past.note_status, 'planned');
  assert.equal(past.appointment_status, 'SCHEDULED');
  assert.equal(past.service_code, '90837');
  assert.equal(rows.find(r => r.appointment_id === 41).display_state, 'planned');
});

it('keeps future authored preparation separate from past unsigned notes and preserves their actual service code', () => {
  const rows = mergeMedicalRecordSources({ now: new Date('2026-11-15T20:00:00Z'), sessions: [
    { id: 1, client_id: 5, agency_id: 2, service_code: '90837', scheduled_start_at: '2026-11-15 17:00:00', scheduled_end_at: '2026-11-15 18:00:00' },
    { id: 2, client_id: 5, agency_id: 2, service_code: '90837', scheduled_start_at: '2026-11-29 17:00:00' }
  ], signedNotes: [
    { id: 30, client_id: 5, clinical_session_id: 1, service_code: '90837' },
    { id: 31, client_id: 5, clinical_session_id: 2, service_code: '90837' }
  ] });
  assert.equal(rows.length, 2);
  assert.equal(rows.find(r => r.clinical_session_id === 1).note_status, 'draft');
  assert.equal(rows.find(r => r.clinical_session_id === 2).display_state, 'planned');
  assert.equal(rows.find(r => r.clinical_session_id === 2).note_status, 'draft');
  assert.ok(rows.every(r => r.service_code === '90837'));
});

it('uses agency day at the UTC boundary and keeps date-only today distinct from a future appointment', () => {
  const rows = mergeMedicalRecordSources({ timeZone: 'America/Denver', now: new Date('2026-11-16T01:00:00Z'), billing: [
    { id: 50, client_id: 5, service_date: '2026-11-15', service_code: '90837' },
    { id: 51, client_id: 5, service_date: '2026-11-16', service_code: '90837' }
  ] });
  assert.equal(rows.find(r => r.id === 50).display_state, 'today');
  assert.equal(rows.find(r => r.id === 51).display_state, 'planned');
});


it('resolves a billing note reference to its actual signed status', () => {
  const rows = mergeMedicalRecordSources({ now: new Date('2026-11-15T20:00:00Z'),
    billing: [{ id: 1, client_id: 5, clinical_session_id: 2, clinical_note_id: 3, service_date: '2026-11-15', service_code: '90837' }],
    sessions: [{ id: 2, client_id: 5, agency_id: 2, service_code: '90837', scheduled_start_at: '2026-11-15T17:00:00Z' }],
    notes: [{ id: 3, client_id: 5, clinical_session_id: 2, provider_signed_at: '2026-11-15T19:00:00Z' }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].note_status, 'signed');
});

it('keeps the signed diagnoses and setting on the correct encounter when two visits share a date and code', () => {
  const session={agency_id:14,client_id:3,scheduled_start_at:'2025-12-08 18:00:00',service_code:'90791'};
  const note={agency_id:14,client_id:3,provider_signed_at:'2025-12-08 22:00:00'};
  const rows=mergeMedicalRecordSources({
    sessions:[{...session,id:15},{...session,id:16}],
    notes:[{...note,id:70,clinical_session_id:15,metadata_json:{structuredChart:{intakeDiagnoses:[{code:'A'}],locationLabel:'Site A',placeOfService:'11'}}},
      {...note,id:71,clinical_session_id:16,metadata_json:{structuredChart:{diagnoses:[],intakeDiagnosisSelectionReviewed:true,intakeDiagnoses:[{code:'Unselected'}]}}}],
    claims:[{id:8,clinical_session_id:16,place_of_service:'02'}]
  });
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.clinical_note_id===70).service_location_label,'Site A');
  const second=rows.find(r=>r.clinical_note_id===71);
  assert.equal(second.diagnosis_text,null);assert.equal(second.place_of_service,null);
});

it('does not apply a standalone or different chart’s signed evidence to a same-day encounter',()=>{
  const session={id:91,client_id:8,agency_id:2,scheduled_start_at:'2025-12-08 18:00:00',service_code:'90791'};
  const note={agency_id:2,provider_signed_at:'2025-12-08 19:00:00',service_code:'90791',metadata_json:{structuredChart:{placeOfService:'11'}}};
  const rows=mergeMedicalRecordSources({sessions:[session],notes:[{...note,id:21,client_id:8},{...note,id:22,client_id:9,clinical_session_id:91}]});
  assert.equal(rows.length,3);
  assert.equal(rows.find(r=>r.record_key==='cs:91').clinical_note_id,undefined);
  assert.equal(rows.find(r=>r.record_key==='cn:22').clinical_session_id,null);
});
