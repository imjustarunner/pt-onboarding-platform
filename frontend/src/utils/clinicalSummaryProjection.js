// A blank template describes available fields, not recorded clinical evidence.
export function hasRecordedClinicalValue(value) {
  if (value == null) return false;
  if (typeof value === 'boolean' || typeof value === 'number') return true;
  if (Array.isArray(value)) return value.some(hasRecordedClinicalValue);
  if (typeof value === 'object') return Object.values(value).some(hasRecordedClinicalValue);
  return !['', '-', '—', '–'].includes(String(value).trim());
}

export function recordedClinicalCounts(sections = []) {
  let responses = 0;
  let populatedSections = 0;
  let goals = 0;
  for (const section of sections || []) {
    const answered = (section?.fields || []).filter(field => hasRecordedClinicalValue(field?.value)).length;
    responses += answered;
    if (answered) populatedSections += 1;
    if (/goal/i.test(String(section?.title || ''))) goals += answered;
  }
  return { responses, populatedSections, goals };
}

function medicationCommentText(html) {
  // Parse into inert template content and return text only; never insert chart
  // comments as active HTML into the summary.
  const template = document.createElement('template');
  template.innerHTML = String(html || '').replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n');
  template.content.querySelectorAll('script, style, iframe, object').forEach(node => node.remove());
  return String(template.content.textContent || '').trim();
}

export function clinicalSummaryKeyInformation(enrollmentItems = [], chartMedications = null) {
  const result = (enrollmentItems || []).filter(item => hasRecordedClinicalValue(item?.value))
    .map(item => ({ ...item }));
  // Preserve enrollment evidence with its source label. Only the chart endpoint
  // supplies current chart medication entries; neither source is silently edited.
  for (const item of result) {
    if (/medication|medicine/i.test(String(item.label))) item.label = 'Medications reported at enrollment';
  }
  if (chartMedications && Array.isArray(chartMedications.items)) {
    const rows = chartMedications.items.filter(item => hasRecordedClinicalValue(item?.name));
    result.unshift({
      label: 'Medications in chart',
      value: rows.length ? rows.map(item => [item.name, item.dose, item.frequency, item.route,
        item.prescriber ? `Prescriber: ${item.prescriber}` : ''].filter(hasRecordedClinicalValue).join(' · ')).join('\n')
        : 'No medication entries recorded.'
    });
    const comments = medicationCommentText(chartMedications.commentsHtml);
    if (hasRecordedClinicalValue(comments)) result.push({ label: 'Medication comments in chart', value: comments });
  }
  return result;
}
