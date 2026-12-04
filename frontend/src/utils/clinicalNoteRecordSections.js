const workingSection = /^(?:session narrative|narriva compliance(?: review| results)?|compliance (?:review|results|checklist)|draft review results)$/i;

export function clinicalNoteRecordSections(sections = {}) {
  return Object.fromEntries(Object.entries(sections).filter(([title, value]) =>
    !workingSection.test(title.trim()) && typeof value === 'string' &&
    value.trim() && !/^Write this section[.…]*$/i.test(value.trim())
  ));
}

export function noteSectionKind(title) {
  const key = String(title).trim().toLowerCase();
  if (/^(?:current )?mental status(?: exam(?:ination)?)?$|^mse$/.test(key)) return 'mse';
  if (/^(?:primary )?diagnos(?:is|es)(?: on file)?$/.test(key)) return 'diagnosis';
  if (key === 'diagnostic justification') return 'justification';
  if (key === 'presenting problem') return 'presenting';
  if (/^consent (?:for services|to participate)$/.test(key)) return 'consent';
  if (key === 'medical necessity') return 'necessity';
  if (/^(?:treatment plan(?: draft| review)?|(?:treatment )?goals?(?: and objectives| \/ objectives)?|(?:goal|objective|interventions?) \d+(?:\.\d+)?|projected time(?: to completion)?(?: \d+)?|discharge plan|prescribed frequency(?: of treatment)?)$/.test(key)) return 'plan';
  return '';
}

export function orderClinicalNoteSections(sections) {
  const order = { presenting: -3, mse: -2, consent: -1, necessity: 1, diagnosis: 2, justification: 3 };
  return Object.fromEntries(Object.entries(sections).sort(([left], [right]) =>
    (order[noteSectionKind(left)] || 0) - (order[noteSectionKind(right)] || 0)));
}

export function initialAssessmentDocumentationApplies(serviceCode, assessmentKind) {
  return ['90791', 'H0031'].includes(String(serviceCode || '').toUpperCase()) && assessmentKind !== 'additional';
}

export function intakeDocumentationStatement(supervised) {
  const supervision = supervised === true ? ' The provider disclosed that they practice under supervision.' : '';
  return 'The provider reviewed the disclosure agreement, provider education and supervision status, informed consent, and practice policies with the attending participant(s).' + supervision;
}

export function applyIntakeDocumentationReview(sections, { reviewed, supervised }) {
  const { 'Objective Content': objective, ...remaining } = sections;
  const content = String(objective || '')
    .replaceAll(intakeDocumentationStatement(true), '')
    .replaceAll(intakeDocumentationStatement(false), '')
    .trim();
  return intakeObjectiveFirst(content ? { 'Objective Content': content, ...remaining } : remaining,
    reviewed === true ? intakeDocumentationStatement(supervised) : '');
}

export function intakeObjectiveFirst(sections, documentationStatement = '') {
  const { 'Objective Content': objective, ...remaining } = sections;
  const content = [objective, objective?.includes(documentationStatement) ? '' : documentationStatement].filter(Boolean).join('\n\n');
  return content ? { 'Objective Content': content, ...remaining } : sections;
}
