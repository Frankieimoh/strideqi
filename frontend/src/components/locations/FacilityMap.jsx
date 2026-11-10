import { useEffect, useRef, useState } from 'react';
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
  location: {
    label: 'How sure the location is',
    style: (p) => (p.verified
      ? { color: '#087f73', fillColor: '#087f73', radius: 6 }
      : { color: '#1d4f91', fillColor: '#ffffff', radius: 5 }),
    legend: [['#087f73', '#087f73', 'Field verified'], ['#1d4f91', '#ffffff', 'Approximate (GRID3 or typed in)']]
  }
};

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
      popup.append(title, sub, status);
      marker.bindPopup(popup);
      marker.addTo(layer.current);
      markers.current.set(p.id, marker);
      bounds.push([p.lat, p.lon]);
    }
    if (bounds.length) map.current.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
  }, [data, scheme]);

  function goTo(e) {
    e.preventDefault();
    const term = find.trim().toLowerCase();
    if (!term || !data) return;
    const hit = data.points.find((p) => `${p.name} (${p.lga})`.toLowerCase() === term)
      || data.points.find((p) => p.name.toLowerCase() === term)
      || data.points.find((p) => p.name.toLowerCase().includes(term));
    if (!hit) {
      setFindNote(`No facility on the map matches "${find.trim()}". It may have no location yet, or be outside the State or LGA chosen.`);
      return;
    }
    setFindNote('');
    map.current.setView([hit.lat, hit.lon], 15);
    markers.current.get(hit.id)?.openPopup();
  }

  const lgaOptions = lgas.filter((l) => !stateId || l.state_id === stateId);

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        {showState && (
          <label className={ui.label}>State
            <select value={stateId} onChange={(e) => onFilter({ state: e.target.value, lga: '' })} className={ui.field}>
              <option value="">All states</option>
              {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        {lgaOptions.length > 1 && (
          <label className={ui.label}>LGA
            <select value={lgaId} onChange={(e) => onFilter({ lga: e.target.value })} className={ui.field}>
              <option value="">All LGAs</option>
              {lgaOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        )}
        <form onSubmit={goTo} className="flex min-w-[260px] flex-1 items-end gap-2">
          <label className={`${ui.label} flex-1`}>Find a facility
            <input value={find} onChange={(e) => { setFind(e.target.value); setFindNote(''); }} list="map-facilities" placeholder="Type a facility name" className={ui.field} />
            <datalist id="map-facilities">
              {data?.points.map((p) => <option key={p.id} value={`${p.name} (${p.lga})`} />)}
            </datalist>
          </label>
          <button type="submit" className={ui.primary}>Show on map</button>
        </form>
        <label className={ui.label}>Colour by
          <select value={colour} onChange={(e) => onFilter({ colour: e.target.value === 'focal' ? '' : e.target.value })} className={ui.field}>
            {Object.entries(COLOURS).map(([id, c]) => <option key={id} value={id}>{c.label}</option>)}
          </select>
        </label>
      </div>
      {findNote && <p role="status" className="text-sm text-[#8a4b08]">{findNote}</p>}

      <div className="flex flex-wrap items-center gap-4 text-sm text-[#2e4a44]">
        {scheme.legend.map(([ring, fill, text]) => (
          <span key={text} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full border-2" style={{ borderColor: ring, backgroundColor: fill }} />{text}
          </span>
        ))}
        {data && <span>{data.points.length} {data.points.length === 1 ? 'facility' : 'facilities'} shown</span>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div ref={box} role="region" aria-label="Map of facilities" className="h-[560px] overflow-hidden rounded-xl border border-[#cddcd7] bg-[#eaf1ef]" />
      {data && data.missing > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#8a4b08]">{data.missing} {data.missing === 1 ? 'facility has' : 'facilities have'} no location yet, so {data.missing === 1 ? 'it is' : 'they are'} not on the map.</span>
          {onShowMissing && <button type="button" onClick={onShowMissing} className={ui.outline}>Show them in the list</button>}
        </div>
      )}
    </div>
  );
}
