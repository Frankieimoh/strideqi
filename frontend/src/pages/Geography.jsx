import { useEffect, useState } from 'react';
import { Building2, MapPinned, Map, Search } from 'lucide-react';

const API = 'http://localhost:4000/api/geography';

export default function Geography({ token, onSessionExpired }) {
  const [states, setStates] = useState([]);
  const [lgas, setLgas] = useState([]);
  const [facilities, setFacilities] = useState([]);
  const [stateId, setStateId] = useState('');
  const [lgaId, setLgaId] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        setLoading(true);
        setError('');

        const response = await fetch(`${API}/states`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        if (!response.ok) throw new Error('Unable to load states');

        const data = await response.json();
        setStates(data);

        const initial = data.find((s) => s.code === 'AK') || data[0];
        if (initial) setStateId(initial.id);
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    load();
    return () => controller.abort();
  }, [token, onSessionExpired]);

  useEffect(() => {
    if (!stateId) return;

    const controller = new AbortController();

    async function loadLgas() {
      try {
        const response = await fetch(
          `${API}/lgas?state_id=${encodeURIComponent(stateId)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }
        );

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        if (!response.ok) throw new Error('Unable to load LGAs');

        setLgas(await response.json());
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      }
    }

    loadLgas();
    return () => controller.abort();
  }, [stateId, token, onSessionExpired]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadFacilities() {
      try {
        const response = await fetch(`${API}/facilities`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        if (!response.ok) throw new Error('Unable to load facilities');

        setFacilities(await response.json());
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      }
    }

    loadFacilities();
    return () => controller.abort();
  }, [token, onSessionExpired]);

  const stateLgaIds = new Set(lgas.map((l) => l.id));

  const filtered = facilities.filter((facility) => {
    if (!stateLgaIds.has(facility.lga_id)) return false;
    if (lgaId && facility.lga_id !== lgaId) return false;

    return (
      facility.name.toLowerCase().includes(search.toLowerCase()) ||
      facility.lga_name.toLowerCase().includes(search.toLowerCase())
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          Geography Management
        </h2>
        <p className="text-slate-500 mt-1">
          View registered states, LGAs, and health facilities.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: 'Registered States', value: states.length, Icon: MapPinned },
          { label: 'LGAs in State', value: lgas.length, Icon: Map },
          { label: 'Visible Facilities', value: filtered.length, Icon: Building2 },
        ].map(({ label, value, Icon }) => (
          <div key={label} className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
            <Icon className="text-blue-700 mb-3" size={22} />
            <p className="text-3xl font-bold">{value}</p>
            <p className="text-sm text-slate-500 mt-1">{label}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="text-sm font-medium">
            State
            <select
              value={stateId}
          onChange={(e) => {
              setStateId(e.target.value);
              setLgaId('');
              setLgas([]);
          }}
              className="mt-2 w-full border border-slate-300 rounded-lg p-3 bg-white"
            >
              {states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-medium">
            LGA
            <select
              value={lgaId}
              onChange={(e) => setLgaId(e.target.value)}
              className="mt-2 w-full border border-slate-300 rounded-lg p-3 bg-white"
            >
              <option value="">All LGAs</option>
              {lgas.map((lga) => (
                <option key={lga.id} value={lga.id}>
                  {lga.name}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-medium">
            Search Facilities
            <div className="mt-2 flex items-center gap-2 border border-slate-300 rounded-lg px-3">
              <Search size={18} className="text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by facility or LGA"
                className="w-full py-3 outline-none"
              />
            </div>
          </label>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-200 font-semibold">
          Registered Health Facilities
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="p-4">S/N</th>
                <th className="p-4">Facility Name</th>
                <th className="p-4">LGA</th>
                <th className="p-4">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((facility, index) => (
                <tr key={facility.id} className="border-t border-slate-100">
                  <td className="p-4">{index + 1}</td>
                  <td className="p-4 font-medium">{facility.name}</td>
                  <td className="p-4">{facility.lga_name}</td>
                  <td className="p-4">
                    <span className={`rounded-full px-3 py-1 text-xs ${
                      facility.is_active
                        ? 'bg-green-50 text-green-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}>
                      {facility.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan="4" className="p-8 text-center text-slate-500">
                    No matching facilities found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
