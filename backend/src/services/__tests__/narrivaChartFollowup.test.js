import {it, expect, vi} from 'vitest';
vi.mock('../clinicalNoteCrypto.service.js', () => ({maybeDecryptNotePayload:value=>value}));
vi.mock('../resolveClaimProviders.service.js',()=>({resolveClaimProviders:vi.fn()}));
vi.mock('../claimMdBillingProfile.service.js',()=>({resolveClaimMdBillingProfile:vi.fn()}));
import {completedPacketPreparations, packetPreparationFingerprint} from '../intakeDraftReview.service.js';
import {readNoteClaimConfiguration} from '../noteClaimConfiguration.service.js';
import {getOutputInstructionsForTool} from '../../config/clinicalNotePlanOutput.js';
import {parseNoteSections} from '../clinicalNoteSections.service.js';

it('retires only intact machine preparation for the exact signed enrollment and chart', () => {
  const create = (id, service_code, changes={}) => {
    const row={agency_id:2,client_id:12,intake_submission_id:9,id,service_code,tool_id:'intake',status:'diagnosis_pending',note_body_enc:'Synthetic text',...changes};
    row.session_context_enc=JSON.stringify({source:'intake_packet_bootstrap',originalDraftFingerprint:packetPreparationFingerprint(row)});
    return row;
  };
  const a=create(1,'90791'), b=create(2,'H0031');
  const others=[create(3,'H0031',{client_id:13}),create(4,'90791',{agency_id:3}),create(5,'90791',{intake_submission_id:10}),
    {...create(6,'H0031'), note_body_enc:'Reviewed edits'}, {...create(7,'H0031'), diagnosis_action:'confirmed'},
    {...create(8,'H0031'),session_context_enc:null}, {...create(9,'H0031'),status:'ready'}];
  const note={agency_id:2,client_id:12,preparation_id:1,session_service_code:'90791',provider_signed_at:'2026-12-11'};
  expect([...completedPacketPreparations([a,b,...others],[note])]).toEqual([1,2]);
  for(const changes of [{client_id:13},{agency_id:3},{provider_signed_at:null},{preparation_id:null},{session_service_code:'H0031'}]){
    expect(completedPacketPreparations([a,b],[{...note,...changes}]).size).toBe(0);
  }
});
it('keeps actual claim and dated session configuration separate and handles a missing billing office', async () => {
  const providers=vi.fn().mockResolvedValue({billingNpi:'provider-billing',renderingNpi:'treating-provider'}), office=vi.fn().mockResolvedValue({billingNpi:'office-billing'});
  const input={agencyId:2,sessionId:5,dateOfService:'2026-12-11',session:{provider_user_id:7,service_code:'90791'}};
  expect(await readNoteClaimConfiguration(input,{providers,office})).toEqual({billingNpi:'office-billing',renderingNpi:'treating-provider'});
  expect(providers).toHaveBeenCalledWith({agencyId:2,renderingProviderUserId:7,serviceCode:'90791',dateOfService:'2026-12-11'});
  office.mockResolvedValue(null);
  expect((await readNoteClaimConfiguration(input,{providers,office})).billingNpi).toBeNull();
  office.mockRejectedValue(new Error('unavailable'));
  expect(await readNoteClaimConfiguration(input,{providers,office})).toEqual({billingNpi:null,renderingNpi:'treating-provider'});
});
it.each(['clinical_90791_intake_plan','clinical_90791_note_aid'])('requests and parses supported medical necessity for %s', tool => {
  expect(getOutputInstructionsForTool(tool)).toContain('Medical Necessity:');
  const sections=parseNoteSections('Medical Necessity:\nDocumented functional impairment.\nTreatment Recommendations:\nFollow up next week.',{intake:true});
  expect(sections['Medical Necessity']).toBe('Documented functional impairment.');
});
