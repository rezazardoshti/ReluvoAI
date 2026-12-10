import { normalizeAddons, type AddonId } from '../../../../packages/module-catalog/pricing.mjs';
interface Contract {
  state: string;
  addons: AddonId[];
  scheduled_addons: AddonId[] | null;
  current_period_end: Date | string | null;
}
interface Change {
  id: string;
  kind: string;
  state: string;
  employee_count: number;
  target_addons: AddonId[];
  price_snapshot: { immediate?: AddonId[] };
}
/** Stripe Checkout omits zero-quantity items; a confirmed zero-seat plan still owns its selected apps. */
export function zeroSeatAddons(
  contract: Contract,
  change: Change | undefined,
  periodStart: Date | null,
  startChangeId?: string,
): AddonId[] {
  const rolled = !!(
    periodStart &&
    contract.current_period_end &&
    periodStart >= new Date(contract.current_period_end)
  );
  let selected: AddonId[] = [];
  if (contract.scheduled_addons !== null)
    selected = rolled ? contract.scheduled_addons : contract.addons;
  else if (
    change &&
    change.employee_count === 0 &&
    (change.kind !== 'start' || change.id === startChangeId)
  ) {
    if (change.kind === 'downgrade' && change.state === 'scheduled' && !rolled)
      selected = contract.addons;
    else if (change.kind === 'upgrade' && ['accepted', 'checkout_pending'].includes(change.state))
      selected = change.price_snapshot.immediate ?? change.target_addons;
    else selected = change.target_addons;
  } else if (['active', 'past_due'].includes(contract.state)) selected = contract.addons;
  return normalizeAddons(selected).filter((id) => id !== 'rechnungen');
}
