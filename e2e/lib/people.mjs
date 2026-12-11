// The test accounts. Each has a fixed id so tests can name them.
export const id = (n) => `e2e00000-0000-4000-8000-0000000000${n}`;

export const PEOPLE = {
  admin: { id: id('01'), name: 'Super Admin (test)', role: 'super_admin', scope: 'national' },
  focal: { id: id('10'), name: 'Focal Person (test)', role: 'facility_focal', scope: 'facility', place: 'stLukes' },
  team: { id: id('11'), name: 'Team Member (test)', role: 'facility_team_member', scope: 'facility', place: 'stLukes' },
  // An added role (System setup › Roles), made by reset-db.mjs.
  fsup: { id: id('12'), name: 'Facility Supervisor (test)', role: 'facility_cqi_supervisor', scope: 'facility', place: 'stLukes' },
  lga: { id: id('04'), name: 'LGA Supervisor Uyo (test)', role: 'lga_supervisor', scope: 'lga', place: 'uyo' },
  coordinator: { id: id('05'), name: 'State Coordinator AK (test)', role: 'state_coordinator', scope: 'state', place: 'ak' },
  gon: { id: id('06'), name: 'GON Akwa Ibom (test)', role: 'gon_administrator', scope: 'state', place: 'ak' },
  gonCr: { id: id('07'), name: 'GON Cross River (test)', role: 'gon_administrator', scope: 'state', place: 'cr' },
  me: { id: id('17'), name: 'M&E Akwa Ibom (test)', role: 'me_officer', scope: 'state', place: 'ak' }
};

// Places. Fixed ids too.
export const PLACES = {
  ak: { id: id('91'), code: 'AK', name: 'Akwa Ibom' },
  cr: { id: id('92'), code: 'CR', name: 'Cross River' },
  uyo: { id: id('93'), name: 'Uyo', state: 'ak' },
  eket: { id: id('94'), name: 'Eket', state: 'ak' },
  calabar: { id: id('95'), name: 'Calabar Municipal', state: 'cr' },
  stLukes: { id: id('96'), name: "St. Luke's Hospital Anua", lga: 'uyo', type: 'Secondary' },
  ikotEbok: { id: id('97'), name: 'Ikot Ebok PHC', lga: 'eket', type: 'Primary' },
  calabarGh: { id: id('98'), name: 'Calabar General Hospital', lga: 'calabar', type: 'Secondary' }
};
