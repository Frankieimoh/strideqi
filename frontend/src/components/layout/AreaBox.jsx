import { useEffect, useState } from 'react';

// One Area box for lists that cover a place and everything under it
// (mockup boards 13 and 14, agreed 13 December 2026). Type part of a state,
// LGA or facility name and pick it. The org unit search only offers places
// inside the viewer's own area. value: { id, name, level } or null.
const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';

export default function AreaBox({ api, value, onChange, id = 'area-box', facilities = true }) {
  const [text, setText] = useState('');
  const [results, setResults] = useState({ q: '', units: [] });
  const q = text.trim();
  useEffect(() => {
    if (q.length < 2) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      api(`/org-units/search?q=${encodeURIComponent(q)}${facilities ? '' : '&areas=1'}`)
        .then((r) => { if (active) setResults({ q, units: r.units || [] }); })
        .catch(() => { if (active) setResults({ q, units: [] }); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [api, q, facilities]);
  const found = q.length < 2 ? null : results.q === q ? results.units : [];

  const pick = (u) => {
    setText('');
    onChange({ id: u.id, name: u.name, level: u.level_name });
  };

  return (
    <div className="relative min-w-[240px] max-w-md flex-1">
      <label htmlFor={id} className={label}>
        Area{value ? `: ${value.name}${value.level ? ` (${value.level})` : ''}` : ''}
        {value && <button type="button" onClick={() => onChange(null)} className="ml-2 font-semibold text-[#087f73] underline-offset-2 hover:underline">Show all</button>}
      </label>
      <input id={id} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off"
        placeholder={value ? 'Type another place' : `All of your area: type a state, LGA${facilities ? ' or facility' : ''}`}
        className={field} />
      {found && (
        <ul role="listbox" aria-label="Matching places" className="absolute left-0 right-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-lg border border-[#c9d8d4] bg-white text-sm shadow-lg">
          {found.length === 0 && <li className="px-3 py-2 text-[#4d6660]">{results.q === q ? 'No place in your area matches.' : 'Searching…'}</li>}
          {found.map((u) => (
            <li key={u.id} role="option" aria-selected="false">
              <button type="button" onClick={() => pick(u)} className="w-full px-3 py-2 text-left hover:bg-[#f3f8f6]">
                <strong>{u.name}</strong> <span className="text-xs text-[#4d6660]">{u.level_name}{u.path ? ` · ${u.path}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

