// Rules for the Locations page that need no database: NHFR code and
// coordinate checks, and matching our facility names to GRID3 names.

// NHFR codes look like 03/31/1/2/1/0004: state, LGA, ward/area digits, number.
export const NHFR_RE = /^\d{2}\/\d{2}\/\d\/\d\/\d\/\d{4}$/;

export function normalizeNhfr(code) {
  if (code === undefined || code === null) return null;
  const c = String(code).trim().replace(/\s+/g, '');
  return c ? c : null;
}

export function nhfrProblem(code) {
  if (!code) return null;
  return NHFR_RE.test(code) ? null : 'NHFR codes look like 03/31/1/2/1/0004.';
}

// Where a location came from. Stored in facilities.coordinate_source.
export const COORDINATE_SOURCES = ['Field verified', 'GRID3 provisional', 'NHFR registry', 'Other'];

// Nigeria, generously boxed.
export const NIGERIA = { minLat: 4.0, maxLat: 14.0, minLon: 2.6, maxLon: 14.7 };

export function toCoordinate(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : NaN;
}

// Returns a sentence saying what is wrong with a latitude/longitude pair, or null.
export function coordinateProblem(lat, lon) {
  if (lat === null && lon === null) return null;
  if (lat === null || lon === null) return 'Give both latitude and longitude, or neither.';
  if (Number.isNaN(lat) || Number.isNaN(lon)) return 'Latitude and longitude must be numbers, for example 5.0303 and 7.9587.';
  if (lat < NIGERIA.minLat || lat > NIGERIA.maxLat || lon < NIGERIA.minLon || lon > NIGERIA.maxLon) {
    if (lon >= NIGERIA.minLat && lon <= NIGERIA.maxLat && lat >= NIGERIA.minLon && lat <= NIGERIA.maxLon) {
      return 'This point is outside Nigeria. The latitude and longitude look swapped.';
    }
    return 'This point is outside Nigeria. Check the latitude and longitude.';
  }
  return null;
}

// Is a point far from where the state's other facilities are? Needs at least
// five located facilities to judge; pads their bounding box by about 50 km.
export function farFromState(lat, lon, points) {
  if (!points || points.length < 5 || lat === null || lon === null) return false;
  const lats = points.map((p) => Number(p.latitude));
  const lons = points.map((p) => Number(p.longitude));
  const pad = 0.45;
  return lat < Math.min(...lats) - pad || lat > Math.max(...lats) + pad
    || lon < Math.min(...lons) - pad || lon > Math.max(...lons) + pad;
}

export const samePoint = (a, b) => a && b
  && Math.abs(Number(a.latitude) - Number(b.latitude)) < 0.00001
  && Math.abs(Number(a.longitude) - Number(b.longitude)) < 0.00001;

// ---------- Name matching ----------

// Words that say what kind of facility it is, not which one.
const GENERIC = new Set([
  'primary', 'health', 'center', 'hospital', 'hospitals', 'clinic', 'clinics', 'general', 'comprehensive',
  'model', 'post', 'the', 'of', 'and', 'specialist', 'medical', 'maternity', 'cottage', 'operational',
  'base', 'infirmary', 'surgery', 'home', 'care', 'healthcare', 'services', 'service', 'ltd', 'limited',
  'centre', 'phc', 'chc', 'hc', 'hp', 'gh', 'dispensary', 'nursing', 'mission', 'memorial', 'community',
  'state', 'federal', 'teaching', 'university', 'family', 'women', 'children', 'foundation', 'unit'
]);

const SPELLINGS = [
  [/\bcentre\b/g, 'center'], [/\bphc\b/g, 'primary health center'], [/\bchc\b/g, 'comprehensive health center'],
  [/\bhosp\b/g, 'hospital'], [/\bgen\b/g, 'general'], [/\bst\b/g, 'saint'], [/\bmt\b/g, 'mount'], [/&/g, ' and ']
];

export function nameKey(name) {
  let s = String(name || '').toLowerCase().replace(/[’'`]/g, '');
  s = s.replace(/[^a-z0-9& ]+/g, ' ');
  for (const [re, to] of SPELLINGS) s = s.replace(re, to);
  return s.replace(/\s+/g, ' ').trim();
}

const tokens = (key) => key.split(' ').filter(Boolean);
export const distinctiveWords = (key, place = new Set()) => new Set(tokens(key).filter((t) => !GENERIC.has(t) && !place.has(t) && !/^\d+$/.test(t)));
const genericWords = (key) => new Set(tokens(key).filter((t) => GENERIC.has(t)));

// How close two facility names are.
// strong: the same distinctive words (only "Primary Health Centre" vs "Health Center" differ)
// check:  share at least two distinctive words, or half of them
// weak:   share one distinctive word, or only the kind of facility
// null:   nothing in common
// placeWords: words of the LGA's own name ("Uyo", "Eket"). Many facilities in
// an LGA carry its name, so it says nothing about which facility it is.
export function compareNames(ours, theirs, placeWords = []) {
  const a = nameKey(ours);
  const b = nameKey(theirs);
  if (!a || !b) return null;
  const place = new Set(placeWords.flatMap((w) => tokens(nameKey(w))));
  const da = distinctiveWords(a, place);
  const db = distinctiveWords(b, place);
  const common = [...da].filter((t) => db.has(t));
  const union = new Set([...da, ...db]);
  const jaccard = union.size ? common.length / union.size : 0;

  if (a === b || (da.size > 0 && da.size === db.size && common.length === da.size)) {
    return { strength: 'strong', score: 3 + jaccard, why: a === b ? 'Same name and LGA.' : 'Same name apart from words like "Primary Health Centre" and "Health Center"; same LGA.' };
  }
  if (common.length >= 2 || (common.length >= 1 && jaccard >= 0.5)) {
    return { strength: 'check', score: 2 + jaccard, why: `Both mention ${quoteList(common)} in the same LGA, but the names differ. Confirm before using it.` };
  }
  if (common.length === 1) {
    return { strength: 'weak', score: 1 + jaccard, why: `Only ${quoteList(common)} matches. Probably a different facility.` };
  }
  const ga = genericWords(a);
  const sharedGeneric = [...genericWords(b)].filter((t) => ga.has(t));
  if (sharedGeneric.length && da.size === 0 && db.size === 0) {
    return { strength: 'weak', score: 0.5, why: 'Only the kind of facility matches.' };
  }
  return null;
}

function quoteList(words) {
  const q = words.map((w) => `"${w.replace(/^\w/, (c) => c.toUpperCase())}"`);
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}` : q[0];
}

// Best GRID3 record for one facility, from candidates in its LGA. Records
// rejected before for this facility, or already used by another facility, are skipped.
export function bestCandidate(facilityName, candidates, { rejected = new Set(), usedRefs = new Map(), facilityId, placeWords = [] } = {}) {
  let best = null;
  for (const c of candidates) {
    if (rejected.has(c.ref)) continue;
    const owner = usedRefs.get(c.ref);
    if (owner && owner !== facilityId) continue;
    const m = compareNames(facilityName, c.name, placeWords);
    if (!m) continue;
    if (!best || m.score > best.match.score) best = { candidate: c, match: m };
  }
  return best;
}

// Turn a GRID3 file's column names into our fields. Returns the column name
// chosen for each field (or null), using the first that exists.
export const GRID3_COLUMNS = {
  ref: ['globalid', 'global_id', 'objectid', 'object_id', 'fid', 'id', 'uuid', 'facility_id', 'hf_id'],
  name: ['facility_name', 'primary_name', 'prim_name', 'name', 'hf_name', 'facility'],
  state: ['state_name', 'statename', 'state'],
  lga: ['lga_name', 'lganame', 'lga'],
  lat: ['latitude', 'lat', 'y', 'ycoord', 'y_coord'],
  lon: ['longitude', 'lon', 'long', 'lng', 'x', 'xcoord', 'x_coord'],
  nhfr: ['hfr_code', 'nhfr_code', 'facility_code', 'hfr_id', 'nhfr', 'hfrcode', 'code'],
  type: ['facility_type', 'type', 'category', 'facility_level', 'level']
};

export function guessGrid3Columns(headers) {
  const lower = new Map(headers.map((h) => [String(h).trim().toLowerCase().replace(/\s+/g, '_'), h]));
  const out = {};
  for (const [field, options] of Object.entries(GRID3_COLUMNS)) {
    const hit = options.find((o) => lower.has(o));
    out[field] = hit ? lower.get(hit) : null;
  }
  return out;
}

// Names of states and LGAs written differently: "Akwa Ibom State", "AKWA-IBOM", "Calabar-Municipal".
export const placeKey = (name) => String(name || '').toLowerCase().replace(/\bstate\b/g, '').replace(/[^a-z0-9]/g, '');

// For an LGA name that does not exist, the closest existing one (for "Did you mean").
export function closestName(name, names) {
  const k = placeKey(name);
  let best = null;
  for (const n of names) {
    const d = editDistance(k, placeKey(n));
    if (!best || d < best.d) best = { name: n, d };
  }
  return best && best.d <= Math.max(2, Math.floor(k.length / 4)) ? best.name : null;
}

export function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}
