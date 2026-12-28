import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const DONE_KEY = 'xmum-tour-done';
// Private browsing can block storage; the tour then simply shows again next visit.
export const tourSeen = () => { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* shown again next visit */ } };

// Each step names one or more selectors; the first one that is on screen is highlighted,
// so the same tour works with the phone layout and the desktop layout.
const STEPS = [
  { target: '.map-search', title: 'Search for a place', text: 'Type a building, office, venue or food stall. Each result shows how far away it is. Tap one to get a walking route.' },
  { target: '.category-grid, .map-chips', title: 'Browse by type', text: 'Not sure of the name? Pick Buildings, Residences, Offices, Venues or Food to see everything of that kind.' },
  { target: '.map-pin:not(.is-small)', pad: 10, title: 'Tap a building on the map', text: 'Each circle is a building. Tapping one plans a route there from where you are.' },
  { target: '.spot-pin', pad: 10, title: 'Scenic spots', text: 'Stars mark scenic places rated by XMUM students. Tap one to see photos by time of day, get directions, or stop there on the way to your destination.' },
  { target: '.route-sheet', title: 'Your route', text: 'After you choose a place, this panel shows the walking time, three route types (Shortest, Scenic, Scenic stop), and step-by-step directions.' },
  { target: '.locate-fab', pad: 6, title: 'Find yourself', text: 'Centres the map on your location. Routing works when you are on campus and location is allowed.' },
  { target: '.map-layers .icon-button', pad: 6, title: 'Outdoor or indoor', text: 'Switch between this outdoor map and indoor floor plans for offices.' },
  { target: '.bottom-navigation', title: 'More of XMUM', text: 'Find event venues, canteen menus and your profile here. You can replay this tour from the Explore panel any time.' },
];

function findTarget(selectors) {
  for (const selector of selectors.split(',')) {
    for (const element of document.querySelectorAll(selector.trim())) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight) return rect;
    }
  }
  return null;
}

// The dim layer is one path: the screen minus a rounded hole, so only the highlighted feature stays light.
const roundRect = ({ top: y, left: x, width: w, height: h }, r) => {
  r = Math.min(r, w / 2, h / 2);
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};

// Puts the card below or above the highlight, else beside it, else in the middle of the screen,
// so a tall target such as the desktop side menu never pushes the card off screen.
function placeCard(hole, w, h) {
  const gap = 12, edge = 16;
  const clampX = x => Math.min(Math.max(edge, x), innerWidth - w - edge);
  const clampY = y => Math.min(Math.max(edge, y), innerHeight - h - edge);
  const middle = { left: (innerWidth - w) / 2, top: clampY((innerHeight - h) / 2) };
  if (!hole) return middle;
  const bottom = hole.top + hole.height, right = hole.left + hole.width;
  const centreX = clampX(hole.left + hole.width / 2 - w / 2), centreY = clampY(hole.top + hole.height / 2 - h / 2);
  const options = [
    bottom + gap + h <= innerHeight - edge && { left: centreX, top: bottom + gap },
    hole.top - gap - h >= edge && { left: centreX, top: hole.top - gap - h },
    right + gap + w <= innerWidth - edge && { left: right + gap, top: centreY },
    hole.left - gap - w >= edge && { left: hole.left - gap - w, top: centreY },
  ];
  // A target in the lower half prefers the card above it.
  if (hole.top + hole.height / 2 > innerHeight / 2) [options[0], options[1]] = [options[1], options[0]];
  return options.find(Boolean) || middle;
}

// Between steps the highlight glides and resizes to the next feature, easing in and out.
const GLIDE_MS = 450;
const easeInOut = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const SIDES = ['top', 'left', 'width', 'height'];
const mix = (a, b, t) => Object.fromEntries(SIDES.map(k => [k, a[k] + (b[k] - a[k]) * t]));
const same = (a, b) => a === b || (a && b && SIDES.every(k => Math.abs(a[k] - b[k]) < 0.5));

export default function Tour({ onClose }) {
  const dialog = useRef(null);
  const next = useRef(null);
  const card = useRef(null);
  const [cardHeight, setCardHeight] = useState(220);
  const [index, setIndex] = useState(0);
  // target: where the highlight is heading; shown: where it is drawn this frame.
  const [hole, setHole] = useState({ target: null, shown: null });
  const glide = useRef({ shown: null, from: null, start: 0 });
  const stepRef = useRef(null);
  // Steps whose feature is not on screen (e.g. no scenic spots yet) are left out.
  const [steps] = useState(() => STEPS.filter(step => findTarget(step.target)));
  const step = steps[index];
  stepRef.current = step;

  useEffect(() => { dialog.current.showModal(); }, []);
  // A new step starts a glide from wherever the highlight is now.
  useLayoutEffect(() => { glide.current.from = glide.current.shown; glide.current.start = performance.now(); }, [step]);
  // Re-measured every frame: map pins move after a resize or pan, and the highlight must follow them.
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame;
    const tick = now => {
      const current = stepRef.current;
      if (current) {
        const found = findTarget(current.target), pad = current.pad ?? 8;
        const target = found && { top: found.top - pad, left: found.left - pad, width: found.width + pad * 2, height: found.height + pad * 2 };
        const g = glide.current;
        const t = reduce || !g.from || !target ? 1 : Math.min(1, Math.max(0, (now - g.start) / GLIDE_MS));
        const shown = t < 1 ? mix(g.from, target, easeInOut(t)) : target;
        if (t === 1) g.from = null;
        g.shown = shown;
        setHole(old => same(old.target, target) && same(old.shown, shown) ? old : { target, shown });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => { next.current?.focus(); }, [index]);
  useLayoutEffect(() => { if (card.current) setCardHeight(card.current.offsetHeight); }, [index, hole.target?.width]);

  const finish = () => { markSeen(); dialog.current?.open && dialog.current.close(); };
  if (!step) return <dialog ref={dialog} className="tour" onClose={onClose} />;

  const cardWidth = Math.min(360, innerWidth - 32);
  // The card is placed for where the highlight ends up; its CSS transition carries it there.
  const cardStyle = { width: cardWidth, ...placeCard(hole.target, cardWidth, cardHeight) };
  const last = index === steps.length - 1;

  return <dialog ref={dialog} className="tour" aria-labelledby="tour-title" aria-describedby="tour-text" onClose={onClose} onCancel={finish}>
    <svg className="tour-dim" width="100%" height="100%" aria-hidden="true">
      <path fillRule="evenodd" d={`M0 0H${innerWidth}V${innerHeight}H0Z${hole.shown ? roundRect(hole.shown, 16) : ''}`} />
    </svg>
    {hole.shown && <div className="tour-hole" style={hole.shown} aria-hidden="true" />}
    <div ref={card} className="tour-card" style={cardStyle}>
      <p className="tour-count">{index + 1} of {steps.length}</p>
      <h2 id="tour-title">{step.title}</h2>
      <p id="tour-text">{step.text}</p>
      <div className="tour-actions">
        <button className="text-button tour-skip" onClick={finish}>Skip tour</button>
        {index > 0 && <button className="button secondary" onClick={() => setIndex(index - 1)}>Back</button>}
        <button ref={next} className="button primary" onClick={() => last ? finish() : setIndex(index + 1)}>{last ? 'Start exploring' : 'Next'}</button>
      </div>
    </div>
  </dialog>;
}
