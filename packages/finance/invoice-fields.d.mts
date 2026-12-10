export const invoiceUnitGroups: ReadonlyArray<{
  system: 'general' | 'metric' | 'imperial';
  label: string;
  units: Readonly<Record<string, string>>;
}>;
export function invoiceUnitCode(value: string): string | undefined;
export function germanVatId(value: string | null | undefined): string | undefined;
export function germanTaxNumber(value: string | null | undefined): string | undefined;
