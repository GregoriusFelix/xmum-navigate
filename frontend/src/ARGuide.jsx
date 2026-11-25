import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Smartphone, X } from 'lucide-react';

const R = 6371000;
const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;
const wrap = a => ((a % 360) + 540) % 360 - 180; // -180..180

function distance([lat1, lng1], [lat2, lng2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function bearing([lat1, lng1], [lat2, lng2]) {
  const y = Math.sin(rad(lng2 - lng1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lng2 - lng1));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// Where the user is along the route: the nearest point on any segment, in metres from the start.
function progress(at, points, cum) {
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
function pointAt(d, points, cum) {
  const total = cum[cum.length - 1];
  d = Math.min(total, Math.max(0, d));
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < d) i++;
  const span = cum[i + 1] - cum[i];
  const t = span ? (d - cum[i]) / span : 0;
  return [points[i][0] + t * (points[i + 1][0] - points[i][0]), points[i][1] + t * (points[i + 1][1] - points[i][1])];
}

// OpenStreetMap paths have many tiny bends, so a turn is judged over 8 m either side of each vertex.
function nextTurn(along, points, cum) {
  for (let k = 1; k < points.length - 1; k++) {
    if (cum[k] <= along + 2) continue;
    const delta = wrap(bearing(points[k], pointAt(cum[k] + 8, points, cum)) - bearing(pointAt(cum[k] - 8, points, cum), points[k]));
    if (Math.abs(delta) >= 40) return { in: cum[k] - along, delta };
  }
  return null;
}
const turnName = delta => `${Math.abs(delta) > 120 ? 'Sharp ' : ''}${delta < 0 ? 'left' : 'right'}`;
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const ARRIVED_M = 15;
const OFF_ROUTE_M = 25;
const FOV = 60; // Rough horizontal field of view of a phone's main camera held upright.

// Heading of the rear camera. Upright phones use the camera axis; flat phones use the top edge.
function headingFrom(event) {
  if (typeof event.webkitCompassHeading === 'number') return event.webkitCompassHeading;
  if (event.alpha == null || !(event.absolute || event.type === 'deviceorientationabsolute')) return null;
  const [a, b, g] = [rad(event.alpha), rad(event.beta || 0), rad(event.gamma || 0)];
  if (Math.abs(event.beta) > 45) {
    const vx = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
    const vy = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
    return (deg(Math.atan2(vx, vy)) + 360) % 360;
  }
  return (360 - event.alpha + (screen.orientation?.angle || 0)) % 360;
}

// Ask for compass access from the tap that opens AR; iOS allows the prompt only then.
export async function requestCompass() {
  try { await window.DeviceOrientationEvent?.requestPermission?.(); } catch { /* the guide falls back to a written direction */ }
}

export default function ARGuide({ route, position, destination, onClose }) {
  const dialog = useRef(null);
  const video = useRef(null);
  const arrow = useRef(null);
  const tag = useRef(null);
  const heading = useRef(null);
  const target = useRef({ arrow: 0, dest: 0 });
  const [camera, setCamera] = useState('starting');
  const [compass, setCompass] = useState('waiting');
  const [upright, setUpright] = useState(true);
  // Route refetches briefly clear the route, so the guide keeps the last one it had.
  const [path, setPath] = useState(route);
  useEffect(() => { if (route) setPath(route); }, [route]);

  useEffect(() => { dialog.current.showModal(); }, []);

  useEffect(() => {
    let stream, stopped = false;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(s => {
        if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s;
        video.current.srcObject = s;
        video.current.play().catch(() => {});
        setCamera('on');
      })
      .catch(() => setCamera('off'));
    if (!navigator.mediaDevices) setCamera('off');
    return () => { stopped = true; stream?.getTracks().forEach(t => t.stop()); };
  }, []);

  useEffect(() => {
    const kind = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    let seen = false;
    const onTurn = event => {
      const h = headingFrom(event);
      if (h == null) return;
      if (!seen) { seen = true; setCompass('on'); }
      heading.current = h;
      setUpright(Math.abs(event.beta || 0) > 45);
    };
    window.addEventListener(kind, onTurn);
    const timer = setTimeout(() => { if (!seen) setCompass('off'); }, 2500);
    return () => { window.removeEventListener(kind, onTurn); clearTimeout(timer); };
  }, []);

  const points = path?.points || [];
  const cum = points.reduce((list, p, i) => [...list, i ? list[i - 1] + distance(points[i - 1], p) : 0], []);
  const total = cum[cum.length - 1] || 0;
  const here = position && points.length > 1 ? progress(position, points, cum) : null;
  const remaining = here ? Math.max(0, total - here.along) : null;
  // Routes end at the path node by the building, which can sit well off the building's centre point.
  const building = destination.place?.coords;
  const arrived = here && (remaining < ARRIVED_M || distance(position, points[points.length - 1]) < ARRIVED_M || (building && distance(position, building) < 25));
  // Aim 12 m ahead on the route, so the arrow also leads back to the path from off it.
  const ahead = here && pointAt(here.along + 12, points, cum);
  const aim = ahead ? bearing(position, ahead) : 0;
  const end = points[points.length - 1];
  const toEnd = position && end ? bearing(position, end) : 0;
  target.current = { arrow: aim, dest: toEnd };
  const turn = here && nextTurn(here.along, points, cum);

  let instruction;
  if (!position) instruction = 'Waiting for your location…';
  else if (!here) instruction = 'Loading the route…';
  else if (arrived) instruction = `You have arrived at ${destination.name}.`;
  else if (here.off > OFF_ROUTE_M) instruction = 'You are off the path. Follow the arrow back to it.';
  else if (turn && turn.in < remaining - ARRIVED_M) instruction = turn.in < 10 ? `Turn ${turnName(turn.delta).toLowerCase()} now` : `Turn ${turnName(turn.delta).toLowerCase()} in ${Math.round(turn.in / 5) * 5} m`;
  else instruction = `Continue straight for ${Math.round(remaining)} m`;
  if (compass === 'off' && here && !arrived) instruction += `. Head ${COMPASS[Math.round(aim / 45) % 8]}.`;

  // Sensor events arrive faster than React should render, so the arrow is turned on each frame.
  useEffect(() => {
    let frame, shown = 0, shownDest = 0;
    const step = () => {
      const h = heading.current ?? 0;
      shown += wrap(target.current.arrow - h - shown) * 0.2;
      shownDest += wrap(target.current.dest - h - shownDest) * 0.2;
      if (arrow.current) arrow.current.style.transform = `rotateX(58deg) rotateZ(${shown}deg)`;
      if (tag.current) {
        const rel = wrap(shownDest);
        tag.current.style.left = `${50 + rel / (FOV / 2) * 50}%`;
        tag.current.hidden = heading.current == null || Math.abs(rel) > FOV / 2;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <dialog ref={dialog} className="ar-view" aria-label={`AR guide to ${destination.name}`} onClose={onClose} onCancel={onClose}>
    <video ref={video} className="ar-camera" autoPlay playsInline muted hidden={camera !== 'on'} />
    <div className="ar-top">
      <div className="ar-panel ar-instruction" aria-live="polite" aria-atomic="true">
        {arrived && <CircleCheck size={24} aria-hidden="true" />}
        <div><strong>{instruction}</strong>{here && !arrived && <span>{Math.round(remaining)} m to {destination.name}</span>}</div>
      </div>
      <button className="ar-close" aria-label="Close AR guide" onClick={() => dialog.current.close()}><X size={24} aria-hidden="true" /></button>
    </div>
    {here && !arrived && <div ref={tag} className="ar-tag" hidden><strong>{destination.name}</strong><span>{Math.round(distance(position, end))} m</span></div>}
    {!arrived && here && compass !== 'off' && <div className="ar-floor" aria-hidden="true">
      <svg ref={arrow} className="ar-arrow" viewBox="0 0 120 160"><path d="M60 6 112 82H78V154H42V82H8Z" /></svg>
    </div>}
    <div className="ar-bottom">
      {camera === 'off' && <p className="ar-panel ar-note">The camera is unavailable, so the arrow is shown without it. Allow camera access for this site to see the path ahead.</p>}
      {compass === 'off' && <p className="ar-panel ar-note">No compass found on this device, so the arrow cannot follow where you face. Use the written direction above.</p>}
      {compass === 'on' && !upright && !arrived && <p className="ar-panel ar-note"><Smartphone size={18} aria-hidden="true" /> Hold your phone upright, camera facing ahead.</p>}
      {arrived && <button className="button primary" onClick={() => dialog.current.close()}>Done</button>}
    </div>
  </dialog>;
}
