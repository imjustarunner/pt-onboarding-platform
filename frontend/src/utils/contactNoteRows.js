/** Preserve the feed order, including every individual record when expanded. */
export function groupContactRows(rows, expanded = new Set()) {
  const result = [];
  let i = 0;
  while (i < rows.length) {
    const first = rows[i++];
    if (first.kind !== 'contact' || rows[i]?.kind !== 'contact') {
      result.push(first);
      continue;
    }
    const start = i - 1;
    while (rows[i]?.kind === 'contact') i++;
    const key = 'group-' + first.key;
    result.push({ key, kind: 'contact-group', count: i - start, newest: first.sortAt, oldest: rows[i - 1].sortAt });
    if (expanded.has(key)) result.push(...rows.slice(start, i));
  }
  return result;
}
