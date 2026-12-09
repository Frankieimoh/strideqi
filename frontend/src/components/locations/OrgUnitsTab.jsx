import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';

// Org units tab (mockup 1, first version, 8 December 2026). Read only for now:
// the levels, the tree opened one branch at a time, a search, and the details
// of the chosen unit. Facility details are still edited on the Facilities tab.

const card = 'rounded-xl border border-[#cddcd7] bg-white p-4';
const muted = 'text-xs text-[#4d6660]';
const pill = 'ml-1 rounded-full bg-[#e6f4f0] px-2 py-0.5 text-[11px] font-normal text-[#064b3e]';

function Levels({ levels }) {
  return (
    <section aria-labelledby="ou-levels" className={`${card} lg:w-80 lg:flex-none`}>
      <h3 id="ou-levels" className="text-base font-semibold text-[#17322d]">Levels</h3>
      <p className={`${muted} mt-1`}>From the top down. Everyone sees the units below the one their role is attached to.</p>
      <ol className="mt-3 space-y-2">
        {levels.map((lv) => (
          <li key={lv.id} className="flex items-center gap-3 rounded-lg border border-[#e3ebe9] px-3 py-2">
            <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-[#e6f4f0] text-xs font-semibold text-[#064b3e]">{lv.depth}</span>
            <span className="flex-1 text-sm font-semibold text-[#17322d]">
              {lv.name}
              {lv.code_in_plan_reference && <span className={pill}>code in plan reference</span>}
              {lv.plans_made_here && <span className={pill}>plans are made here</span>}
            </span>
            <span className={muted}>{lv.unit_count} {lv.unit_count === 1 ? 'unit' : 'units'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Branch({ api, unit, depth, selected, onSelect, openIds, toggle }) {
  const open = openIds.has(unit.id);
  const [children, setChildren] = useState(null);
  useEffect(() => {
    if (!open || children) return undefined;
    let active = true;
    api(`/org-units/children?parent=${unit.id}`).then((r) => { if (active) setChildren(r.units); }).catch(() => { if (active) setChildren([]); });
    return () => { active = false; };
  }, [api, open, children, unit.id]);

  const isSelected = selected === unit.id;
  return (
    <li>
      <div className={`flex items-center gap-1 rounded-lg py-1.5 pr-2 text-sm ${isSelected ? 'bg-[#e6f4f0] font-semibold text-[#064b3e]' : 'text-[#17322d] hover:bg-[#f3f8f6]'}`}
        style={{ paddingLeft: `${depth * 20 + 4}px` }}>
        {unit.child_count > 0 ? (
          <button type="button" onClick={() => toggle(unit.id)} aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${unit.name}`}
            className="rounded p-0.5 text-[#4d6660] hover:bg-white">
            {open ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
          </button>
        ) : <span className="w-5" />}
        <button type="button" onClick={() => onSelect(unit.id)} className="flex-1 text-left">
          {unit.name}
          <span className={`${muted} ml-2 font-normal`}>
            {unit.level_name}{unit.code && unit.level_code === 'state' ? ` · ${unit.code}` : ''}
            {unit.child_count > 0 ? ` · ${unit.child_count} below` : ''}{!unit.is_open ? ' · closed' : ''}
          </span>
        </button>
      </div>
      {open && (
        children === null
          ? <p className={muted} style={{ paddingLeft: `${(depth + 1) * 20 + 28}px` }}>Loading…</p>
          : (
            <ul>
              {children.map((c) => (
                <Branch key={c.id} api={api} unit={c} depth={depth + 1} selected={selected} onSelect={onSelect} openIds={openIds} toggle={toggle} />
              ))}
            </ul>
          )
      )}
    </li>
  );
}

function Details({ api, unitId }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setDetail(null);
    setError('');
    api(`/org-units/${unitId}`).then((d) => { if (active) setDetail(d); }).catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, unitId]);

  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!detail) return <p className={muted}>Loading…</p>;
  const { unit, path, people, plans, units_below: below } = detail;
  return (
    <div className="space-y-2 text-sm text-[#17322d]">
      <p className="text-base font-semibold">{unit.name}</p>
      {path.length > 0 && <p className={muted}>{path.map((p) => p.name).join(' › ')}</p>}
      <p><span className="text-[#4d6660]">Level:</span> {unit.level_name}{unit.code ? ` · code ${unit.code}` : ''}</p>
      {below > 0 && <p><span className="text-[#4d6660]">Units below:</span> {below}</p>}
      <p><span className="text-[#4d6660]">CQI plans here and below:</span> {plans.total} ({plans.open} open)</p>
      <div>
        <p className="text-[#4d6660]">People attached to this unit:</p>
        {people.length
          ? <ul className="mt-1 list-disc pl-5">{people.map((p) => <li key={p.role}>{p.count} {p.role}</li>)}</ul>
          : <p className={muted}>Nobody has a role at this unit itself.</p>}
      </div>
      {!unit.is_open && <p className="rounded-lg bg-[#fff1d9] p-2 text-xs text-[#8a4b08]">This facility is closed.</p>}
      {unit.level_code === 'facility' && <p className={muted}>NHFR code, coordinates and type are edited on the Facilities tab.</p>}
    </div>
  );
}

export default function OrgUnitsTab({ api }) {
  const [levels, setLevels] = useState([]);
  const [root, setRoot] = useState(null);
  const [openIds, setOpenIds] = useState(new Set());
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([api('/org-units/levels'), api('/org-units/children')])
      .then(([l, c]) => {
        if (!active) return;
        setLevels(l.levels);
        const top = c.units[0] || null;
        setRoot(top);
        if (top) { setOpenIds(new Set([top.id])); setSelected(top.id); }
      })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setFound(null); return undefined; }
    let active = true;
    const timer = setTimeout(() => {
      api(`/org-units/search?q=${encodeURIComponent(q)}`).then((r) => { if (active) setFound(r.units); }).catch(() => { if (active) setFound([]); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [api, query]);

  const toggle = (id) => setOpenIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  if (error) return <p role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;

  return (
    <div className="space-y-3 p-4">
      <p className="text-sm text-[#4d6660]">
        States, LGAs and facilities are org units in one tree. This view is read only for now; states, LGAs and facilities are still added and changed on their own tabs.
      </p>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <Levels levels={levels} />
        <section aria-labelledby="ou-tree" className={`${card} min-w-0 flex-1`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 id="ou-tree" className="text-base font-semibold text-[#17322d]">Org unit tree</h3>
            <label className="flex items-center gap-2 text-sm text-[#4d6660]">
              <Search aria-hidden="true" className="h-4 w-4" />
              <span className="sr-only">Find a unit</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find by name or code"
                className="w-56 rounded-lg border border-[#b4c9c3] px-3 py-1.5 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15" />
            </label>
          </div>
          <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-start">
            <div className="min-w-0 flex-1">
              {found ? (
                <ul className="space-y-1">
                  {found.length === 0 && <li className={muted}>No unit matches.</li>}
                  {found.map((u) => (
                    <li key={u.id}>
                      <button type="button" onClick={() => setSelected(u.id)}
                        className={`w-full rounded-lg px-2 py-1.5 text-left text-sm ${selected === u.id ? 'bg-[#e6f4f0] font-semibold text-[#064b3e]' : 'hover:bg-[#f3f8f6]'}`}>
                        {u.name} <span className={`${muted} font-normal`}>{u.level_name}{u.path ? ` · ${u.path}` : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                root && (
                  <ul className="max-h-[560px] overflow-y-auto">
                    <Branch api={api} unit={root} depth={0} selected={selected} onSelect={setSelected} openIds={openIds} toggle={toggle} />
                  </ul>
                )
              )}
            </div>
            <aside aria-label="Chosen unit" className="rounded-lg border border-[#e3ebe9] p-4 md:w-80 md:flex-none">
              {selected ? <Details api={api} unitId={selected} /> : <p className={muted}>Choose a unit to see its details.</p>}
            </aside>
          </div>
        </section>
      </div>
    </div>
  );
}
