export function bandMeasurements(pegs, size) {
  // Invalid/restored legacy data must not produce NaN labels or crash a lesson.
  if (!Array.isArray(pegs) || !Number.isInteger(size) || size < 2 ||
      pegs.some(id => !Number.isInteger(id) || id < 0 || id >= size * size))
    return { length: 0, area: null };
  if (pegs.length < 2) return { length: 0, area: null };
  const pts = pegs.map((id) => [id % size, Math.floor(id / size)]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const between = (a, b, c) =>
    c[0] >= Math.min(a[0], b[0]) &&
    c[0] <= Math.max(a[0], b[0]) &&
    c[1] >= Math.min(a[1], b[1]) &&
    c[1] <= Math.max(a[1], b[1]);
  function intersect(a, b, c, d) {
    const [p, q, r, s] = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)];
    return (
      (p * q < 0 && r * s < 0) ||
      (!p && between(a, b, c)) ||
      (!q && between(a, b, d)) ||
      (!r && between(c, d, a)) ||
      (!s && between(c, d, b))
    );
  }
  let length = 0,
    twiceArea = 0,
    simple = new Set(pegs).size === pegs.length;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
    twiceArea += a[0] * b[1] - b[0] * a[1];
    for (let j = i + 2; j < pts.length; j++)
      if (!(i === 0 && j === pts.length - 1) && intersect(a, b, pts[j], pts[(j + 1) % pts.length]))
        simple = false;
  }
  if (pts.length === 2) return { length: length / 2, area: null };
  return { length, area: simple && twiceArea !== 0 ? Math.abs(twiceArea) / 2 : null };
}
