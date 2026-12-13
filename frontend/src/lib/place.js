/** "Akwa Ibom › Uyo › St. Luke's" from a row with state, LGA and facility names. */
export const placePath = (row) => [row.state_name, row.lga_name, row.facility_name].filter(Boolean).join(' › ');
