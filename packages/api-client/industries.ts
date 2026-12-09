// Product choices for staff, scheduling and time-management use; not official industry codes.
export const industries = [
  'Bau und Handwerk',
  'Gebäudereinigung',
  'Garten- und Landschaftsbau',
  'Hausmeister- und Gebäudeservice',
  'Sicherheitsdienst',
  'Transport und Logistik',
  'Gastronomie und Hotellerie',
  'Handel',
  'Produktion und Industrie',
  'IT- und Bürodienstleistungen',
  'Personal- und Zeitarbeit',
  'Veranstaltungsservice',
] as const;
export const OTHER_INDUSTRY = '__other_industry__';
export function isListedIndustry(value: string) {
  return industries.some((industry) => industry === value);
}
