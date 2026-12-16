// Builds design/indoor-map-guide.html: static SVG drawn from the same sample geometry the app uses.
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2];
const S = 14, PAD = 28;
const px = v => v * S;
const W = px(64) + PAD * 2, H = px(22) + PAD * 2;

const ICONS = {
  lift: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 9.5 3-3 3 3M9 14.5l3 3 3-3"/>',
  stairs: '<path d="M4 20h5v-5h5v-5h6V5"/>',
};
const NORTH = [[0, 8], [8, 20], [20, 32], [32, 44], [44, 56], [56, 64]];
const SOUTH = [[0, 8], [8, 20], [20, 26], [26, 38], [38, 50], [50, 64]];

function wrap(text, maxPx) {
  const lines = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last && (last + ' ' + word).length * 6.7 <= maxPx) lines[lines.length - 1] = last + ' ' + word;
    else lines.push(word);
  }
  return lines.slice(0, 2);
}

function floor(f, special = {}) {
  const rooms = [];
  NORTH.forEach(([a, b], i) => {
    const kind = i === 0 ? 'toilet' : i === 5 ? 'stairs' : 'room';
    rooms.push({ a, b, y1: 0, y2: 9, kind, name: special[`n${a}`] || null });
  });
  SOUTH.forEach(([a, b], i) => {
    const kind = i === 0 ? 'lift' : 'room';
    rooms.push({ a, b, y1: 13, y2: 22, kind, name: special[`s${a}`] || null });
  });
  let n = 1;
  for (const r of rooms) if (r.kind === 'room' && !r.name) r.name = `Room ${f}.${String(n++).padStart(2, '0')}`;
  return rooms;
}

const g = (x, y) => [PAD + px(x), PAD + px(y)];

function service(kind, cx, cy) {
  const inner = kind === 'toilet'
    ? `<text class="svc-text" x="${cx}" y="${cy + 3.5}">WC</text>`
    : `<g class="svc-icon" transform="translate(${cx - 8} ${cy - 8}) scale(${16 / 24})">${ICONS[kind]}</g>`;
  return `<g class="svc"><circle cx="${cx}" cy="${cy}" r="13"/>${inner}</g>`;
}

function label(r, cls = '') {
  const [cx] = g((r.a + r.b) / 2, 0);
  const cy = g(0, (r.y1 + r.y2) / 2)[1];
  const lines = wrap(r.name, px(r.b - r.a) - 8);
  const lh = 15, top = cy - ((lines.length - 1) * lh) / 2 + 4;
  return `<text class="label${cls}" x="${cx}" y="${top}">${lines.map((l, i) => `<tspan x="${cx}" dy="${i ? lh : 0}">${l}</tspan>`).join('')}</text>`;
}

function plan(rooms, { selected, route, pill, connectorPill, start, title }) {
  const WP = W + 76;
  const parts = [`<rect class="land" x="0" y="0" width="${WP}" height="${H}"/>`];
  const [sx, sy] = g(0, 0);
  parts.push(`<rect class="shell" x="${sx}" y="${sy}" width="${px(64)}" height="${px(22)}"/>`);
  for (const r of rooms) {
    const [x, y] = g(r.a, r.y1);
    const cls = r.name === selected ? 'room is-selected' : `room is-${r.kind}`;
    parts.push(`<rect class="${cls}" x="${x}" y="${y}" width="${px(r.b - r.a)}" height="${px(r.y2 - r.y1)}"/>`);
  }
  if (route) {
    const pts = route.map(([x, y]) => g(x, y).join(',')).join(' ');
    parts.push(`<polyline class="route-base" points="${pts}"/><polyline class="route-dots" points="${pts}"/>`);
  }
  for (const r of rooms) {
    const [cx, cy] = g((r.a + r.b) / 2, (r.y1 + r.y2) / 2);
    if (['toilet', 'lift', 'stairs'].includes(r.kind)) parts.push(service(r.kind, cx, cy));
    else parts.push(label(r, r.name === selected ? ' is-selected' : ''));
  }
  if (pill) {
    const [x, y] = g(...pill.at), w = pill.text.length * 7.4 + 24;
    parts.push(`<g class="pill${pill.dark ? ' is-connector' : ''}"><rect x="${x - w / 2}" y="${y - 12 - 28}" width="${w}" height="28" rx="14"/><text x="${x}" y="${y - 21}">${pill.text}</text></g>`);
  }
  if (connectorPill) {
    const [x, y] = g(...connectorPill.at), w = connectorPill.text.length * 7.4 + 24;
    parts.push(`<g class="pill is-connector"><rect x="${x - w / 2}" y="${y - 12 - 28}" width="${w}" height="28" rx="14"/><text x="${x}" y="${y - 21}">${connectorPill.text}</text></g>`);
  }
  if (route && !connectorPill) {
    const [x, y] = g(...route.at(-1));
    parts.push(`<g class="pin" transform="translate(${x} ${y})"><path d="M0 0C-3 -5 -11 -10 -11 -18A11 11 0 1 1 11 -18C11 -10 3 -5 0 0Z"/><circle cy="-18" r="4.5"/></g>`);
  }
  if (start) {
    const [x, y] = g(...start);
    parts.push(`<g class="start"><circle cx="${x}" cy="${y}" r="15"/><circle cx="${x}" cy="${y}" r="11"/></g>`);
  }
  return `<svg viewBox="0 0 ${WP} ${H}" role="img" aria-label="${title}">${parts.join('')}</svg>`;
}

const floor1 = floor('1', { n32: 'Sample Student Affairs Office', s26: 'Study area' });
const office = 'Sample Student Affairs Office';
const finished = plan(floor1, { selected: office, route: [[60, 9], [60, 11], [38, 11], [38, 9]], pill: { at: [49, 11], text: '1 min (67 m)' }, title: 'Sample Floor 1 as the app shows it: a dotted red route from the stairs to the Sample Student Affairs Office, which is tinted red.' });
const floorG = floor('G', { n20: 'Sample Lecture Room', s26: 'Entrance lobby' });
floorG.find(r => r.name === 'Entrance lobby').kind = 'lobby';
const groundFinished = plan(floorG, { route: [[32, 22], [32, 13], [32, 11], [60, 11], [60, 9]], connectorPill: { at: [60, 9], text: 'Stairs to Floor 1' }, start: [32, 22], title: 'Sample Ground floor as the app shows it: the route starts at the main entrance and runs along the corridor to the stairs.' });

// Construction view: what to trace. Grid every metre, darker every 5.
function construction() {
  const parts = [`<rect class="c-paper" x="-28" y="-28" width="${W + 56}" height="${H + 56}"/>`];
  for (let x = 0; x <= 64; x++) { const [gx] = g(x, 0); parts.push(`<line class="${x % 5 ? 'c-grid' : 'c-grid is-5'}" x1="${gx}" y1="${PAD}" x2="${gx}" y2="${PAD + px(22)}"/>`); }
  for (let y = 0; y <= 22; y++) { const [, gy] = g(0, y); parts.push(`<line class="${y % 5 ? 'c-grid' : 'c-grid is-5'}" x1="${PAD}" y1="${gy}" x2="${PAD + px(64)}" y2="${gy}"/>`); }
  for (const r of floorG) { const [x, y] = g(r.a, r.y1); parts.push(`<rect class="c-room" x="${x}" y="${y}" width="${px(r.b - r.a)}" height="${px(r.y2 - r.y1)}"/>`); }
  const [ox, oy] = g(0, 0);
  parts.push(`<rect class="c-shell" x="${ox}" y="${oy}" width="${px(64)}" height="${px(22)}"/>`);
  const doorsN = NORTH.map(([a, b]) => (a + b) / 2), doorsS = SOUTH.map(([a, b]) => (a + b) / 2);
  const hall = [...new Set([...doorsN, ...doorsS])].sort((a, b) => a - b);
  const line = (a, b, cls = 'c-edge') => { const [x1, y1] = g(...a), [x2, y2] = g(...b); return `<line class="${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; };
  for (let i = 1; i < hall.length; i++) parts.push(line([hall[i - 1], 11], [hall[i], 11]));
  doorsN.forEach(x => parts.push(line([x, 9], [x, 11])));
  doorsS.forEach(x => parts.push(line([x, 13], [x, 11])));
  parts.push(line([32, 13], [32, 22]));
  hall.forEach(x => { const [cx, cy] = g(x, 11); parts.push(`<circle class="c-hall" cx="${cx}" cy="${cy}" r="4.5"/>`); });
  [...doorsN.map(x => [x, 9]), ...doorsS.map(x => [x, 13])].forEach(([x, y]) => {
    const [cx, cy] = g(x, y);
    if ((x === 60 && y === 9) || (x === 4 && y === 13)) parts.push(`<rect class="c-connector" x="${cx - 7}" y="${cy - 7}" width="14" height="14" rx="2"/>`);
    else parts.push(`<circle class="c-door" cx="${cx}" cy="${cy}" r="5"/>`);
  });
  const [ex, ey] = g(32, 22);
  parts.push(`<path class="c-entrance" d="M${ex} ${ey - 9}L${ex + 9} ${ey}L${ex} ${ey + 9}L${ex - 9} ${ey}Z"/>`);
  // Axis and origin.
  parts.push(`<g class="c-axis"><circle cx="${ox}" cy="${oy}" r="4"/><path d="M${ox} ${oy - 14}h46m-6 -5l6 5l-6 5"/><path d="M${ox - 14} ${oy}v46m-5 -6l5 6l5 -6"/><text x="${ox + 50}" y="${oy - 10}">x</text><text x="${ox - 22}" y="${oy + 60}">y</text></g>`);
  // Numbered callouts, keyed to the list beside the figure.
  const callouts = [[0, 0, 1, -14, -14], [26, 4.5, 2, 0, 0], [50, 9, 3, 16, -16], [44, 11, 4, 0, 20], [60, 9, 5, 18, -18], [32, 22, 6, 22, 16]];
  for (const [x, y, n, dx, dy] of callouts) {
    const [cx, cy] = g(x, y);
    const tx = cx + dx + (n === 1 ? -6 : 0), ty = cy + dy + (n === 1 ? -6 : 0);
    parts.push(`<g class="c-callout"><circle cx="${tx}" cy="${ty}" r="13"/><text x="${tx}" y="${ty + 4.5}">${n}</text></g>`);
  }
  return `<svg viewBox="-28 -28 ${W + 56} ${H + 56}" role="img" aria-label="Construction drawing of the sample Ground floor on a one-metre grid, with room outlines, door points, corridor path points, lift and stairs points, and the entrance point, numbered 1 to 6.">${parts.join('')}</svg>`;
}

const ROWS = [
  ['Map background', '#EDF1F9', '#27354F', 'None', 'Everything around the building.'],
  ['Building outline', '#DBE3F3', '#334565', '2 px, #7F8FAD (dark #7D8FB0)', 'Outer walls. The corridor is this fill showing between rooms, so do not draw the corridor as a room.'],
  ['Rooms', '#FFFFFF', '#1A263C', '1 px, #7F8FAD', 'Offices, classrooms, labs, study areas.'],
  ['Toilets, lift, stairs', '#DBE3F3', '#334565', '1 px, #7F8FAD', 'Same tone as the outline, so they read as service space. A symbol sits in the middle instead of a name.'],
  ['Entrance lobby', '#DBE3F3', '#334565', '1 px, #7F8FAD at 50%', 'Reads as part of the corridor, because people walk through it.'],
  ['Chosen room', '#FFDFD9', '#602A24', '2 px, #D6362B (dark #FF6B5C)', 'Only the app paints this, when someone picks the room. Draw every room white.'],
  ['Room names', '#55647F', '#AEBBD3', 'Inter Medium 12 px', 'Centred, up to two lines. The chosen room switches to Inter Bold in #14284B (dark #EEF2F9).'],
  ['Route', '#D6362B', '#D6362B', '6 px round dots every 11 px, on a 10 px casing', 'Casing is #FFFFFF (dark #1A263C). The app draws the route; never draw it into a floor plan.'],
  ['Start point', '#19325E', '#67AAED', '22 px dot, 4 px white ring', 'Where the person is starting: an entrance or a lift.'],
  ['Floor-change label', '#19325E', '#223F78', 'Poppins SemiBold 13 px, white text', 'Pill on the last point before a lift or stairs, e.g. "Stairs to Floor 1".'],
  ['Time label', '#FFFFFF', '#1A263C', 'Poppins SemiBold 13 px, #14284B text', 'Pill over the middle of the last leg, e.g. "1 min (67 m)".'],
];
const tableRows = ROWS.map(([name, light, dark, stroke, note], i) => `<tr><td class="num">${i + 1}</td><th scope="row">${name}</th><td><span class="chip" style="--c:${light}"></span><code>${light}</code></td><td><span class="chip" style="--c:${dark}"></span><code>${dark}</code></td><td>${stroke}</td><td>${note}</td></tr>`).join('');

const svcSpec = ['toilet', 'lift', 'stairs'].map(k => `<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">${service(k, 20, 20)}</svg>`);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Indoor map drawing guide | XMUM Navigate</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Poppins:wght@500;600;700&display=swap" rel="stylesheet">
<style>
/* Same tokens as frontend/src/tokens.css, so the guide and the app cannot drift apart in colour. */
:root {
  --paper: oklch(1 0 0); --paper-2: oklch(0.957 0.012 264.5); --paper-3: oklch(0.915 0.023 264.5);
  --ink: oklch(0.281 0.070 260.8); --muted: oklch(0.501 0.047 262.1); --edge: oklch(0.648 0.049 262.9);
  --rule: oklch(0.3 0.07 262 / 0.14); --navy: oklch(0.323 0.084 260.8); --route: oklch(0.579 0.198 29);
  --font-body: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; --font-display: 'Poppins', var(--font-body);
  --shadow-float: 0 4px 16px rgb(20 40 75 / 14%);
  color-scheme: light;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 400 16px/1.6 var(--font-body); }
:focus-visible { outline: 2px solid var(--navy); outline-offset: 3px; }
main { max-width: 1120px; margin: 0 auto; padding: 0 24px 96px; }
header { max-width: 1120px; margin: 0 auto; padding: 32px 24px 0; }
.wordmark { display: inline-flex; align-items: center; gap: 10px; color: var(--ink); font: 700 18px/1 var(--font-display); text-decoration: none; }
.wordmark span { color: var(--muted); font-weight: 500; }
h1, h2, h3 { font-family: var(--font-display); line-height: 1.2; margin: 0; }
h1 { margin-top: 48px; font-size: clamp(2rem, 4vw, 3rem); letter-spacing: -.03em; max-width: 18ch; }
.lede { max-width: 62ch; margin: 16px 0 0; color: var(--muted); font-size: 18px; }
.note { display: inline-flex; gap: 8px; margin: 20px 0 0; padding: 10px 14px; border-radius: 12px; background: var(--paper-2); font-size: 14px; }
section { margin-top: 88px; }
section > h2 { font-size: 26px; }
section > p { max-width: 64ch; margin: 10px 0 0; color: var(--muted); }
.step { display: block; margin-bottom: 8px; color: var(--muted); font: 600 14px/1 var(--font-display); }

/* Plan figures. Light is the app's default; the dark copy shows what the same drawing becomes. */
.figures { display: grid; gap: 20px; margin-top: 28px; }
figure { margin: 0; }
.frame { position: relative; overflow: hidden; border-radius: 24px; border: 1px solid var(--rule); }
.frame svg { display: block; width: 100%; height: auto; }
figcaption { margin-top: 10px; color: var(--muted); font-size: 14px; }
figcaption strong { color: var(--ink); }
.floors { position: absolute; right: 1.4%; top: 50%; translate: 0 -50%; display: flex; flex-direction: column; padding: 4px; border-radius: 26px; background: var(--p-paper); box-shadow: var(--p-float); }
.floors span { position: relative; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 999px; color: var(--p-ink); font: 600 14px/1 var(--font-display); }
.floors .on { background: var(--p-navy); color: #fff; }
.floors i { position: absolute; top: 6px; right: 6px; width: 7px; height: 7px; border-radius: 50%; background: var(--route); box-shadow: 0 0 0 2px var(--p-paper); }
.floors .on i { box-shadow: 0 0 0 2px var(--p-navy); }

.plan { --p-land: #EDF1F9; --p-shell: #DBE3F3; --p-paper: #FFFFFF; --p-edge: #7F8FAD; --p-label: #55647F; --p-ink: #14284B; --p-sel: #FFDFD9; --p-sel-edge: #D6362B; --p-navy: #19325E; --p-start: #19325E; --p-float: var(--shadow-float); }
.plan.is-dark { --p-land: #27354F; --p-shell: #334565; --p-paper: #1A263C; --p-edge: #7D8FB0; --p-label: #AEBBD3; --p-ink: #EEF2F9; --p-sel: #602A24; --p-sel-edge: #FF6B5C; --p-navy: #223F78; --p-start: #67AAED; --p-float: 0 0 0 1px oklch(1 0 0 / .14); }
.plan .land { fill: var(--p-land); }
.plan .shell { fill: var(--p-shell); stroke: var(--p-edge); stroke-width: 2; }
.plan .room { fill: var(--p-paper); stroke: var(--p-edge); stroke-width: 1; }
.plan .room.is-toilet, .plan .room.is-lift, .plan .room.is-stairs { fill: var(--p-shell); }
.plan .room.is-lobby { fill: var(--p-shell); stroke-opacity: .5; }
.plan .room.is-selected { fill: var(--p-sel); stroke: var(--p-sel-edge); stroke-width: 2; }
.plan .label { fill: var(--p-label); font: 500 12px var(--font-body); text-anchor: middle; }
.plan .label.is-selected { fill: var(--p-ink); font-weight: 700; }
.svc circle { fill: var(--p-paper, #fff); stroke: var(--p-edge, #7F8FAD); stroke-opacity: .35; }
.svc-icon { fill: none; stroke: var(--p-label, #55647F); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.svc-text { fill: var(--p-label, #55647F); font: 700 10px var(--font-body); text-anchor: middle; }
.plan .route-base { fill: none; stroke: var(--p-paper); stroke-width: 10; stroke-linecap: round; stroke-linejoin: round; }
.plan .route-dots { fill: none; stroke: var(--route); stroke-width: 6; stroke-dasharray: 0 11; stroke-linecap: round; stroke-linejoin: round; }
.plan .pill rect { fill: var(--p-paper); filter: drop-shadow(0 4px 8px rgb(20 40 75 / .18)); }
.plan.is-dark .pill rect { filter: none; stroke: oklch(1 0 0 / .14); }
.plan .pill text { fill: var(--p-ink); font: 600 13px var(--font-display); text-anchor: middle; }
.plan .pill.is-connector rect { fill: var(--p-navy); }
.plan .pill.is-connector text { fill: #fff; }
.plan .pin path { fill: var(--route); } .plan .pin circle { fill: #fff; }
.plan .start circle:first-child { fill: var(--p-paper); } .plan .start circle:last-child { fill: var(--p-start); }

/* Colour table. */
.table-wrap { margin-top: 28px; overflow-x: auto; border: 1px solid var(--rule); border-radius: 20px; }
table { width: 100%; min-width: 820px; border-collapse: collapse; font-size: 14px; }
th, td { padding: 14px 16px; text-align: left; vertical-align: top; border-top: 1px solid var(--rule); }
thead th { border-top: 0; background: var(--paper-2); color: var(--muted); font: 600 13px/1.3 var(--font-display); }
tbody th { font-weight: 600; white-space: nowrap; }
td.num { width: 1%; color: var(--muted); font-variant-numeric: tabular-nums; }
td:nth-child(3), td:nth-child(4) { white-space: nowrap; }
code { font: 500 13px/1 ui-monospace, 'Cascadia Code', Consolas, monospace; }
.chip { display: inline-block; width: 18px; height: 18px; margin-right: 8px; vertical-align: -4px; border-radius: 6px; background: var(--c); box-shadow: inset 0 0 0 1px oklch(0.3 0.07 262 / .2); }

/* Symbols strip. */
.symbols { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; padding: 0; list-style: none; }
.symbols li { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 14px; flex: 1 1 240px; padding: 16px; border-radius: 16px; background: var(--paper-2); font-size: 14px; }
.symbols strong { display: block; font-weight: 600; }
.symbols small { color: var(--muted); font-size: 13px; }
.sym-label { width: 96px; padding: 6px 4px; border-radius: 8px; background: #fff; box-shadow: inset 0 0 0 1px #7F8FAD; color: #55647F; font: 500 12px/1.25 var(--font-body); text-align: center; }
.sym-pill { padding: 6px 12px; border-radius: 999px; background: #19325E; color: #fff; font: 600 13px/1.2 var(--font-display); white-space: nowrap; }

/* Construction view: the drawing you make, before the app styles it. */
.construct { display: grid; gap: 28px; margin-top: 28px; }
.construct .frame { background: #fff; }
.c-paper { fill: #fff; }
.c-grid { stroke: #EDF1F9; stroke-width: 1; } .c-grid.is-5 { stroke: #DBE3F3; }
.c-room { fill: none; stroke: #7F8FAD; stroke-width: 1.5; }
.c-shell { fill: none; stroke: #19325E; stroke-width: 2.5; }
.c-edge { stroke: #19325E; stroke-width: 2; stroke-opacity: .55; }
.c-hall { fill: #19325E; }
.c-door { fill: #fff; stroke: #19325E; stroke-width: 2.5; }
.c-connector { fill: #19325E; }
.c-entrance { fill: #19325E; }
.c-axis circle { fill: #19325E; } .c-axis path { fill: none; stroke: #19325E; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.c-axis text { fill: #19325E; font: 600 12px var(--font-body); }
.c-callout circle { fill: #D6362B; stroke: #fff; stroke-width: 3; } .c-callout text { fill: #fff; font: 700 14px var(--font-display); text-anchor: middle; }
.keys { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 40px; margin: 0; padding: 0; list-style: none; counter-reset: key; }
.keys li { counter-increment: key; display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 12px; padding: 12px 0; border-top: 1px solid var(--rule); font-size: 15px; }
.keys li::before { content: counter(key); width: 24px; height: 24px; display: grid; place-items: center; border-radius: 50%; background: #D6362B; color: #fff; font: 700 12px/1 var(--font-display); }
.keys strong { display: block; font-weight: 600; }
.keys span { color: var(--muted); }
.legend { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 12px; color: var(--muted); font-size: 13px; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { display: inline-block; width: 12px; height: 12px; }
.lg-hall { border-radius: 50%; background: #19325E; }
.lg-door { border-radius: 50%; border: 2.5px solid #19325E; }
.lg-conn { border-radius: 2px; background: #19325E; }
.lg-ent { rotate: 45deg; background: #19325E; scale: .85; }

/* Checklist. */
.checklist { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px 40px; margin: 28px 0 0; padding: 0; list-style: none; }
.checklist li { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 12px; padding: 14px 0; border-top: 1px solid var(--rule); }
.checklist li::before { content: ''; width: 18px; height: 18px; margin-top: 3px; border: 2px solid var(--edge); border-radius: 5px; }
footer { max-width: 1120px; margin: 0 auto; padding: 32px 24px 48px; border-top: 1px solid var(--rule); color: var(--muted); font-size: 14px; }
footer code { color: var(--ink); }

@media (max-width: 820px) {
  .floors { right: 8px; scale: .8; transform-origin: right center; }
  section { margin-top: 64px; }
}
</style>
</head>
<body>
<header>
  <a class="wordmark" href="#main"><img src="../frontend/public/logo.png" alt="" width="36" height="36">XMUM <span>Navigate</span></a>
</header>
<main id="main">
  <h1>Indoor map drawing guide</h1>
  <p class="lede">Draw each real floor to these rules, so your plans match the outdoor map's navy and white look and convert straight into the app's floor-plan data.</p>
  <p class="note">The building below is the made-up sample layout already in the app. Room names marked "Sample" are placeholders, not real XMUM rooms.</p>

  <section aria-labelledby="look">
    <span class="step">1. The finished look</span>
    <h2 id="look">What a drawn floor becomes in the app</h2>
    <p>Rooms stay white and quiet. The only strong colour is the red route and the room someone picked, the same red as the outdoor walking route.</p>
    <div class="figures">
      <figure>
        <div class="frame plan">${finished}<div class="floors" aria-hidden="true"><span>2</span><span class="on">1<i></i></span><span>G<i></i></span></div></div>
        <figcaption><strong>Floor 1, light theme.</strong> Route from the stairs to the chosen office, with the time label. The floor buttons on the right mark floors the route uses with a red dot.</figcaption>
      </figure>
      <figure>
        <div class="frame plan">${groundFinished}<div class="floors" aria-hidden="true"><span>2</span><span>1<i></i></span><span class="on">G<i></i></span></div></div>
        <figcaption><strong>Ground floor, light theme.</strong> The route starts at the main entrance (navy dot) and ends at the stairs, with a navy floor-change label.</figcaption>
      </figure>
      <figure>
        <div class="frame plan is-dark">${finished}<div class="floors" aria-hidden="true"><span>2</span><span class="on">1<i></i></span><span>G<i></i></span></div></div>
        <figcaption><strong>Floor 1, dark theme.</strong> The same drawing. The app swaps the colours itself, so you only ever draw the light version.</figcaption>
      </figure>
    </div>
  </section>

  <section aria-labelledby="colours">
    <span class="step">2. Colours and lines</span>
    <h2 id="colours">Layers, bottom to top</h2>
    <p>Stack your drawing in this order. Rows 6 and 8 to 11 are drawn by the app, not by you; they are here so you can check your plan still reads well under them.</p>
    <div class="table-wrap" tabindex="0" role="region" aria-label="Colour and line table, scrolls sideways on small screens">
      <table>
        <thead><tr><th scope="col">#</th><th scope="col">Layer</th><th scope="col">Light</th><th scope="col">Dark</th><th scope="col">Line or type</th><th scope="col">Notes</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
  </section>

  <section aria-labelledby="symbols">
    <span class="step">3. Symbols and labels</span>
    <h2 id="symbols">Name rooms, mark services</h2>
    <p>Ordinary rooms get their name. Toilets, lifts and stairs get a symbol instead, because people scan for those by shape.</p>
    <ul class="symbols">
      <li><div class="sym-label">Room 1.01</div><div><strong>Room name</strong><small>Inter Medium 12 px, centred in the room.</small></div></li>
      <li>${svcSpec[0]}<div><strong>Toilets</strong><small>26 px white circle, "WC" in Inter Bold 10 px.</small></div></li>
      <li>${svcSpec[1]}<div><strong>Lift</strong><small>Same circle, lift symbol in a 16 px box, 2 px line.</small></div></li>
      <li>${svcSpec[2]}<div><strong>Stairs</strong><small>Same circle, stair-step symbol.</small></div></li>
      <li><span class="sym-pill">Lift to Floor 2</span><div><strong>Floor change</strong><small>Drawn by the app where the route leaves a floor.</small></div></li>
    </ul>
  </section>

  <section aria-labelledby="draw">
    <span class="step">4. How to draw it</span>
    <h2 id="draw">Trace in metres, then add the walking points</h2>
    <p>The app routes along points you place, not along the walls. Draw the rooms first, then the points, using any vector tool set to 1 unit = 1 metre.</p>
    <div class="construct">
      <figure>
        <div class="frame">${construction()}</div>
        <div class="legend" aria-hidden="true"><span><i class="lg-hall"></i>Corridor point</span><span><i class="lg-door"></i>Door point</span><span><i class="lg-conn"></i>Lift or stairs</span><span><i class="lg-ent"></i>Entrance</span></div>
        <figcaption>Sample Ground floor on a 1 m grid (darker every 5 m).</figcaption>
      </figure>
      <ol class="keys">
        <li><div><strong>Origin at the top-left corner</strong><span>x grows to the right, y grows downwards, in metres. Use the same corner on every floor.</span></div></li>
        <li><div><strong>Rooms are closed shapes</strong><span>Trace each along its walls. Give it a name and a kind: office, room, toilet, lift, stairs, facility or lobby.</span></div></li>
        <li><div><strong>One door point per room</strong><span>On the wall facing the corridor, where people walk in. Directions say "on your left" or "on your right" from this point.</span></div></li>
        <li><div><strong>Corridor points down the middle</strong><span>One opposite each door, joined in a line. Join each door to its corridor point.</span></div></li>
        <li><div><strong>Lift and stairs line up</strong><span>One point each, at exactly the same x and y on every floor. That is how the app knows the floors connect.</span></div></li>
        <li><div><strong>Entrances on the outside wall</strong><span>Name each one, for example "Main entrance", and join it to the lobby door.</span></div></li>
      </ol>
    </div>
  </section>

  <section aria-labelledby="check">
    <span class="step">5. Before you hand a floor over</span>
    <h2 id="check">Per-floor checklist</h2>
    <ul class="checklist">
      <li>Measured on site or from an official plan, never estimated from memory.</li>
      <li>Every room is a closed shape with a name and a kind.</li>
      <li>Every room has exactly one door point touching a corridor point.</li>
      <li>Lift and stairs points match the floor below to the metre.</li>
      <li>Rooms are all white: no colours, shading or route lines in the drawing.</li>
      <li>Floor named the way the signs say it, for example "Ground floor" or "Floor 2".</li>
      <li>Names are short enough to fit: abbreviate long ones the way the door sign does.</li>
      <li>Date and source of the plan noted, for your methodology chapter.</li>
    </ul>
  </section>
</main>
<footer>
  The colours come from <code>frontend/src/tokens.css</code>, the drawing style from <code>frontend/src/Indoor.css</code>, and the data format from <code>backend/scripts/sample-indoor.mjs</code>. If you change those files, update this guide to match.
</footer>
</body>
</html>
`;
mkdirSync(out.replace(/[\\/][^\\/]+$/, ''), { recursive: true });
writeFileSync(out, html);
console.log('wrote', out, html.length);
