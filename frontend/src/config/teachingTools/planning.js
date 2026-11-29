import { gradeNumber, modes, tools } from './catalog.js';

export function plannedActivities(entries) {
  if (!Array.isArray(entries) || entries.length > 60) throw new Error('Choose up to 60 activities per goal.');
  const used = new Set();
  return entries
    .map((entry) => {
      const day = entry?.day;
      if (
        typeof day !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        Number.isNaN(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day
      )
        throw new Error('Choose a valid lesson date.');
      if (!tools.some((t) => t.id === entry.toolId) || !Object.hasOwn(modes, entry.mode))
        throw new Error('Choose an available tool and instruction mode.');
      const key = [day, entry.toolId, entry.mode].join('/');
      if (used.has(key)) throw new Error('This tool and mode are already planned for that day.');
      used.add(key);
      const grade = gradeNumber(entry.instructionalGrade);
      if (entry.instructionalGrade != null && grade === null)
        throw new Error('Choose an instructional grade from kindergarten through grade 12.');
      return {
        day,
        toolId: entry.toolId,
        mode: entry.mode,
        ...(grade === null ? {} : { instructionalGrade: grade }),
      };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

export function suggestedMode(rating) {
  if (['secure', 'mastered', 'generalized'].includes(rating)) return 'assess';
  if (rating === 'nearly_secure') return 'practice';
  if (rating === 'developing') return 'collaborate';
  return 'demonstrate';
}
