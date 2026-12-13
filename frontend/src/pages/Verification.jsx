import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { KIND_LABEL, monthName, periodText, resultText, shortDay, valueText } from '../lib/results.js';
import { ReviewControls, StatusBadge, UndoVerification } from '../components/plan/ResultsTab.jsx';
import AreaBox from '../components/layout/AreaBox.jsx';
import { placePath } from '../lib/place.js';

// The M&E Officer's page (requirements section 13): results waiting for
// verification, those returned or verified, and reporting completeness.
// Lists cover only the facilities in the officer's area. Since 13 December
// 2026 (board 13) one Area box narrows them to a state, LGA or facility, and
// each card names the whole place.

const TABS = [
  ['submitted', 'To verify'],
  ['returned', 'Returned'],
  ['verified', 'Verified'],
  ['completeness', 'Completeness']
];

const resultsPath = (ref) => `/plans/${encodeURIComponent(ref)}/results`;

function ResultCard({ api, row, onDone }) {
  const previous = row.previous_value != null
    ? `${KIND_LABEL[row.previous_kind]} ${valueText(row.previous_value, row.unit)} (to ${shortDay(row.previous_period_end)})`
    : null;
  return (
    <li className="rounded-xl border border-[#cddcd7] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-[#4a6660]">
            {placePath(row)} ·{' '}
            <Link to={resultsPath(row.reference_no)} className="font-semibold text-[#087f73] underline">{row.reference_no}</Link>
          </p>
          <p className="mt-1 text-sm text-[#2e4a44]">{row.statement}</p>
        </div>
        <StatusBadge status={row.status} />
      </div>
      <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs font-semibold text-[#087f73]">{KIND_LABEL[row.kind]}</p>
          <p>{periodText(row)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[#4d6660]">Result</p>
          <p className="text-base font-bold text-[#17322d]">{resultText(row, row.unit)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[#4d6660]">For comparison</p>
          <p>{previous || 'No earlier result'}</p>
          <p className="text-xs text-[#4a6660]">Target {valueText(row.target, row.unit)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[#4d6660]">Where it came from</p>
          <p>{row.source_note}</p>
          {row.note && <p className="text-xs text-[#4a6660]">{row.note}</p>}
          <p className="text-xs text-[#4a6660]">By {row.recorded_by_name}</p>
        </div>
      </div>
      {row.review_comment && (
        <p className="mt-2 text-sm text-[#4d6660]">
          {row.status === 'returned' ? 'Returned' : 'Verified'}{row.reviewed_by_name ? ` by ${row.reviewed_by_name}` : ''}: “{row.review_comment}”
        </p>
      )}
      {row.status === 'submitted' && <ReviewControls api={api} result={row} onDone={onDone} />}
      {row.can_undo && <UndoVerification api={api} result={row} onDone={onDone} />}
    </li>
  );
}

function CompletenessList({ title, note, rows, render, empty }) {
  return (
    <section className="space-y-2 rounded-xl border border-[#cddcd7] bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-[#17322d]">{title}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${rows.length ? 'bg-[#fff1d6] text-[#8a4b08]' : 'bg-[#d9efe9] text-[#064b3e]'}`}>{rows.length}</span>
      </div>
      <p className="text-sm text-[#4a6660]">{note}</p>
      {rows.length ? (
        <ul className="divide-y divide-[#eaf0ee] text-sm">{rows.map(render)}</ul>
      ) : (
        <p className="text-sm text-[#064b3e]">{empty}</p>
      )}
    </section>
  );
}

function Completeness({ data }) {
  const place = (r) => placePath(r);
  const objectiveRow = (extra) => (r) => (
    <li key={`${r.objective_id}`} className="py-2">
      <p className="text-xs text-[#4a6660]">{place(r)} · <Link to={resultsPath(r.reference_no)} className="font-semibold text-[#087f73] underline">{r.reference_no}</Link></p>
      <p className="text-[#17322d]">{r.statement}</p>
      {extra && <p className="text-xs text-[#8a4b08]">{extra(r)}</p>}
    </li>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <CompletenessList
        title={`Not reporting for ${monthName(data.month)}`}
        note="Approved plans still running with no monthly result for last month."
        rows={data.not_reporting}
        empty="Every running plan reported last month."
        render={(r) => (
          <li key={r.plan_id} className="py-2">
            <p className="font-semibold text-[#17322d]">{r.facility_name} <span className="font-normal text-[#4a6660]">· {r.lga_name} › {r.state_name}</span></p>
            <p className="text-xs text-[#4d6660]">
              <Link to={resultsPath(r.reference_no)} className="font-semibold text-[#087f73] underline">{r.reference_no}</Link>{' '}
              {r.objectives_missing === 1 ? '1 objective' : `${r.objectives_missing} objectives`} without a result ·{' '}
              {r.last_month_reported ? `last reported ${monthName(r.last_month_reported)}` : 'no monthly result yet'}
            </p>
          </li>
        )}
      />
      <CompletenessList
        title="Missing baseline"
        note="Objectives on approved plans with no baseline numbers recorded."
        rows={data.missing_baseline}
        empty="Every objective has its baseline."
        render={objectiveRow()}
      />
      <CompletenessList
        title="Endline overdue"
        note="The target date has passed and no endline is recorded."
        rows={data.missing_endline}
        empty="No endline is overdue."
        render={objectiveRow((r) => `Target date ${shortDay(r.target_date)}`)}
      />
      <CompletenessList
        title="No measurable target"
        note="Objectives on plans under review or approved that lack a baseline, a target or a unit, or whose target equals the baseline."
        rows={data.no_measurable_target}
        empty="Every objective can be measured."
        render={objectiveRow((r) => r.reason)}
      />
    </div>
  );
}

export default function Verification({ token, onSessionExpired }) {
  const api = useApi(token, onSessionExpired);
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : 'submitted';
  const [summary, setSummary] = useState(null);
  const [list, setList] = useState({ key: null, data: null });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const area = params.get('area') ? { id: params.get('area'), name: params.get('place') || 'Chosen place', level: params.get('level') || '' } : null;
  const areaQs = area ? `area=${encodeURIComponent(area.id)}` : '';
  const key = `${tab}#${reload}#${areaQs}`;
  const setArea = (unit) => {
    const next = new URLSearchParams(params);
    for (const k of ['area', 'place', 'level']) next.delete(k);
    if (unit) { next.set('area', unit.id); next.set('place', unit.name); if (unit.level) next.set('level', unit.level); }
    setMessage('');
    setParams(next);
  };

  useEffect(() => {
    let active = true;
    api(`/verification/summary${areaQs ? `?${areaQs}` : ''}`)
      .then((data) => { if (active) setSummary(data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reload, areaQs]);

  useEffect(() => {
    let active = true;
    const path = tab === 'completeness'
      ? `/verification/completeness${areaQs ? `?${areaQs}` : ''}`
      : `/verification/queue?status=${tab}${areaQs ? `&${areaQs}` : ''}`;
    api(path)
      .then((data) => { if (active) { setList({ key, data }); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, tab, key, areaQs]);

  const counts = summary ? {
    submitted: summary.waiting,
    returned: summary.returned,
    verified: summary.verified,
    completeness: summary.not_reporting + summary.missing_baseline + summary.missing_endline + summary.no_measurable_target
  } : {};
  const loading = list.key !== key;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-[#123f3a]">
          <ShieldCheck aria-hidden="true" className="h-6 w-6 text-[#087f73]" /> Verification
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-[#4a6660]">
          Results recorded by facilities in your area. Check each number against the register or report named, then verify it or
          return it with what needs correcting. Completeness shows who has not reported and what cannot be measured yet.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <AreaBox api={api} value={area} onChange={setArea} id="verification-area" />
      </div>

      <div role="tablist" aria-label="Verification lists" className="flex flex-wrap gap-1 rounded-xl bg-[#e9f1ef] p-1">
        {TABS.map(([id, text]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id}
            onClick={() => {
              setMessage('');
              const next = new URLSearchParams(params);
              if (id === 'submitted') next.delete('tab'); else next.set('tab', id);
              setParams(next);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${tab === id ? 'bg-white text-[#064b3e] shadow-sm' : 'text-[#4d6660] hover:text-[#17322d]'}`}>
            {text}{counts[id] ? ` (${counts[id]})` : ''}
          </button>
        ))}
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && !error && <p role="status" className="text-sm text-[#4a6660]">Loading…</p>}

      {!loading && tab === 'completeness' && list.data && <Completeness data={list.data} />}

      {!loading && tab !== 'completeness' && list.data && (
        list.data.length ? (
          <ul className="space-y-3">
            {list.data.map((row) => (
              <ResultCard key={row.id} api={api} row={row}
                onDone={(text) => { setMessage(`${text} (${row.facility_name}, ${KIND_LABEL[row.kind].toLowerCase()} ${periodText(row)})`); setReload((k) => k + 1); }} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-8 text-center text-sm text-[#4a6660]">
            {tab === 'submitted' ? 'Nothing is waiting for you to verify.' : tab === 'returned' ? 'No results are waiting for a facility to correct them.' : 'No verified results yet.'}
          </p>
        )
      )}
    </div>
  );
}
