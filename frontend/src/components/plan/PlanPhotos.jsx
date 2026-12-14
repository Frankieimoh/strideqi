import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import PopUp, { CloseButton } from '../layout/PopUp.jsx';
import { fileUrl, photoToDataUrl } from '../../lib/photos.js';
import { shortDate } from '../../lib/meetings.js';

// Before and after photos (board 16). Only on plans whose template asks for
// "Numbers and photos", or a custom plan whose Focal Person turns them on.
// Before photos are added while the plan is written (needed to submit), after
// photos while it runs (needed to complete). M&E verifies the after photos
// with the endline. Shown on the Overview and, side by side, on Results.

const secondaryButton = 'inline-flex items-center gap-1.5 rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const field = 'w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';

function Thumb({ api, photo, canRemove, onRemoved, onOpen }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    let made = '';
    fileUrl(api, photo.id)
      .then((u) => { made = u; if (active) setUrl(u); else URL.revokeObjectURL(u); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (made) URL.revokeObjectURL(made); };
  }, [api, photo.id]);
  async function remove() {
    setBusy(true);
    try {
      await api(`/evidence/files/${photo.id}`, { method: 'DELETE' });
      onRemoved('Photo removed.');
    } catch (err) {
      onRemoved(err.message);
      setBusy(false);
    }
  }
  return (
    <figure className="relative w-36">
      <button type="button" onClick={() => url && onOpen(url, photo)} aria-label={`Open ${photo.purpose} photo`}
        className="block h-28 w-36 overflow-hidden rounded-lg border border-[#cddcd7] bg-[#f4f8f7]">
        {url ? <img src={url} alt={photo.caption || `${photo.purpose} photo`} className="h-full w-full object-cover" />
          : <span className="flex h-full items-center justify-center text-xs text-[#4a6660]">{failed ? 'Could not load' : 'Loading…'}</span>}
      </button>
      <figcaption className="mt-1 text-xs text-[#4a6660]">
        {shortDate(photo.uploaded_at)}
        {photo.verified_at && <span className="ml-1 inline-flex items-center gap-0.5 font-semibold text-[#064b3e]"><CheckCircle2 aria-hidden="true" className="h-3 w-3" /> Verified</span>}
      </figcaption>
      {canRemove && !photo.verified_at && (
        <button type="button" disabled={busy} onClick={remove} aria-label={`Remove ${photo.purpose} photo`}
          className="absolute right-1 top-1 rounded-md bg-white/90 p-1 text-[#8f2b1c] shadow hover:bg-white">
          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      )}
    </figure>
  );
}

function AddPhoto({ api, planId, purpose, spot, onDone }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  async function send(file) {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await photoToDataUrl(file);
      const r = await api(`/evidence/plans/${planId}/photos`, { method: 'POST', body: { purpose, spot_key: spot.key, data_url: dataUrl } });
      onDone(r.message);
    } catch (err) {
      onDone(err.message, true);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  return (
    <>
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1}
        aria-label={`${purpose === 'before' ? 'Before' : 'After'} photo: ${spot.label}`} onChange={(e) => send(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        className="flex h-28 w-36 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#9fd0c5] bg-[#f6fbf9] text-xs font-semibold text-[#087f73] hover:bg-[#e6f4f0] disabled:opacity-60">
        <ImagePlus aria-hidden="true" className="h-5 w-5" />
        {busy ? 'Sending…' : `Add ${purpose} photo`}
      </button>
    </>
  );
}

function SpotsEditor({ api, planId, spots, required, onDone, onCancel }) {
  const [rows, setRows] = useState(spots.length ? spots.map((s) => ({ ...s })) : [{ label: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(off = false) {
    setBusy(true);
    setError('');
    try {
      const body = off ? { spots: null } : { spots: rows.filter((r) => r.label.trim()).map((r) => ({ key: r.key, label: r.label.trim() })) };
      const r = await api(`/evidence/plans/${planId}/photo-spots`, { method: 'PUT', body });
      onDone(r.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <PopUp onClose={onCancel} labelledBy="spots-title">
      <div className="flex items-start justify-between gap-3 border-b border-[#e0e9e6] px-5 py-4">
        <div>
          <h4 id="spots-title" className="text-lg font-semibold text-[#17322d]">Places to photograph</h4>
          <p className="text-sm text-[#4a6660]">Each place gets a photo before the work starts and again at the end, taken from the same spot.</p>
        </div>
        <CloseButton onClick={onCancel} />
      </div>
      <div className="space-y-3 px-5 py-4">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-2">
            <input value={r.label} maxLength={120} onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              aria-label={`Place ${i + 1}`} placeholder="For example: Waste segregation bins at the ART clinic" className={field} />
            <button type="button" onClick={() => setRows((list) => list.filter((_, j) => j !== i))} aria-label={`Remove place ${i + 1}`}
              className="rounded-lg p-2 text-[#8f2b1c] hover:bg-[#fdf3f1]"><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
        ))}
        {rows.length < 8 && (
          <button type="button" onClick={() => setRows((list) => [...list, { label: '' }])} className="inline-flex items-center gap-1 text-sm font-semibold text-[#087f73] hover:underline">
            <Plus aria-hidden="true" className="h-4 w-4" /> Add a place
          </button>
        )}
        <p className="text-xs text-[#4a6660]">Removing a place also removes its photos.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          {!required && spots.length > 0
            ? <button type="button" disabled={busy} onClick={() => save(true)} className={`${secondaryButton} text-[#8f2b1c]`}>Turn photos off</button>
            : <span />}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
            <button type="button" disabled={busy || !rows.some((r) => r.label.trim().length >= 3)} onClick={() => save(false)} className={primaryButton}>
              {busy ? 'Saving…' : 'Save places'}
            </button>
          </div>
        </div>
      </div>
    </PopUp>
  );
}

export default function PlanPhotos({ api, plan, where = 'overview', onChanged }) {
  const [data, setData] = useState(null);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState({ text: '', error: false });
  const [editing, setEditing] = useState(false);
  const [big, setBig] = useState(null);

  useEffect(() => {
    let active = true;
    api(`/evidence/plans/${plan.id}/photos`)
      .then((body) => { if (active) setData(body); })
      .catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [api, plan.id, reload]);

  if (!data) return null;
  const done = (text, error = false) => {
    setEditing(false);
    setMessage({ text, error });
    setReload((n) => n + 1);
    onChanged?.();
  };

  if (!data.spots.length) {
    if (!data.can_change_spots || where !== 'overview') return null;
    return (
      <section aria-label="Before and after photos" className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-4 text-sm text-[#4d6660]">
        <p>
          <Camera aria-hidden="true" className="mr-1 inline h-4 w-4 text-[#087f73]" />
          Will photos show the change better than numbers, for example clean waste bins or a hand-washing point? You can ask for before and after photos.
        </p>
        <button type="button" onClick={() => setEditing(true)} className={`${secondaryButton} mt-2`}>Add before and after photos</button>
        {editing && <SpotsEditor api={api} planId={plan.id} spots={[]} required={data.template_requires} onDone={done} onCancel={() => setEditing(false)} />}
      </section>
    );
  }

  const showAfter = where === 'results' || plan.approval_status === 'approved';
  return (
    <section aria-labelledby={`photos-title-${where}`} className="space-y-3 rounded-xl border border-[#cddcd7] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={`photos-title-${where}`} className="flex items-center gap-1.5 font-semibold text-[#17322d]">
            <Camera aria-hidden="true" className="h-4 w-4 text-[#087f73]" /> Before and after photos
          </h3>
          <p className="text-sm text-[#4a6660]">
            {data.missing_before.length && plan.approval_status !== 'approved'
              ? `A before photo of each place is needed to submit the plan (${data.missing_before.length} missing).`
              : data.missing_after.length && plan.approval_status === 'approved'
                ? `An after photo of each place is needed to complete the plan (${data.missing_after.length} missing). M&E verifies them with the endline.`
                : 'Take the after photo from the same spot as the before photo.'}
            {' '}No people or documents in the picture.
          </p>
        </div>
        {data.can_change_spots && <button type="button" onClick={() => setEditing(true)} className={secondaryButton}>Change places</button>}
      </div>
      {message.text && <p role={message.error ? 'alert' : 'status'} className={`rounded-lg p-3 text-sm ${message.error ? 'bg-red-50 text-red-700' : 'bg-[#e6f4f0] text-[#064b3e]'}`}>{message.text}</p>}
      <div className="space-y-4">
        {data.spots.map((spot) => {
          const before = data.photos.filter((p) => p.spot_key === spot.key && p.purpose === 'before');
          const after = data.photos.filter((p) => p.spot_key === spot.key && p.purpose === 'after');
          return (
            <div key={spot.key} className="rounded-lg border border-[#e3ece9] p-3">
              <p className="text-sm font-semibold text-[#17322d]">{spot.label}</p>
              <div className={`mt-2 grid gap-4 ${showAfter ? 'md:grid-cols-2' : ''}`}>
                {[['before', before, data.can_add_before], ...(showAfter ? [['after', after, data.can_add_after]] : [])].map(([purpose, list, canAdd]) => (
                  <div key={purpose}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">{purpose === 'before' ? 'Before' : 'After'}</p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {list.map((p) => (
                        <Thumb key={p.id} api={api} photo={p} canRemove={canAdd} onRemoved={(t) => done(t, t !== 'Photo removed.')} onOpen={(url, photo) => setBig({ url, photo, spot })} />
                      ))}
                      {canAdd && list.length < 3 && <AddPhoto api={api} planId={plan.id} purpose={purpose} spot={spot} onDone={done} />}
                      {!list.length && !canAdd && <p className="text-sm text-[#8a4b08]">None yet.</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {editing && <SpotsEditor api={api} planId={plan.id} spots={data.spots} required={data.template_requires} onDone={done} onCancel={() => setEditing(false)} />}
      {big && (
        <PopUp onClose={() => setBig(null)} labelledBy="photo-big-title" className="w-[min(1000px,96vw)]">
          <div className="flex items-start justify-between gap-3 border-b border-[#e0e9e6] px-5 py-3">
            <h4 id="photo-big-title" className="font-semibold text-[#17322d]">{big.photo.purpose === 'before' ? 'Before' : 'After'}: {big.spot.label}</h4>
            <CloseButton onClick={() => setBig(null)} />
          </div>
          <img src={big.url} alt={`${big.photo.purpose} photo of ${big.spot.label}`} className="mx-auto max-h-[78vh] w-auto p-3" />
        </PopUp>
      )}
    </section>
  );
}
