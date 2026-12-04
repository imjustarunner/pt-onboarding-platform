import { readFileSync } from 'node:fs';

export function decisionPackage() {
  const p = JSON.parse(readFileSync(new URL('../__fixtures__/pilot.json', import.meta.url), 'utf8'));
  p.schemaVersion = 'plotline.training-package/1.1';
  p.packageVersion = '1.1.0';
  p.presentation.lessons[0].blocks.unshift({
    id: 'first-response-explorer', type: 'decision_explorer', provenance: 'proposed',
    title: 'Explore the first response',
    context: 'A fictional session presents an immediate safety concern.',
    prompt: 'Which response follows the supplied source?',
    options: [
      { id: 'seek-help', label: 'Obtain emergency help using the actual location.', feedbackTitle: 'Follow the source response', feedback: 'The source places immediate safety and emergency help first.', sourceSlug: 'safety-and-purpose', feedbackTone: 'affirm' },
      { id: 'wait-for-message', label: 'Wait for an app message before acting.', feedbackTitle: 'Revisit the source', feedback: 'The source says emergency help must not wait for app messages or approval.', sourceSlug: 'safety-and-purpose', feedbackTone: 'redirect' }
    ],
    takeaway: 'Practice choices do not replace the required source reading or its reflection.'
  });
  return p;
}
