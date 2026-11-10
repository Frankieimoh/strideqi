import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ui } from './shared.js';

// What the dot colours mean, for each "Colour by" choice.
const COLOURS = {
  focal: {
    label: 'Focal Person',
    style: (p) => (p.has_focal
      ? { color: '#087f73', fillColor: '#087f73', radius: 6 }
      : { color: '#c26a12', fillColor: '#c26a12', radius: 6 }),
    legend: [['#087f73', '#087f73', 'Has a Focal Person'], ['#c26a12', '#c26a12', 'No Focal Person']]
  },
  cqi: {
    label: 'CQI project',
    style: (p) => (p.cqi?.current?.implementing
      ? { color: '#087f73', fillColor: '#087f73', radius: 7 }
      : p.cqi?.current
        ? { color: '#1d4f91', fillColor: '#8fb3e3', radius: 6 }
        : { color: '#7a8a86', fillColor: '#ffffff', radius: 5 }),
    legend: [['#087f73', '#087f73', 'Project being carried out'], ['#1d4f91', '#8fb3e3', 'Project being written or in review'], ['#7a8a86', '#ffffff', 'No current CQI project']]
  },
  location: {
    label: 'How sure the location is',
    style: (p) => (p.verified
      ? { color: '#087f73', fillColor: '#087f73', radius: 6 }
      : { color: '#1d4f91', fillColor: '#ffffff', radius: 5 }),
    legend: [['#087f73', '#087f73', 'Field verified'], ['#1d4f91', '#ffffff', 'Approximate (GRID3 or typed in)']]
  }
};

// The facility's current CQI project, for the dot's label. Built as DOM
// nodes (text only, never HTML) because Leaflet labels live outside React.
function projectBlock(cqi, navigate) {
  const box = document.createElement('div');
  box.style.cssText = 'margin-top:8px;padding-top:8px;border-top:1px solid #e0e9e6';
  const line = (text, bold) => {
    const d = document.createElement('div');
    d.textContent = text;
    if (bold) d.style.fontWeight = '600';
    box.append(d);
  };
  const c = cqi?.current;
  if (!c) {
    line('No current CQI project', true);
    if (cqi?.completed) line(`${cqi.completed} completed before`);
    return box;
  }
  line(`CQI project: ${c.reference_no}`, true);
  line(c.title);
  line(`${c.status}${c.average_progress !== null ? ` · ${c.average_progress}% done` : ''}`);
  line(`Period: ${c.period}`);
  if (cqi.open > 1) line(`${cqi.open - 1} more open ${cqi.open - 1 === 1 ? 'plan' : 'plans'} at this facility`);
  const open = document.createElement('button');
  open.type = 'button';
  open.textContent = 'Open the plan';
  open.style.cssText = 'margin-top:6px;color:#087f73;font-weight:600;text-decoration:underline;background:none;border:0;padding:0;cursor:pointer';
  open.addEventListener('click', () => navigate(`/plans/${encodeURIComponent(c.reference_no)}/overview`));
  box.append(open);
  return box;
}

// Facilities on an OpenStreetMap base map, with State, LGA, "Find a facility"
// and "Colour by". Loaded only when the Map tab opens.
export default function FacilityMap({ api, states, lgas, showState, stateId, lgaId, colour, onFilter, onShowMissing }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const markers = useRef(new Map());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [find, setFind] = useState('');
  const [findNote, setFindNote] = useState('');
  const scheme = COLOURS[colour] || COLOURS.focal;
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams();
    if (stateId) qs.set('stateId', stateId);
    if (lgaId) qs.set('lgaId', lgaId);
    api(`/locations/map?${qs}`)
      .then((d) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, stateId, lgaId]);

  useEffect(() => {
    if (!box.current || map.current) return undefined;
    map.current = L.map(box.current, { scrollWheelZoom: false }).setView([5.5, 8.0], 8);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current.remove(); map.current = null; };
  }, []);

  // Draw the dots, and zoom to them when the State or LGA changes.
  useEffect(() => {
    if (!data || !map.current) return;
    layer.current.clearLayers();
    markers.current = new Map();
    const bounds = [];
    for (const p of data.points) {
      const marker = L.circleMarker([p.lat, p.lon], { weight: 2, fillOpacity: 1, ...scheme.style(p) });
      const popup = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = p.name;
      const sub = document.createElement('div');
      sub.textContent = `${p.lga} LGA, ${p.state}`;
      const status = document.createElement('div');
      status.textContent = `${p.verified ? 'Field verified' : 'Approximate location'} · ${p.has_focal ? 'Has a Focal Person' : 'No Focal Person'}`;
      popup.append(title, sub, status, projectBlock(p.cqi, navigate));
      marker.bindPopup(popup);
      marker.addTo(layer.current);
      markers.current.set(p.id, marker);
      bounds.push([p.lat, p.lon]);
    }
    if (bounds.length) map.current.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
  }, [data, scheme, navigate]);

  // Zoom to one facility and open its label. A facility with no location
  // cannot be shown, so say so and offer the way to add one.
  function showFacility(id) {
    const hit = data?.points.find((p) => p.id === id);
    if (hit) {
      setFindNote('');
      map.current.setView([hit.lat, hit.lon], 15);
      markers.current.get(hit.id)?.openPopup();
      return;
    }
    const lost = data?.unplaced?.find((p) => p.id === id);
    if (lost) {
      const c = lost.cqi?.current;
      setFindNote({
        text: `${lost.name} has no location yet, so it cannot be shown on the map.${c ? ` Its current CQI project is ${c.reference_no}, ${c.title} (${c.status}, ${c.period}).` : ' It has no current CQI project.'}`,
        missing: true,
        plan: c?.reference_no
      });
    }
  }

  function goTo(e) {
    e.preventDefault();
    const term = find.trim().toLowerCase();
    if (!term || !data) return;
    const all = [...data.points, ...(data.unplaced || [])];
    const hit = all.find((p) => `${p.name} (${p.lga})`.toLowerCase() === term)
      || all.find((p) => p.name.toLowerCase() === term)
      || all.find((p) => p.name.toLowerCase().includes(term));
    if (!hit) {
      setFindNote({ text: `No facility matches "${find.trim()}" in the State or LGA chosen.` });
      return;
    }
    showFacility(hit.id);
  }

  const lgaOptions = lgas.filter((l) => !stateId || l.state_id === stateId);
  const lgaName = lgas.find((l) => l.id === lgaId)?.name || 'this LGA';
  const place = lgaId ? lgaName : states.find((s) => s.id === stateId)?.name || '';
  const total = data ? data.points.length + (data.missing || 0) : 0;
  const withProject = data ? [...data.points, ...(data.unplaced || [])].filter((p) => p.cqi?.current).length : 0;

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        {showState && (
          <label className={ui.label}>State
            <select value={stateId} onChange={(e) => { setFindNote(''); onFilter({ state: e.target.value, lga: '' }); }} className={ui.field}>
              <option value="">All states</option>
              {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        {lgaOptions.length > 1 && (
          <label className={ui.label}>LGA
            <select value={lgaId} onChange={(e) => { setFindNote(''); onFilter({ lga: e.target.value }); }} className={ui.field}>
              <option value="">All LGAs</option>
              {lgaOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        )}
        {lgaId ? (
          <label className={`${ui.label} min-w-[260px] flex-1`}>Facility in {lgaName}
            <select value="" onChange={(e) => showFacility(e.target.value)} className={ui.field} disabled={!data}>
              <option value="">{data ? `Choose one of ${total} ${total === 1 ? 'facility' : 'facilities'}` : 'Loading…'}</option>
              {data?.points.length > 0 && (
                <optgroup label="On the map">
                  {data.points.map((p) => <option key={p.id} value={p.id}>{p.name}{p.cqi?.current ? ` · ${p.cqi.current.reference_no}` : ' · no CQI project'}</option>)}
                </optgroup>
              )}
              {data?.unplaced?.length > 0 && (
                <optgroup label="No location yet">
                  {data.unplaced.map((p) => <option key={p.id} value={p.id}>{p.name} (no location yet){p.cqi?.current ? ` · ${p.cqi.current.reference_no}` : ''}</option>)}
                </optgroup>
              )}
            </select>
          </label>
        ) : (
          <form onSubmit={goTo} className="flex min-w-[260px] flex-1 items-end gap-2">
            <label className={`${ui.label} flex-1`}>Find a facility
              <input value={find} onChange={(e) => { setFind(e.target.value); setFindNote(''); }} list="map-facilities" placeholder="Type a facility name" className={ui.field} />
              <datalist id="map-facilities">
                {data?.points.map((p) => <option key={p.id} value={`${p.name} (${p.lga})`} />)}
                {data?.unplaced?.map((p) => <option key={p.id} value={`${p.name} (${p.lga})`} />)}
              </datalist>
            </label>
            <button type="submit" className={ui.primary}>Show on map</button>
          </form>
        )}
        <label className={ui.label}>Colour by
          <select value={colour} onChange={(e) => onFilter({ colour: e.target.value === 'focal' ? '' : e.target.value })} className={ui.field}>
            {Object.entries(COLOURS).map(([id, c]) => <option key={id} value={id}>{c.label}</option>)}
          </select>
        </label>
      </div>
      {findNote && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-[#8a4b08]">
          <span>{findNote.text}</span>
          {findNote.plan && <button type="button" onClick={() => navigate(`/plans/${encodeURIComponent(findNote.plan)}/overview`)} className={ui.outline}>Open the plan</button>}
          {findNote.missing && onShowMissing && <button type="button" onClick={onShowMissing} className={ui.outline}>Add its location</button>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4 text-sm text-[#2e4a44]">
        {scheme.legend.map(([ring, fill, text]) => (
          <span key={text} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full border-2" style={{ borderColor: ring, backgroundColor: fill }} />{text}
          </span>
        ))}
        {data && <span>{data.points.length} of {total} {total === 1 ? 'facility' : 'facilities'}{place ? ` in ${place}` : ''} on the map · {withProject} with a current CQI project</span>}
      </div>
      {data && data.missing > 0 && (
        <div className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm ${data.points.length ? 'border-[#f1d6a4] bg-[#fff8ec] text-[#6b3a06]' : 'border-[#e3a857] bg-[#fff3df] text-[#6b3a06]'}`}>
          <span className="font-semibold">
            {data.points.length === 0
              ? `None of the ${total} ${total === 1 ? 'facility' : 'facilities'}${place ? ` in ${place}` : ''} has a location yet, so the map has nothing to show here.`
              : `${data.missing} ${data.missing === 1 ? 'facility has' : 'facilities have'} no location yet, so ${data.missing === 1 ? 'it is' : 'they are'} not on the map.`}
          </span>
          {onShowMissing
            ? <button type="button" onClick={onShowMissing} className={ui.outline}>Add the missing locations</button>
            : <span>The State CQI Coordinator can add them.</span>}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div ref={box} role="region" aria-label="Map of facilities" className="h-[560px] overflow-hidden rounded-xl border border-[#cddcd7] bg-[#eaf1ef]" />
    </div>
  );
}
