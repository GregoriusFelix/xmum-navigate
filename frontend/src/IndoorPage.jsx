import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUp, ArrowUpDown, Bath, BookOpen, Briefcase, ChevronLeft, ChevronRight, CornerUpLeft, CornerUpRight, DoorOpen, Flag, Footprints, Info, Layers, List, Navigation, Search, X } from 'lucide-react';
import IndoorMap from './IndoorMap.jsx';
import { api } from './api.js';
import { ViewToggle } from './FeaturePages.jsx';

// [key, label, icon, room kinds]
const CATEGORIES = [
  ['office', 'Offices', Briefcase, ['office']],
  ['room', 'Rooms', DoorOpen, ['room']],
  ['toilet', 'Toilets', Bath, ['toilet']],
  ['connector', 'Lifts and stairs', ArrowUpDown, ['lift', 'stairs']],
  ['facility', 'Study areas', BookOpen, ['facility']],
];
const KIND_CATEGORY = Object.fromEntries(CATEGORIES.flatMap(([key, , , kinds]) => kinds.map(kind => [kind, key])));
const CATEGORY_ICON = Object.fromEntries(CATEGORIES.map(([key, , Icon]) => [key, Icon]));
const STEP_ICONS = { straight: ArrowUp, left: CornerUpLeft, right: CornerUpRight, lift: ArrowUpDown, stairs: ArrowUpDown, arrive: Flag };

// Offices store floor 0 for the ground floor; floor plans name it G.
export const floorLabel = floor => Number(floor) === 0 ? 'Ground floor' : `Floor ${floor}`;
const floorId = floor => Number(floor) === 0 ? 'G' : String(floor);

function pickFromUrl(buildings, offices) {
  const params = new URLSearchParams(window.location.search);
  const office = params.get('office');
  for (const b of buildings) {
    const room = office && b.rooms.find(r => r.officeId === office);
    if (room) return { placeId: b.placeId, roomId: room.id };
  }
  // An office not yet linked to a room still shows its building plan, floor and written directions.
  const listed = office && offices.find(o => o.id === office);
  if (listed) return { placeId: buildings.some(b => b.placeId === listed.placeId) ? listed.placeId : buildings[0]?.placeId, roomId: null, officeId: listed.id };
  const building = buildings.find(b => b.placeId === params.get('building')) || buildings[0];
  const roomId = params.get('room');
  return { placeId: building?.placeId, roomId: building?.rooms.some(r => r.id === roomId) ? roomId : null };
}

function RoomRow({ room, floorName, onPick }) {
  const Icon = CATEGORY_ICON[KIND_CATEGORY[room.kind]] || DoorOpen;
  return <li><button className="indoor-row" onClick={() => onPick(room.id)}>
    <span className="indoor-row-icon" data-indoor={KIND_CATEGORY[room.kind]}><Icon size={18} strokeWidth={1.75} aria-hidden="true" /></span>
    <span><strong>{room.name}</strong><small>{floorName(room.floor)}</small></span>
    <ChevronRight size={18} aria-hidden="true" />
  </button></li>;
}

export default function IndoorPage({ campus }) {
  const buildings = campus.indoor || [];
  const [{ placeId, roomId, officeId }, setPick] = useState(() => pickFromUrl(buildings, campus.offices || []));
  const office = officeId && campus.offices.find(o => o.id === officeId);
  const officePlace = office && campus.places.find(p => p.id === office.placeId);
  const building = buildings.find(b => b.placeId === placeId);
  const room = building?.rooms.find(r => r.id === roomId);
  const starts = building ? [
    ...building.nodes.filter(n => n.entrance).map(n => ({ id: n.id, floor: n.floor, label: n.entrance })),
    ...building.nodes.filter(n => n.connector === 'lift').map(n => ({ id: n.id, floor: n.floor, label: 'Lift' })),
  ] : [];
  const [fromId, setFromId] = useState(starts[0]?.id);
  const [floor, setFloor] = useState(room?.floor || (office && building?.placeId === office.placeId && building.floors.some(f => f.id === floorId(office.floor)) ? floorId(office.floor) : building?.floors[0].id));
  const [route, setRoute] = useState(null);
  const [routeState, setRouteState] = useState('idle');
  const [navigating, setNavigating] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [showSteps, setShowSteps] = useState(false);
  const [category, setCategory] = useState(null);
  const [query, setQuery] = useState('');
  const [layersOpen, setLayersOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const floorName = id => building?.floors.find(f => f.id === id)?.name || '';

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('office');
    url.searchParams.set('building', placeId || '');
    if (roomId) url.searchParams.set('room', roomId); else url.searchParams.delete('room');
    window.history.replaceState(null, '', url);
  }, [placeId, roomId]);

  useEffect(() => {
    setRoute(null);
    setNavigating(false);
    setStepIndex(0);
    setShowSteps(false);
    if (!roomId || !fromId) { setRouteState('idle'); return; }
    let stale = false;
    setRouteState('loading');
    api('/indoor/route', { method: 'POST', body: { placeId, from: fromId, to: roomId } })
      .then(found => { if (stale) return; setRoute(found); setRouteState('ready'); setFloor(found.legs[0].floor); })
      .catch(error => { if (!stale) setRouteState(error.code === 'no_route' ? 'none' : 'error'); });
    return () => { stale = true; };
  }, [placeId, roomId, fromId, attempt]);

  const step = route?.steps[stepIndex];
  useEffect(() => { if (navigating && step) setFloor(step.floor); }, [navigating, stepIndex]);

  if (!building) return <section className="not-found container"><h1>Indoor map</h1><p>No floor plans have been added yet. Use the outdoor map to reach a building.</p><a className="button primary" href="/map">Open the outdoor map</a></section>;

  const choose = id => { setPick({ placeId, roomId: id }); setCategory(null); setQuery(''); };
  const clear = () => setPick({ placeId, roomId: null });
  const switchBuilding = b => { setPick({ placeId: b.placeId, roomId: null }); setFloor(b.floors[0].id); setFromId(b.nodes.find(n => n.entrance)?.id); setCategory(null); setQuery(''); };
  const routeFloors = new Set(route?.legs.map(l => l.floor) || []);
  const onFloor = route?.legs.filter(l => l.floor === floor).flatMap(l => l.points) || [];
  const focus = navigating && step?.floor === floor ? step.points : onFloor.length ? onFloor : room?.floor === floor ? room.poly : null;
  const remaining = route ? route.steps.slice(stepIndex).reduce((sum, s) => sum + s.metres, 0) : 0;
  const term = query.trim().toLowerCase();
  const searchable = building.rooms.filter(r => r.kind !== 'lobby');
  // Office names are searched too, so "student affairs" finds the office even before its room is labelled.
  const officeName = id => (campus.offices || []).find(o => o.id === id)?.name.toLowerCase() || '';
  const results = term ? searchable.filter(r => r.name.toLowerCase().includes(term) || (r.officeId && officeName(r.officeId).includes(term))) : [];
  const officeHits = term ? (campus.offices || []).filter(o => o.placeId === building.placeId && o.name.toLowerCase().includes(term) && !results.some(r => r.officeId === o.id)) : [];
  const hits = results.length + officeHits.length;
  const listed = category ? searchable.filter(r => KIND_CATEGORY[r.kind] === category) : [];
  const StepIcon = step ? STEP_ICONS[step.kind] : ArrowUp;
  const last = route && stepIndex === route.steps.length - 1;

  const stepList = route && showSteps && <ol className="indoor-steps">
    {route.steps.map((s, i) => {
      const Icon = STEP_ICONS[s.kind];
      return <li key={i}><button aria-current={i === stepIndex ? 'step' : undefined} onClick={() => { setStepIndex(i); setFloor(s.floor); }}>
        <Icon size={18} strokeWidth={2} aria-hidden="true" /><span>{s.text}<small>{floorName(s.floor)}</small></span>
      </button></li>;
    })}
  </ol>;

  return <section className="indoor-page" aria-label={`Indoor map of ${building.name}`}>
    <h1 className="visually-hidden">Indoor map of {building.name}</h1>
    <IndoorMap building={building} floor={floor} route={route} startId={route ? fromId : null} roomId={roomId} focus={focus} onRoom={choose} />

    <div className="indoor-top">
      {room ? <div className="indoor-ends">
        <button className="icon-button indoor-back" aria-label="Back to the floor plan" onClick={clear}><ArrowLeft size={20} aria-hidden="true" /></button>
        <div className="indoor-end-rows">
          <div className="indoor-end-row">
            <span className="end-mark is-start" aria-hidden="true" />
            <label htmlFor="indoor-from">From</label>
            <select id="indoor-from" value={fromId} onChange={event => setFromId(event.target.value)}>
              {starts.map(s => <option key={s.id} value={s.id}>{s.label}, {floorName(s.floor)}</option>)}
            </select>
          </div>
          <div className="indoor-end-row">
            <span className="end-mark is-end" aria-hidden="true" />
            <span className="indoor-end-label">To</span>
            <span className="indoor-end-name"><strong>{room.name}</strong><small>{building.name}, {floorName(room.floor)}</small></span>
            <button className="icon-button" aria-label="Clear destination" onClick={clear}><X size={18} aria-hidden="true" /></button>
          </div>
        </div>
      </div> : <div className="indoor-search">
        <div className="search-field">
          <Search size={20} aria-hidden="true" />
          <label className="visually-hidden" htmlFor="indoor-search">Search rooms in {building.name}</label>
          <input id="indoor-search" type="search" placeholder={`Search rooms in ${building.name}`} autoComplete="off" value={query} onChange={event => { setQuery(event.target.value); setCategory(null); }} />
          {query && <button className="icon-button clear-search" aria-label="Clear search" onClick={() => setQuery('')}><X size={18} aria-hidden="true" /></button>}
        </div>
        <div className="indoor-chips">
          <div role="group" aria-label="Building">
            {buildings.map(b => <button key={b.placeId} aria-pressed={b.placeId === placeId} onClick={() => switchBuilding(b)}>{b.name}</button>)}
          </div>
          <div className="indoor-layers">
            <button className="icon-button" aria-label="Outdoor or indoor map" aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}><Layers size={20} aria-hidden="true" /></button>
            {layersOpen && <ViewToggle indoor />}
          </div>
        </div>
      </div>}
    </div>

    <div className="indoor-floors" role="group" aria-label="Floor">
      {[...building.floors].reverse().map(f => <button key={f.id} aria-pressed={floor === f.id} aria-label={`${f.name}${routeFloors.has(f.id) ? ', on your route' : ''}`} onClick={() => setFloor(f.id)}>
        {f.id}{routeFloors.has(f.id) && <span className="floor-dot" aria-hidden="true" />}
      </button>)}
    </div>

    <div className={`indoor-sheet${navigating ? ' is-navigating' : ''}`}>
      {!room && term && <>
        <p className="indoor-sheet-label" role="status">{hits ? `${hits} ${hits === 1 ? 'result' : 'results'} in ${building.name}` : `No rooms in ${building.name} match "${query.trim()}". Try an office name or a room number.`}</p>
        <ul className="indoor-list">{results.map(r => <RoomRow key={r.id} room={r} floorName={floorName} onPick={choose} />)}
          {officeHits.map(o => <li key={o.id}><button className="indoor-row" onClick={() => { setPick({ placeId, roomId: null, officeId: o.id }); setFloor(floorId(o.floor)); setQuery(''); }}>
            <span className="indoor-row-icon" data-indoor="office"><Briefcase size={18} strokeWidth={1.75} aria-hidden="true" /></span>
            <span><strong>{o.name}</strong><small>{floorLabel(o.floor)}{o.room ? `, room ${o.room}` : ''}</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </button></li>)}</ul>
      </>}

      {!room && !term && category && <>
        <div className="indoor-sheet-head">
          <button className="icon-button" aria-label="Back to categories" onClick={() => setCategory(null)}><ArrowLeft size={20} aria-hidden="true" /></button>
          <h2>{CATEGORIES.find(c => c[0] === category)[1]} in {building.name}</h2>
        </div>
        <div className="indoor-cat-chips" role="group" aria-label="Category">
          {CATEGORIES.map(([key, label, Icon]) => <button key={key} data-indoor={key} aria-pressed={category === key} onClick={() => setCategory(key)}><span className="indoor-row-icon"><Icon size={14} strokeWidth={2} aria-hidden="true" /></span>{label}</button>)}
        </div>
        {listed.length ? <ul className="indoor-list">{listed.map(r => <RoomRow key={r.id} room={r} floorName={floorName} onPick={choose} />)}</ul>
          : <p className="indoor-empty">No {CATEGORIES.find(c => c[0] === category)[1].toLowerCase()} on this plan yet.</p>}
      </>}

      {!room && !term && !category && office && <div className="indoor-office">
        <div className="indoor-sheet-title">
          <h2>{office.name}</h2>
          <p>{officePlace?.name}, {floorLabel(office.floor)}{office.room ? `, room ${office.room}` : ''}</p>
        </div>
        <ol className="indoor-steps office-directions">{office.directions.map(stepText => <li key={stepText}><span>{stepText}</span></li>)}</ol>
        {building.placeId === office.placeId ? <p className="indoor-hint">The plan shows {building.name}{building.sample ? ' (sample layout)' : ', drawn from its evacuation plans and an on-site check, so room positions are approximate'}.</p>
          : <p className="indoor-hint">No floor plan has been added for {officePlace?.name} yet. Follow the written directions.</p>}
        <p className="indoor-foot"><a href={`/map?destination=${encodeURIComponent(office.id)}`}><Footprints size={16} aria-hidden="true" />Walk to {officePlace?.name} on the outdoor map</a></p>
        <button className="button secondary" onClick={() => setPick({ placeId, roomId: null })}>Browse rooms instead</button>
      </div>}

      {!room && !term && !category && !office && <>
        <div className="indoor-sheet-title">
          <h2>{building.name}</h2>
          {building.sample && <p className="indoor-sample"><Info size={14} aria-hidden="true" /> Sample layout, not the real floor plan</p>}
        </div>
        <div className="indoor-tiles" role="group" aria-label="Browse by category">
          {CATEGORIES.map(([key, label, Icon]) => <button key={key} data-indoor={key} onClick={() => setCategory(key)}>
            <span className="indoor-tile-icon"><Icon size={22} strokeWidth={1.75} aria-hidden="true" /></span>{label}
          </button>)}
        </div>
        <p className="indoor-hint">Or tap a room on the plan for directions.</p>
      </>}

      {room && routeState === 'loading' && <p className="indoor-empty" role="status">Finding the way to {room.name}…</p>}
      {room && routeState === 'none' && <p className="indoor-empty" role="alert">No indoor route reaches {room.name} from this start. Choose another start above.</p>}
      {room && routeState === 'error' && <div className="indoor-empty" role="alert"><p>The route could not load. Check your connection.</p><button className="button secondary" onClick={() => setAttempt(attempt + 1)}>Try again</button></div>}

      {room && route && !navigating && <>
        <div className="indoor-summary">
          <button className="icon-button" aria-label="Previous step" disabled={stepIndex === 0} onClick={() => setStepIndex(stepIndex - 1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <p><strong>{route.minutes} min</strong> ({route.distance} m) to {room.name}</p>
          <button className="icon-button" aria-label="Next step" disabled={last} onClick={() => setStepIndex(stepIndex + 1)}><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
        <div className="indoor-step-preview" aria-live="polite">
          <span className="indoor-step-icon"><StepIcon size={20} strokeWidth={2} aria-hidden="true" /></span>
          <p>{step.text}<small>Step {stepIndex + 1} of {route.steps.length} · {floorName(step.floor)}</small></p>
        </div>
        <div className="indoor-actions">
          <button className="button primary" onClick={() => { setNavigating(true); setStepIndex(0); setShowSteps(false); }}><Navigation size={18} aria-hidden="true" />Start</button>
          <button className="button secondary" aria-expanded={showSteps} onClick={() => setShowSteps(!showSteps)}><List size={18} aria-hidden="true" />Steps</button>
        </div>
        {stepList}
        <p className="indoor-foot"><a href={`/map?destination=${encodeURIComponent(room.officeId || placeId)}`}><Footprints size={16} aria-hidden="true" />Walk to {building.name} on the outdoor map</a></p>
      </>}

      {room && route && navigating && <>
        <div className="indoor-nav">
          <span className="indoor-nav-icon"><StepIcon size={36} strokeWidth={2.25} aria-hidden="true" /></span>
          <div aria-live="polite" aria-atomic="true">
            <p className="indoor-nav-text">{step.text}</p>
            <p className="indoor-nav-sub">{last ? floorName(step.floor) : `${remaining} m to ${room.name} · ${floorName(step.floor)}`}</p>
          </div>
          <button className="icon-button" aria-label="End directions" onClick={() => setNavigating(false)}><X size={20} aria-hidden="true" /></button>
        </div>
        <div className="indoor-actions">
          <button className="button secondary" disabled={stepIndex === 0} onClick={() => setStepIndex(stepIndex - 1)}><ChevronLeft size={18} aria-hidden="true" />Back</button>
          {last ? <button className="button primary" onClick={() => { setNavigating(false); clear(); }}>Done</button>
            : <button className="button primary" onClick={() => setStepIndex(stepIndex + 1)}>Next<ChevronRight size={18} aria-hidden="true" /></button>}
        </div>
        <p className="indoor-foot">Step {stepIndex + 1} of {route.steps.length}. Tap Next as you walk: your position indoors is not tracked.</p>
      </>}
    </div>
  </section>;
}
