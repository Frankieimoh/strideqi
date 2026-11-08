import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ui } from './shared.js';

// Facilities on an OpenStreetMap base map. Loaded only when the Map tab opens.
export default function FacilityMap({ api, stateId, onShowMissing }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api(`/locations/map${stateId ? `?stateId=${stateId}` : ''}`)
      .then((d) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, stateId]);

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

  useEffect(() => {
    if (!data || !map.current) return;
    layer.current.clearLayers();
    const bounds = [];
    for (const p of data.points) {
      const noFocal = !p.has_focal;
      const marker = L.circleMarker([p.lat, p.lon], {
        radius: p.verified || noFocal ? 6 : 5,
        color: noFocal ? '#c26a12' : p.verified ? '#087f73' : '#1d4f91',
        weight: 2,
        fillColor: noFocal ? '#c26a12' : p.verified ? '#087f73' : '#ffffff',
        fillOpacity: 1
      });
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
      bounds.push([p.lat, p.lon]);
    }
    if (bounds.length) map.current.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
  }, [data]);

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-4 text-sm text-[#2e4a44]">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-full bg-[#087f73]" />Field verified</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#1d4f91] bg-white" />Approximate (GRID3 or typed in)</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-full bg-[#c26a12]" />No Focal Person</span>
        {data && <span>{data.points.length} facilities shown</span>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div ref={box} role="region" aria-label="Map of facilities" className="h-[560px] overflow-hidden rounded-xl border border-[#dde7e4] bg-[#eaf1ef]" />
      {data && data.missing > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#8a4b08]">{data.missing} {data.missing === 1 ? 'facility has' : 'facilities have'} no location yet, so {data.missing === 1 ? 'it is' : 'they are'} not on the map.</span>
          {onShowMissing && <button type="button" onClick={onShowMissing} className={ui.outline}>Show them in the list</button>}
        </div>
      )}
    </div>
  );
}
