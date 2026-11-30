import { expect, it } from 'vitest';
import { resolveIntakeDocumentStep } from '../intakeDocumentStep.js';
const templates=[{id:187,name:'Coaching agreement'},{id:287,name:'Acuerdo de coaching'}];
it('uses camel-case, legacy and embedded references only from the published template inventory',()=>{
  for(const step of [{templateId:187},{template_id:'187'},{template:{id:187}}]) {
    expect(resolveIntakeDocumentStep(step,templates).template).toBe(templates[0]);
    expect(resolveIntakeDocumentStep(step,templates,{locale:'es',translations:{187:287}}).template).toBe(templates[1]);
  }
  for(const step of [{templateId:999},{templateId:-1},{template:{id:999,html_content:'untrusted'}},{}])
    expect(resolveIntakeDocumentStep(step,templates).template).toBe(null);
  expect(resolveIntakeDocumentStep({templateId:187},templates,{locale:'es',translations:{187:999}}).template).toBe(null);
});
