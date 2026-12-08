import {mount,flushPromises} from '@vue/test-utils';
import {it,expect,vi,beforeEach} from 'vitest';
import CoveringNoteSignature from '../CoveringNoteSignature.vue';
import api from '../../../services/api.js';
vi.mock('../../../services/api.js',()=>({default:{post:vi.fn()}}));
const note={id:8,agencyId:2,isBillable:true,signingToken:'snapshot',coveringAuthority:{reviewToken:'review',writerUserId:7,renderingUserId:4}};
beforeEach(()=>vi.resetAllMocks());
it('binds the covering clinician’s personal acknowledgement and required reason to a reviewed note',async()=>{
 const w=mount(CoveringNoteSignature,{props:{note}});
 expect(w.get('button').element.disabled).toBe(true);
 await w.get('textarea').setValue('Reviewed the synthetic encounter with the treating clinician.');
 const checks=w.findAll('input');for(const box of checks)await box.setValue(true);
 api.post.mockResolvedValue({data:{ok:true,noteId:8,signedAt:'2026-12-07T10:00:00Z'}});
 await w.get('form').trigger('submit');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/medical-billing/notes/8/sign',expect.objectContaining({signingToken:'snapshot',medicalNecessityAttested:true,
  coveringAttestation:{reviewToken:'review',basis:'Reviewed the synthetic encounter with the treating clinician.',responsibilityAccepted:true}}),expect.any(Object));
 expect(w.emitted('signed')).toHaveLength(1);
});
it('shows the treatment-plan exception checkbox up front when requiresPlanException is true',async()=>{
 const w=mount(CoveringNoteSignature,{props:{note:{...note,coveringAuthority:{...note.coveringAuthority,requiresPlanException:true}}}});
 expect(w.text()).toContain('I acknowledge the documented treatment-plan exception for this note.');
 await w.get('textarea').setValue('Reviewed the synthetic encounter with the treating clinician.');
 const checks=w.findAll('input');
 expect(checks).toHaveLength(3);
 await checks[0].setValue(true);await checks[1].setValue(true);
 expect(w.get('button').element.disabled).toBe(true);
 await checks[2].setValue(true);
 expect(w.get('button').element.disabled).toBe(false);
 api.post.mockResolvedValue({data:{ok:true,noteId:8,signedAt:'2026-12-07T10:00:00Z'}});
 await w.get('form').trigger('submit');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/medical-billing/notes/8/sign',expect.objectContaining({acknowledgePlanException:true}),expect.any(Object));
});
it('shows the original writer, renderer and actual signer and closes the signing form after signature',()=>{
 const w=mount(CoveringNoteSignature,{props:{note:{...note,providerSignedAt:'2026-12-07',providerSigner:{name:'Synthetic Admin'},coveringAttestation:{writerUserId:7,signerUserId:9,renderingUserId:4,basis:'Reviewed encounter.'}}}});
 expect(w.text()).toContain('Original writer #7');expect(w.text()).toContain('clinician #4');expect(w.text()).toContain('Synthetic Admin');expect(w.find('form').exists()).toBe(false);
});
