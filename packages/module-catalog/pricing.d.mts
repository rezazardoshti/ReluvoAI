export type AddonId = 'zeiten' | 'arbeitsplan' | 'abwesenheiten' | 'dokumente' | 'rechnungen';
export interface PriceCatalog {
  id: string | null;
  number: number;
  includedEmployees: number;
  renewals?: Record<string, number>;
  terms?: Record<string, number>;
  referencePrices?: Record<string, number>;
  fixedPrices?: Record<string, number>;
  baseCents: number;
  extraEmployeeCents: number;
  addons: Record<AddonId, { name: string; unitCents: number; basis: 'employee' | 'company' }>;
}
export interface PriceLine {
  code: string;
  name: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
}
export const addonIds: AddonId[];
export const baseModules: string[];
export const defaultCatalog: PriceCatalog;
export const presets: { id: string; name: string; description: string; addons: AddonId[] }[];
export function normalizeAddons(value: unknown): AddonId[];
export function validateCatalog(c: PriceCatalog): PriceCatalog;
export function quoteNet(
  catalog: PriceCatalog,
  employees: number,
  selection: AddonId[],
): { employees: number; selected: AddonId[]; lines: PriceLine[]; totalCents: number };
export function billingMoney(cents: number): string;
export function presetName(selection: AddonId[]): string;
export function selectionChange(
  current: AddonId[],
  next: AddonId[],
): { added: AddonId[]; removed: AddonId[]; immediate: AddonId[]; next: AddonId[] };
export function billableModule(
  path: string,
): { company?: string; mobile?: boolean; module: string } | null;
