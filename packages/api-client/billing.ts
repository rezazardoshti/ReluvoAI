export {
  addonIds,
  baseModules,
  defaultCatalog,
  presets,
  quoteNet,
  billingMoney,
  presetName,
  selectionChange,
  type AddonId,
  type PriceCatalog,
  type PriceLine,
} from '../module-catalog/pricing.mjs';
import type { AddonId, PriceCatalog, PriceLine } from '../module-catalog/pricing.mjs';
export const billingModuleNames: Record<string, string> = {
  personal: 'Personal',
  projekte: 'Projekte',
  zeiten: 'Arbeitszeit',
  arbeitsplan: 'Arbeitsplan',
  abwesenheiten: 'Abwesenheiten',
  dokumente: 'Postfach',
  rechnungen: 'Finanzen',
};
export interface CompanyOffer {
  id: string;
  name: string;
  modules: string[];
  cents: number;
  months: number;
  renewal: number;
  archived_at?: string | null;
  company_id?: string | null;
}
export interface ContractVersion {
  id: string;
  title: string;
  company_id: string;
  firm: string;
  created_at: string;
  reviewed_at: string | null;
  sent_at: string | null;
  withdrawn_at: string | null;
  state: string;
  cents: number;
}
export interface BillingState {
  contracts: ContractVersion[];
  trialEnd: string | null;
  bookedTrialEnd: string | null;
  offers: CompanyOffer[];
  grants: { modules: string[]; ends_at: string | null }[];
  catalog: PriceCatalog;
  activeEmployees: number;
  canManage: boolean;
  subscription: {
    renewalMonths: number;
    offerId: string | null;
    termMonths: number;
    contractStart: string | null;
    contractEnd: string | null;
    noticeStatus: 'pending' | 'confirmed' | 'failed' | null;
    noticeEnd: string | null;
    freePackage: string | null;
    freeUntil: string | null;
    state: string;
    addons: AddonId[];
    scheduled_addons: AddonId[] | null;
    cancel_at_period_end: boolean;
    current_period_end: string | null;
    paid_through: string | null;
    version: number;
  };
  modules: string[];
  payment: {
    mode: string;
    ready: boolean;
    availableInCountry?: boolean;
    methods: string[];
    automaticTax?: boolean;
    checks?: { apiKey: boolean; webhook: boolean };
  };
  invoices: {
    id: string;
    invoice_number: string | null;
    state: string;
    total_cents: number;
    currency: string;
    hosted_url: string | null;
    pdf_url: string | null;
    created_at: string;
  }[];
  changes: {
    offer_name: string | null;
    accepted_at: string | null;
    target_addons: AddonId[];
    monthly_net_cents: number;
    id: string;
    kind: string;
    state: string;
    created_at: string;
    effective_at: string | null;
  }[];
}
export interface BillingQuote {
  freeTrialDays?: number | null;
  renewalMonths: number;
  offerName?: string;
  termMonths: number;
  id: string;
  kind: string;
  state: string;
  employees: number;
  selected: AddonId[];
  lines: PriceLine[];
  totalCents: number;
  previousCents: number;
  effectiveAt: string;
  expiresAt: string;
  dueNowCents: number | null;
  currency: 'EUR';
  version: number;
}
export interface Entitlements {
  modules: string[];
  closingTime?: boolean;
  state: string;
  validUntil: string | null;
}
export interface BillingPlatform {
  contracts: ContractVersion[];
  offers: CompanyOffer[];
  grants: { id: string; company_id: string; modules: string[]; ends_at: string | null }[];
  notices: {
    status: 'pending' | 'confirmed' | 'failed' | 'unknown';
    trial: boolean | null;
    id: string;
    name: string;
    reason: string;
    message: string;
    received_at: string;
    end_at: string;
  }[];
  catalog: PriceCatalog;
  revision: number;
  payment: {
    mode: string;
    ready: boolean;
    methods: string[];
    automaticTax?: boolean;
    checks?: { apiKey: boolean; webhook: boolean };
  };
  firms: {
    company_id: string;
    name: string;
    state: string;
    addons: AddonId[];
    active_employee_count: number;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    pending_state: string | null;
    pending_kind: string | null;
    accepted_at: string | null;
    booked_addons: AddonId[] | null;
    version: number;
    booked_trial_end?: string | null;
    term_months: number;
    contract_end: string | null;
    notice_status: 'pending' | 'confirmed' | 'failed' | null;
    notice_end: string | null;
    free_package: string | null;
    free_until: string | null;
    booked_name: string | null;
    booked_monthly_cents: number | null;
  }[];
  events: { action: string; occurred_at: string; company_name: string | null }[];
}

export interface StripeConnection {
  mode: string;
  connected: boolean;
  ready: boolean;
  name: string | null;
  publicName: string | null;
  nameMatches: boolean;
  expectedName: string;
  chargesEnabled: boolean | null;
  payoutsEnabled: boolean | null;
  checks: { apiKey: boolean; webhook: boolean };
  error: string | null;
}
