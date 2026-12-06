/** Compare clinical meaning while allowing a recorded 1–10 baseline/target edit.
 * Deliberately preserve other numbers (frequency, duration, symptom counts).
 * This identity key never replaces the full text in signed plan snapshots.
 */
export function treatmentGoalIdentity(text) {
  return String(text || '').toLowerCase().normalize('NFKC')
    .replace(/\bfrom\s+(?:10|[1-9])(?:\s*\/\s*10)?\s+(?:to|toward(?:s)?)\s+(?:10|[1-9])(?:\s*\/\s*10)?\b/g, 'from {baseline} to {target}')
    .replace(/\b(?:baseline|starting score|current score|target score|target rating)\s*(?:of|is|:|=)?\s*(?:10|[1-9])(?:\s*\/\s*10)?\b/g, phrase => phrase.replace(/(?:10|[1-9])(?:\s*\/\s*10)?$/, '{score}'))
    .replace(/\s+/g, ' ').trim();
}
