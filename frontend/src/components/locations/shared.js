// Labels and styles shared by the Locations page.

export const LOCATION = {
  verified: { label: 'Field verified', cls: 'bg-[#e6f4f0] text-[#064b3e]' },
  grid3: { label: 'GRID3 provisional', cls: 'bg-[#eaf0fa] text-[#1d4f91]' },
  other: { label: 'Entered by hand', cls: 'bg-[#f1eefa] text-[#4a3a8a]' },
  missing: { label: 'No location', cls: 'bg-[#eef1f0] text-[#3f4f4b]' }
};

// Stored values of facilities.coordinate_source, with the words people see.
export const SOURCES = [
  ['GRID3 provisional', 'GRID3'],
  ['NHFR registry', 'NHFR registry'],
  ['Field verified', 'Field visit (GPS)'],
  ['Other', 'Other']
];

export const FACILITY_TYPES = [
  'Primary Health Centre', 'Comprehensive Health Centre', 'Health post', 'General hospital', 'Government hospital',
  'Mission hospital', 'Specialist hospital', 'Teaching hospital', 'University clinic', 'Private clinic', 'Private hospital'
];

export const STRENGTH = {
  strong: { label: 'Strong match', cls: 'bg-[#e6f4f0] text-[#064b3e]' },
  check: { label: 'Check first', cls: 'bg-[#fff3e0] text-[#8a4b08]' },
  weak: { label: 'Weak: probably not', cls: 'bg-[#fbe9e6] text-[#8f2f22]' },
  shared: { label: 'Cannot tell apart', cls: 'bg-[#fff3e0] text-[#8a4b08]' }
};

// Spreadsheet column names we recognise.
export const FACILITY_COLUMNS = {
  lga: ['lga', 'lga_name', 'local_government_area'],
  facility: ['facility', 'facility_name', 'original_facility_name', 'name', 'health_facility'],
  type: ['facility_type', 'type'],
  nhfr: ['nhfr_code', 'nhfr', 'hfr_code', 'facility_code'],
  lat: ['latitude', 'lat'],
  lon: ['longitude', 'lon', 'long', 'lng'],
  source: ['coordinate_source', 'source', 'location_source']
};

export const GRID3_COLUMNS = {
  ref: ['globalid', 'global_id', 'objectid', 'object_id', 'fid', 'id', 'uuid', 'facility_id', 'hf_id'],
  name: ['facility_name', 'primary_name', 'prim_name', 'name', 'hf_name', 'facility'],
  state: ['state_name', 'statename', 'state'],
  lga: ['lga_name', 'lganame', 'lga'],
  lat: ['latitude', 'lat', 'y', 'ycoord', 'y_coord'],
  lon: ['longitude', 'lon', 'long', 'lng', 'x', 'xcoord', 'x_coord'],
  nhfr: ['hfr_code', 'nhfr_code', 'facility_code', 'hfr_id', 'nhfr', 'hfrcode'],
  type: ['facility_type', 'type', 'category', 'facility_level', 'level']
};

export const placeKey = (name) => String(name || '').toLowerCase().replace(/\bstate\b/g, '').replace(/[^a-z0-9]/g, '');

export const ui = {
  field: 'mt-1 w-full rounded-lg border border-[#9fb5af] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/20',
  label: 'block text-xs font-semibold text-[#2e4a44]',
  primary: 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066b61] disabled:opacity-60',
  secondary: 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#17322d] hover:bg-[#f3f7f6] disabled:opacity-60',
  outline: 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#087f73] bg-white px-4 py-2 text-sm font-semibold text-[#087f73] hover:bg-[#f3f7f6] disabled:opacity-60',
  danger: 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#c45a4a] bg-white px-4 py-2 text-sm font-semibold text-[#a1392b] hover:bg-[#fbf3f2] disabled:opacity-60',
  card: 'rounded-xl border border-[#cddcd7] bg-white',
  panel: 'space-y-4 rounded-xl border-2 border-[#087f73] bg-white p-5'
};

export const formatDate = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
