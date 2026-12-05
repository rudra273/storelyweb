/** GST state and union territory codes, as printed on invoices ("27 - Maharashtra"). */
const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '97': 'Other Territory',
}

// Older and special codes a stored address may still carry; not offered in pickers.
const NAMES: Record<string, string> = { ...STATES, '25': 'Daman and Diu', '28': 'Andhra Pradesh (Old)', '99': 'Centre Jurisdiction' }

/** The state's name alone ("Maharashtra"), or null for an unknown code. */
export function stateName(code: string | null | undefined): string | null {
  return (code && NAMES[code]) || null
}

export function stateLabel(code: string | null | undefined): string | null {
  if (!code) return null
  return STATES[code] ? `${code} - ${STATES[code]}` : code
}

/** Every state as [code, "27 - Maharashtra"], in code order, for pickers. */
export const STATE_OPTIONS: [string, string][] = Object.keys(STATES).sort().map(code => [code, `${code} - ${STATES[code]}`])
