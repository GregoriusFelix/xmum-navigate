// Small geometry helpers on [lat, lng] points, shared by the turn list and the AR guide.
const R = 6371000;
const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;
export const wrap = a => ((a % 360) + 540) % 360 - 180; // -180..180

export function distance([lat1, lng1], [lat2, lng2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export function bearing([lat1, lng1], [lat2, lng2]) {
  const y = Math.sin(rad(lng2 - lng1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lng2 - lng1));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
export const cumulative = points => points.reduce((list, p, i) => [...list, i ? list[i - 1] + distance(points[i - 1], p) : 0], []);

// The nearest point on the route to `at`: how far along it lies and how far off the route `at` is.
export function progress(at, points, cum) {
  const kx = Math.cos(rad(at[0])) * R * Math.PI / 180, ky = R * Math.PI / 180;
  let best = { off: Infinity, along: 0 };
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = [(points[i][1] - at[1]) * kx, (points[i][0] - at[0]) * ky];
    const [bx, by] = [(points[i + 1][1] - at[1]) * kx, (points[i + 1][0] - at[0]) * ky];
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len2 ? Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / len2)) : 0;
    const off = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
    if (off < best.off) best = { off, along: cum[i] + t * (cum[i + 1] - cum[i]) };
  }
  return best;
}
export function pointAt(d, points, cum) {
  d = Math.min(cum[cum.length - 1], Math.max(0, d));
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < d) i++;
  const span = cum[i + 1] - cum[i];
  const t = span ? (d - cum[i]) / span : 0;
  return [points[i][0] + t * (points[i + 1][0] - points[i][0]), points[i][1] + t * (points[i + 1][1] - points[i][1])];
}

const TURN_DEG = 40;
const TURN_GAP_M = 12;
// OpenStreetMap paths have many tiny bends, so each vertex is judged over 8 m either side,
// and bends closer than 12 m count as one turn (the sharper one).
export function turns(points, cum) {
  const found = [];
  for (let k = 1; k < points.length - 1; k++) {
    const delta = wrap(bearing(points[k], pointAt(cum[k] + 8, points, cum)) - bearing(pointAt(cum[k] - 8, points, cum), points[k]));
    if (Math.abs(delta) < TURN_DEG) continue;
    const last = found[found.length - 1];
    if (last && cum[k] - last.along < TURN_GAP_M) { if (Math.abs(delta) > Math.abs(last.delta)) Object.assign(last, { along: cum[k], delta, point: points[k] }); continue; }
    found.push({ along: cum[k], delta, point: points[k] });
  }
  return found;
}

export const turnWord = delta => {
  const side = delta < 0 ? 'left' : 'right';
  if (Math.abs(delta) > 135) return `Sharp ${side}`;
  if (Math.abs(delta) < 60) return `Bear ${side}`;
  return `Turn ${side}`;
};
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassWord = b => COMPASS[Math.round(b / 45) % 8];
export const metres = m => `${Math.max(5, Math.round(m / 5) * 5)} m`;

const LANDMARK_M = 75;
// Turn-by-turn steps. Each turn is named after the nearest building within 75 m (building points are centres, so they sit well off the paths),
// because "turn left at the library" is easier to follow than a distance alone.
export function directions(points, places, destinationName) {
  if (!points || points.length < 2) return [];
  const cum = cumulative(points);
  const total = cum[cum.length - 1];
  const found = turns(points, cum).filter(t => t.along < total - 5);
  const landmark = at => {
    let best = null;
    for (const place of places) {
      const d = distance(at, place.coords);
      if (d <= LANDMARK_M && (!best || d < best.d)) best = { d, name: place.name };
    }
    return best?.name;
  };
  const stops = [0, ...found.map(t => t.along), total];
  const steps = [{ kind: 'start', text: `Head ${compassWord(bearing(points[0], pointAt(Math.min(15, total), points, cum)))}`, metres: stops[1] - stops[0], point: points[0] }];
  found.forEach((t, i) => {
    const near = landmark(t.point);
    steps.push({ kind: t.delta < 0 ? 'left' : 'right', text: near ? `${turnWord(t.delta)} near ${near}` : turnWord(t.delta), metres: stops[i + 2] - stops[i + 1], point: t.point });
  });
  steps.push({ kind: 'arrive', text: `Arrive at ${destinationName}`, metres: 0, point: points[points.length - 1] });
  return steps;
}
