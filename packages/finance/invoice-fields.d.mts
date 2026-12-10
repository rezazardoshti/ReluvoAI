export const invoiceUnitGroups: ReadonlyArray<{
  label: string;
  units: Readonly<Record<string, string>>;
}>;
export function invoiceUnitCode(value: string): string | undefined;
export function germanVatId(value: string | null | undefined): string | undefined;
export function germanTaxNumber(value: string | null | undefined): string | undefined;
