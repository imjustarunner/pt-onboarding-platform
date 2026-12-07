import {it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(async()=>[[]])}}));
vi.mock('../../models/ClientPhiDocument.model.js',()=>({default:{findByClientId:vi.fn(),findSchoolPaperPacketsForClient:vi.fn(),findSchoolPaperPacket:vi.fn()}}));
vi.mock('../demographicsImport.service.js',()=>({decryptDemographicsPayload:value=>value}));
vi.mock('../../models/ClientSignedSchoolPacket.model.js',()=>({default:{listByClientId:vi.fn(async()=>[])}}));
vi.mock('../../models/IntakeSubmissionDocument.model.js',()=>({default:{listSignedForClient:vi.fn(async()=>[])}}));
vi.mock('../schoolPacketSections.service.js',()=>({PACKET_SECTION_KEYS:{HIPAA_NOTICE:'hipaa_notice',INFORMED_GROUP_CONSENT:'informed_group_consent',POLICY_SERVICES:'policy_services'},listPacketSectionAcknowledgementsForClient:vi.fn(async()=>[]),buildPacketSectionContext:vi.fn(),findPacketSectionAcknowledgementById:vi.fn()}));
vi.mock('../smartDisclosure.service.js',()=>({getLatestDisclosureAcknowledgement:vi.fn(async()=>null),buildSmartDisclosureContext:vi.fn(),normalizeSmartDisclosureResponse:vi.fn(),buildSmartDisclosureHtml:vi.fn()}));
import Documents from '../../models/ClientPhiDocument.model.js';
import {assembleClientChartArtifacts,renderChartArtifactView} from '../clientChartArtifacts.service.js';
import {paperReadingSnapshot} from '../paperPacketReading.service.js';
it('opens reviewed English paper enrollment answers with the escaped original, under the packet scan and agency gates',async()=>{
 const candidate={documentId:91,sourceLocale:'es',responses:[{key:'medicalInformation',label:'Medical information',sourceLocale:'es',sourceText:'Sin alergias. <script>mal</script>',englishText:'Draft.'}]};candidate.reviewedEnglishResponses={snapshotId:paperReadingSnapshot(candidate),answers:{medicalInformation:'No allergies. <script>bad</script>'},reviewedAt:'2026-11-14'};
 const client={id:4,agency_id:2,paper_packet_demo_candidate_enc:candidate},doc={id:91,client_id:4,agency_id:2,scan_status:'clean'};
 Documents.findByClientId.mockResolvedValue([doc]);Documents.findSchoolPaperPacketsForClient.mockResolvedValue([doc]);Documents.findSchoolPaperPacket.mockResolvedValue(doc);
 const result=await assembleClientChartArtifacts({clientId:4,client});expect(result.artifacts.find(item=>item.kind==='intake_responses').viewKey).toBe('paperanswers-91');
 const rendered=await renderChartArtifactView({client,viewKey:'paperanswers-91'});expect(rendered.html).toContain('No allergies. &lt;script&gt;bad&lt;/script&gt;');expect(rendered.html).toContain('Sin alergias. &lt;script&gt;mal&lt;/script&gt;');expect(rendered.html).not.toContain('<script>');
 for(const source of [{...doc,agency_id:8},{...doc,scan_status:'pending'},null]){Documents.findSchoolPaperPacket.mockResolvedValue(source);expect(await renderChartArtifactView({client,viewKey:'paperanswers-91'})).toEqual({notFound:true});}
 expect(await renderChartArtifactView({client,viewKey:'paperanswers-92'})).toEqual({notFound:true});
});
it.each(['clean','pending'])('recognizes the registered paper packet even with an arbitrary filename and keeps its scan gate (%s)',async scan=>{
 const doc={id:91,client_id:4,document_type:null,original_name:'example.pdf',scan_status:scan,uploaded_at:'2026-11-13'};
 Documents.findByClientId.mockResolvedValue([doc]);Documents.findSchoolPaperPacketsForClient.mockResolvedValue([doc]);
 const result=await assembleClientChartArtifacts({clientId:4,client:{id:4,agency_id:2}});
 const packet=result.artifacts.find(a=>a.kind==='packet');expect(packet).toMatchObject({kindLabel:'Uploaded paper packet',title:'example.pdf',viewKey:'phi-91',available:scan==='clean'});expect(packet.missing).toBeFalsy();
 expect(result.artifacts.filter(a=>a.viewKey==='phi-91')).toHaveLength(1);
 expect(result.artifacts.find(a=>a.kind==='intake_responses').title).toBe('Enrollment responses');
 expect(result.artifacts.find(a=>a.kind==='hipaa_notice').missing).toBe(true);
});

it('derives upload and signature labels from separate sources and keeps multiple unsigned uploads visible',async()=>{
 const {default:templates}=await import('../../models/IntakeSubmissionDocument.model.js');
 const source={client_id:4,agency_id:2,document_type:'other',uploaded_at:'2026-11-03'};
 Documents.findSchoolPaperPacketsForClient.mockResolvedValue([]);
 Documents.findByClientId.mockResolvedValue([
   {...source,id:41,original_name:'Consent (Signed).pdf',has_signature:'0'},
   {...source,id:42,original_name:'Disclosure.pdf'},
   {...source,id:43,original_name:'Uploaded form',storage_path:'verified/file.pdf'},
   {...source,id:44,original_name:'Another upload'}
 ]);
 templates.listSignedForClient.mockResolvedValueOnce([{id:800,signed_pdf_path:'verified/file.pdf',signed_at:'2026-11-01',document_template_name:'Verified form'}]);
 const {artifacts}=await assembleClientChartArtifacts({clientId:4,client:{id:4,agency_id:2}});
 for (const id of [41,42,44]) expect(artifacts.find(a=>a.viewKey==='phi-'+id)).toMatchObject({kind:'uploaded_document',hasSignature:false,signedAt:null});
 expect(artifacts.find(a=>a.viewKey==='phi-43')).toMatchObject({kind:'signed_form',hasSignature:true,signedAt:'2026-11-01T00:00:00.000Z',uploadedAt:'2026-11-03T00:00:00.000Z'});
 expect(artifacts.filter(a=>['phi-43','isd-800'].includes(a.viewKey))).toHaveLength(1);
});

it('limits school upload history to the supplied permitted chart files and preserves recorded dates',async()=>{
 const {scopedSchoolUploadArtifacts}=await import('../clientChartArtifacts.service.js');
 const doc={id:8,client_id:4,agency_id:2,document_title:'Consent (Signed).pdf',uploaded_at:'2026-12-01T08:00:00Z'};
 const result=scopedSchoolUploadArtifacts([doc,{...doc,id:9,client_id:5},{...doc,id:10,agency_id:3},{...doc,id:11,removed_at:'2026-12-02'},{...doc,id:12,quarantine_path:'held'}],{id:4,agency_id:2});
 expect(result.packets).toEqual([]);
 expect(result.artifacts).toHaveLength(1);
 expect(result.artifacts[0]).toMatchObject({viewKey:'phi-8',hasSignature:false,signedAt:null,source:'phi'});
});
