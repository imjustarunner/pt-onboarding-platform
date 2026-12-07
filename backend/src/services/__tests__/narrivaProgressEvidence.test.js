import { describe, it, expect, vi } from 'vitest';
import { reviewProgressEvidence, progressEvidenceEnabled } from '../narrivaProgressEvidence.service.js';
import { TRANSCRIPT_FIDELITY_INSTRUCTIONS } from '../../config/clinicalNotePlanOutput.js';

const narrative = [
  'Provider: What evidence supports the thought that everyone will laugh?',
  'Client: One person laughed last week. Most people did not.',
  'Provider: What is another possible interpretation?',
  'Client: They might have been talking to a friend.',
  'Provider: We could try a role-play next time. We did not do one today.'
].join('\n');
const text = 'Objective: The client considered another interpretation.\nInterventions: Cognitive restructuring, role-play';
const cite = (id, quote) => ({ sourceId: id, quote });
const current = () => ({
  materialOmission: false,
  items: [
    { id: 1, status: 'supported', citations: [cite(4, 'They might have been talking to a friend.')] },
    { id: 2, status: 'inferred', citations: [cite(1, 'What evidence supports the thought'), cite(3, 'another possible interpretation')] },
    { id: 3, status: 'unsupported', citations: [] }
  ], suggestions: []
});
const review = (response, overrides = {}) => reviewProgressEvidence({ text, narrative,
  privacyContext: { redact: async s => s, restore: s => s },
  model: vi.fn(async () => ({ text: JSON.stringify(response), finishReason: 'STOP' })), ...overrides });

describe('source comparison for generated progress notes', () => {
  it('retains an inferred technique grounded in multiple turns without requiring its name in the transcript', async () => {
    const result = await review(current());
    expect(narrative.toLowerCase()).not.toContain('cognitive restructuring');
    expect(result.text).toContain('Interventions:\nCognitive restructuring');
    expect(result.text).not.toContain('role-play');
    expect(result.evidence.entries[1]).toMatchObject({ basis:'inferred', citations:[{line:1},{line:3}] });
    expect(TRANSCRIPT_FIDELITY_INSTRUCTIONS).toContain('Infer clinical techniques');
  });
  it('keeps an ambiguous technique outside the note with a source pointer for a clinician decision', async () => {
    const data=current();
    data.items[1].status='possible';
    const result=await review(data);
    expect(result.text).not.toContain('Cognitive restructuring');
    expect(result.evidence.suggestions).toMatchObject([{label:'Cognitive restructuring',citations:[{line:1},{line:3}]}]);
  });
  it('offers a plausible technique missed by the writer without inserting it', async () => {
    const data=current();
    data.suggestions=[{label:'Guided discovery',citations:[cite(3,'another possible interpretation')]}];
    const result=await review(data);
    expect(result.text).not.toContain('Guided discovery');
    expect(result.evidence.suggestions[0].label).toBe('Guided discovery');
  });
  it.each([
    ['missing item',r=>r.items.pop()], ['duplicate ID',r=>r.items[1].id=1], ['foreign ID',r=>r.items[0].id=9],
    ['invalid source',r=>r.items[1].citations[0].sourceId=20], ['invented quote',r=>r.items[0].citations[0].quote='The session was perfect.'],
    ['empty quote',r=>r.items[0].citations[0].quote=''], ['unattributed statement',r=>r.items[0].status='uncertain'],
    ['fabricated statement outside the intervention list',r=>r.items[0].status='unsupported'],
    ['missing material fact',r=>r.materialOmission=true], ['malformed status',r=>r.items[0].status='probably'],
    ['incomplete suggestion',r=>r.suggestions=[{label:'Technique',citations:[]}]], ['unbounded suggestion',r=>r.suggestions=Array(9).fill({})]
  ])('withholds output for %s',async (_name, mutate)=>{const data=current();mutate(data);await expect(review(data)).rejects.toHaveProperty('code','NARRIVA_SOURCE_REVIEW_REQUIRED');});
  it('forbids chart history as proof of a current intervention',async()=>{
    const data=current();data.items[1].citations=[cite(6,'Cognitive restructuring')];
    await expect(review(data,{clinicalContext:{presentingProblem:'Cognitive restructuring was used before.'}})).rejects.toHaveProperty('status',422);
  });
  it('preserves the end of a full transcript beyond the old 12,000 character boundary',async()=>{
    const long=['Client: discussed a recent event.\n'.repeat(450),narrative].join('');
    const model=vi.fn(async({prompt})=>{expect(prompt).toContain('We did not do one today.');const r=current();for(const item of r.items) for(const c of item.citations)c.sourceId+=450;return{text:JSON.stringify(r),finishReason:'STOP'};});
    expect((await review(null,{model,narrative:long})).evidence.entries[1].citations[1].line).toBe(453);
  });
  it('aborts on malformed or truncated review and checks only supported tool IDs when enabled',async()=>{
    await expect(review(null,{model:async()=>({text:'{}',finishReason:'MAX_TOKENS'})})).rejects.toHaveProperty('status',502);
    vi.stubEnv('NARRIVA_PROGRESS_SOURCE_REVIEW','true');
    try {expect(progressEvidenceEnabled('clinical_psychotherapy_note')).toBe(true);expect(progressEvidenceEnabled('clinical_individual_plan')).toBe(false);}
    finally{vi.unstubAllEnvs();}
  });
});
