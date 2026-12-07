export const draftRow = id => ({ id, agency_id: 7, draftRevision: 'fixture-' + id, clinical_session_id: id + 100, office_event_id: id + 200,
    service_code: '90837', date_of_service: '2026-11-06', initials: 'SYN', input_text: 'Stored draft ' + id,
    output_json: { sections: {}, meta: { writerMode: 'narriva', aidId: 'code_decider' } } });
