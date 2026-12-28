import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Smartphone, X } from 'lucide-react';
import { bearing, compassWord, cumulative, distance, pointAt, progress, turns, turnWord, wrap } from './geo.js';

const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;
// The AR card shows only the next turn ahead of the user.
const nextTurn = (along, points, cum) => turns(points, cum).find(t => t.along > along + 2);
const ARRIVED_M = 15;
const OFF_ROUTE_M = 25;
const FOV = 60; // Rough horizontal field of view of a phone's main camera held upright.

// Heading of the rear camera. Upright phones use the camera axis; flat phones use the top edge.
export function headingFrom(event) {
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
  const cum = cumulative(points);
  const total = cum[cum.length - 1] || 0;
  const here = position && points.length > 1 ? progress(position, points, cum) : null;
  const remaining = here ? Math.max(0, total - here.along) : null;
  // Routes end at the path node by the building, which can sit well off the building's centre point.
  const building = destination.coords || destination.place?.coords;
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
  else if (turn && turn.along - here.along < remaining - ARRIVED_M) {
    const away = turn.along - here.along;
    instruction = away < 10 ? `${turnWord(turn.delta)} now` : `${turnWord(turn.delta)} in ${Math.round(away / 5) * 5} m`;
  }
  else instruction = `Continue straight for ${Math.round(remaining)} m`;
  if (compass === 'off' && here && !arrived) instruction += `. Head ${compassWord(aim)}.`;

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
