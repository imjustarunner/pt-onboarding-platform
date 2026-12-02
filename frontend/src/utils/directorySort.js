const directoryCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function sortDirectoryRows(rows, value, order = 'asc') {
  const direction = order === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    const leftMissing = left == null || left === '' || Number.isNaN(left);
    const rightMissing = right == null || right === '' || Number.isNaN(right);
    if (leftMissing || rightMissing) return Number(leftMissing) - Number(rightMissing);
    const comparison = typeof left === 'number' && typeof right === 'number'
      ? left - right : directoryCollator.compare(String(left), String(right));
    return comparison * direction;
  });
}
