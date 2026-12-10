export const invoiceUnitGroups = [
  {
    system: 'general',
    label: 'Allgemein',
    units: {
      Stück: 'C62',
      Stunden: 'HUR',
      Tage: 'DAY',
      Leistung: 'C62',
      Pauschale: 'LS',
      kWh: 'KWH',
    },
  },
  { system: 'metric', label: 'Länge', units: { km: 'KMT', m: 'MTR', cm: 'CMT', mm: 'MMT' } },
  { system: 'metric', label: 'Fläche', units: { 'm²': 'MTK', 'cm²': 'CMK', 'mm²': 'MMK' } },
  {
    system: 'metric',
    label: 'Volumen und Masse',
    units: {
      'm³': 'MTQ',
      'cm³': 'CMQ',
      'mm³': 'MMQ',
      l: 'LTR',
      ml: 'MLT',
      t: 'TNE',
      kg: 'KGM',
      g: 'GRM',
    },
  },
  {
    system: 'imperial',
    label: 'Länge und Fläche',
    units: { in: 'INH', ft: 'FOT', yd: 'YRD', mi: 'SMI', 'in²': 'INK', 'ft²': 'FTK', 'yd²': 'YDK' },
  },
  {
    system: 'imperial',
    label: 'Volumen und Masse',
    units: {
      'in³': 'INQ',
      'ft³': 'FTQ',
      'yd³': 'YDQ',
      'gal (US)': 'GLL',
      'gal (UK)': 'GLI',
      lb: 'LBR',
      oz: 'ONZ',
    },
  },
];

const codes = new Map(invoiceUnitGroups.flatMap(({ units }) => Object.entries(units)));

export function invoiceUnitCode(value) {
  return codes.get(value.trim().replace(/\^?2$/, '²').replace(/\^?3$/, '³'));
}

export function germanVatId(value) {
  const normalized = value?.replace(/\s+/gu, '').toUpperCase() ?? '';
  return /^DE[0-9]{9}$/.test(normalized) ? normalized : undefined;
}

export function germanTaxNumber(value) {
  const trimmed = value?.trim().replace(/\s*\/\s*/gu, '/') ?? '';
  return /^(?:[0-9]{13}|[0-9]{3}\/[0-9]{4}\/[0-9]{4}|[0-9]{2,3}\/[0-9]{3}\/[0-9]{4,5})$/.test(
    trimmed,
  )
    ? trimmed
    : undefined;
}
