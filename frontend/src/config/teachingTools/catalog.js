export const ids = Object.freeze({
  line: 'math.number.number-line',
  fractions: 'math.fractions.tiles',
  pegs: 'math.geometry.geoboard',
  counters: 'math.number.two-sided-counters',
  table: 'math.stats.data-table',
  labels: 'universal.activity.labels',
  timer: 'study.core.timer',
  sounds: 'reading.phonics.sound-boxes',
  blocks: 'math.number.base-ten',
});

export const modes = {
  demonstrate: 'Demonstrate · I do',
  collaborate: 'Collaborate · We do',
  practice: 'Practice · You do',
  assess: 'Assess',
};

export const tools = [
  [ids.sounds,'Sound boxes','Reading','Phonics',0,3,'phonemes, graphemes, digraphs, blending','Move one sound counter or grapheme into each box.'],
  [ids.blocks,'Base ten blocks','Mathematics','Place value',1,5,'units, tens, hundreds, thousands, regrouping','Build a quantity and trade ten smaller blocks for the next place.'],
  [
    ids.table,
    'Data table',
    'Mathematics',
    'Statistics',
    0,
    12,
    'spreadsheet, values, observations, table, bar chart',
    'Record observations and see a linked chart update.',
  ],
  [
    ids.labels,
    'Drag-and-drop labels',
    'Universal activities',
    'Diagrams',
    0,
    12,
    'labels, tag, drag drop, hotspot, annotation',
    'Place labels on targets and keep the labels attached when targets move.',
  ],
  [
    ids.line,
    'Number line',
    'Mathematics',
    'Number sense',
    0,
    12,
    'jumps, integers, inequalities, fractions, skip counting',
    'Place a marker and trace jumps along a transparent axis.',
  ],
  [
    ids.fractions,
    'Fraction tiles',
    'Mathematics',
    'Fractions',
    3,
    5,
    'fraction strips, equivalent fractions, bars, circles, squares',
    'Compose and compare fractions using equal-sized wholes.',
  ],
  [
    ids.pegs,
    'Geoboard',
    'Mathematics',
    'Geometry',
    3,
    6,
    'geo board, rubber bands, polygons, perimeter, area',
    'Stretch bands between pegs to build and measure shapes.',
  ],
  [
    ids.counters,
    'Two-sided counters',
    'Mathematics',
    'Number sense',
    0,
    5,
    'chips, counting, addition, subtraction, red yellow counters',
    'Build two groups or flip counters to model subtraction.',
  ],
  [
    ids.timer,
    'Sand timer',
    'Study skills',
    'Time management',
    0,
    12,
    'visual countdown timer, focus, break, time management',
    'Share a countdown for practice or a break.',
  ],
].map(([id, title, subject, category, min, max, aliases, description]) => ({
  id,
  title,
  subject,
  category,
  min,
  max,
  aliases,
  description,
  version: 1,
}));

const normalize = (text) =>
  String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
export function gradeNumber(value) {
  const normalized = normalize(value);
  if (['k', 'kindergarten'].includes(normalized)) return 0;
  const match = /^(?:grade\s*)?(\d{1,2})(?:st|nd|rd|th)?$/.exec(normalized);
  return match && Number(match[1]) <= 12 ? Number(match[1]) : null;
}
export function searchTools({
  query = '',
  grade = '',
  skill = '',
  subject = '',
  category = '',
  sort = 'recommended',
  favorites = [],
  recent = [],
} = {}) {
  const search = normalize(query);
  const level = gradeNumber(grade);
  const objective = normalize(skill)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
  return tools
    .filter((tool) => (!subject || tool.subject === subject) && (!category || tool.category === category))
    .map((tool) => {
      const keywords = normalize([tool.title, tool.aliases, tool.category, tool.subject].join(' '));
      const match = objective.some((word) => keywords.includes(word.replace(/s$/, '')));
      const gradeMatch = level !== null && level >= tool.min && level <= tool.max;
      const exact = [tool.title, ...tool.aliases.split(', ')].some((a) => normalize(a) === search);
      const matches = search
        .split(/\s+/)
        .every((term) => (keywords + ' ' + normalize(tool.description)).includes(term));
      return {
        ...tool,
        matches,
        gradeMatch,
        score: (exact ? 100 : 0) + (match ? 45 : 0) + (gradeMatch ? 25 : 0),
        reason: match ? 'Matches learning focus' : gradeMatch ? 'Recommended for this grade' : '',
      };
    })
    .filter((t) => t.matches)
    .sort((a, b) => {
      if (sort === 'az') return a.title.localeCompare(b.title);
      if (sort === 'za') return b.title.localeCompare(a.title);
      if (sort === 'recent')
        return recent.lastIndexOf(b.id) - recent.lastIndexOf(a.id) || a.title.localeCompare(b.title);
      return (
        b.score - a.score ||
        Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)) ||
        a.title.localeCompare(b.title)
      );
    });
}
export const fractionColors = [
  '#d95d62',
  '#e89a42',
  '#e4c34e',
  '#76b875',
  '#43b4ae',
  '#5a95cf',
  '#7379cc',
  '#a17bc9',
  '#d879a3',
  '#da805e',
  '#7694ad',
  '#a5af65',
];
