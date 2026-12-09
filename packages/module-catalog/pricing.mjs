export const addonIds = ['zeiten', 'arbeitsplan', 'abwesenheiten', 'dokumente', 'rechnungen'];
export const baseModules = ['personal', 'projekte'];
export const defaultCatalog = {
  id: null,
  number: 2,
  includedEmployees: 5,
  baseCents: 1999,
  extraEmployeeCents: 200,
  addons: {
    zeiten: { name: 'Zeiterfassung', unitCents: 49, basis: 'employee' },
    arbeitsplan: { name: 'Arbeitsplan', unitCents: 29, basis: 'employee' },
    abwesenheiten: { name: 'Abwesenheiten', unitCents: 99, basis: 'employee' },
    dokumente: { name: 'Postfach', unitCents: 49, basis: 'employee' },
    rechnungen: { name: 'Finanzen', unitCents: 1499, basis: 'company' },
  },
};
export const presets = [
  { id: 'basis', name: 'Basis', description: 'Personal und Projekte', addons: [] },
  {
    id: 'team',
    name: 'Team',
    description: 'Zeit, Planung und Abwesenheiten',
    addons: ['zeiten', 'arbeitsplan', 'abwesenheiten'],
  },
  {
    id: 'komplett',
    name: 'Komplett',
    description: 'Team mit Finanzen und Postfach',
    addons: [...addonIds],
  },
];
export function normalizeAddons(value) {
  if (
    !Array.isArray(value) ||
    value.some((id) => !addonIds.includes(id)) ||
    new Set(value).size !== value.length
  )
    throw Error('Bitte gültige Zusatz-Apps auswählen.');
  return addonIds.filter((id) => value.includes(id));
}
export function validateCatalog(c) {
  if (
    !c ||
    !Number.isSafeInteger(c.includedEmployees) ||
    c.includedEmployees < 0 ||
    c.includedEmployees > 1000000
  )
    throw Error('Ungültige enthaltene Mitarbeiterzahl.');
  const fixed = c.fixedPrices ?? {};
  if (
    typeof fixed !== 'object' ||
    Array.isArray(fixed) ||
    Object.entries(fixed).some(
      ([id, cents]) =>
        !presets.some((p) => p.id === id) ||
        !Number.isSafeInteger(cents) ||
        cents < 1 ||
        cents > 10000000,
    )
  )
    throw Error('Bitte einen gültigen monatlichen Paketpreis eintragen.');
  if (
    c.terms != null &&
    (typeof c.terms !== 'object' ||
      Array.isArray(c.terms) ||
      Object.entries(c.terms).some(
        ([id, months]) =>
          !presets.some((p) => p.id === id) ||
          !Number.isInteger(months) ||
          months < 0 ||
          months > 36,
      ))
  )
    throw Error('Ungültige Vertragslaufzeit.');
  if (
    c.renewals &&
    Object.entries(c.renewals).some(
      ([id, n]) => !presets.some((p) => p.id === id) || !Number.isInteger(n) || n < 1 || n > 36,
    )
  )
    throw Error('Ungültige Verlängerungsdauer.');
  const comparisons = c.referencePrices ?? {};
  if (
    typeof comparisons !== 'object' ||
    Array.isArray(comparisons) ||
    Object.entries(comparisons).some(
      ([id, value]) =>
        !Object.hasOwn(fixed, id) ||
        !Number.isSafeInteger(value) ||
        value <= fixed[id] ||
        value > 10000000,
    )
  ) {
    throw Error(
      'Der Vergleichspreis muss höher als der Festpreis sein und darf höchstens 100.000 € betragen.',
    );
  }
  const amounts = [
    c.baseCents,
    c.extraEmployeeCents,
    ...addonIds.map((id) => c.addons?.[id]?.unitCents),
  ];
  if (amounts.some((n) => !Number.isSafeInteger(n) || n < 0 || n > 10000000))
    throw Error('Bitte gültige Preise in Cent verwenden.');
  if (c.baseCents < 1) throw Error('Die Basis benötigt einen Preis.');
  for (const id of addonIds)
    if (c.addons[id].basis !== (id === 'rechnungen' ? 'company' : 'employee'))
      throw Error('Die Preisgrundlage darf nicht geändert werden.');
  return c;
}
export function quoteNet(catalog, employees, selection) {
  validateCatalog(catalog);
  if (!Number.isSafeInteger(employees) || employees < 0 || employees > 1000000)
    throw Error('Bitte eine gültige Mitarbeiterzahl eingeben.');
  const selected = normalizeAddons(selection),
    extra = Math.max(0, employees - catalog.includedEmployees);
  const preset = presets.find(
    (p) => p.addons.length === selected.length && p.addons.every((id) => selected.includes(id)),
  );
  const fixed = preset && catalog.fixedPrices?.[preset.id];
  if (fixed)
    return {
      employees,
      selected,
      packageId: preset.id,
      pricingModel: 'fixed',
      totalCents: fixed,
      lines: [
        {
          code: 'fixed_' + preset.id,
          name: preset.name + ' · Festpreis',
          quantity: 1,
          unitCents: fixed,
          totalCents: fixed,
        },
      ],
    };
  const lines = [
    {
      code: 'base',
      name: 'Basis · Personal und Projekte',
      quantity: 1,
      unitCents: catalog.baseCents,
      totalCents: catalog.baseCents,
    },
  ];
  if (extra)
    lines.push({
      code: 'extra_employee',
      name: 'Weitere aktive Mitarbeiter',
      quantity: extra,
      unitCents: catalog.extraEmployeeCents,
      totalCents: extra * catalog.extraEmployeeCents,
    });
  for (const code of selected) {
    const a = catalog.addons[code],
      quantity = a.basis === 'company' ? 1 : employees;
    lines.push({
      code,
      name: a.name,
      quantity,
      unitCents: a.unitCents,
      totalCents: quantity * a.unitCents,
    });
  }
  const totalCents = lines.reduce((n, l) => n + l.totalCents, 0);
  if (!Number.isSafeInteger(totalCents) || totalCents > 1000000000000)
    throw Error('Der berechnete Preis ist zu groß.');
  return {
    employees,
    selected,
    lines,
    totalCents,
    packageId: preset?.id ?? 'custom',
    pricingModel: 'employee',
  };
}
export function billingMoney(cents) {
  if (!Number.isSafeInteger(cents)) return 'Noch offen';
  const n = BigInt(cents),
    a = n < 0n ? -n : n;
  return (
    (n < 0n ? '-' : '') +
    (a / 100n).toLocaleString('de-DE') +
    ',' +
    (a % 100n).toString().padStart(2, '0') +
    ' €'
  );
}
export function presetName(selection) {
  const a = normalizeAddons(selection);
  return presets.find((p) => normalizeAddons(p.addons).join() === a.join())?.name ?? 'Individuell';
}
export function selectionChange(current, next) {
  const a = normalizeAddons(current),
    b = normalizeAddons(next);
  return {
    added: b.filter((id) => !a.includes(id)),
    removed: a.filter((id) => !b.includes(id)),
    immediate: normalizeAddons([...new Set([...a, ...b])]),
    next: b,
  };
}
export function billableModule(path) {
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const p = decoded.toLowerCase().replace(/^\/v1/, '');
  const company =
    /^\/company\/companies\/([0-9a-f-]+)\/(staff|projects|time|work-schedule|absences|documents|finance)(?:\/|$)/i.exec(
      p,
    );
  const keys = {
    staff: 'personal',
    projects: 'projekte',
    time: 'zeiten',
    'work-schedule': 'arbeitsplan',
    absences: 'abwesenheiten',
    documents: 'dokumente',
    finance: 'rechnungen',
    payroll: 'rechnungen',
  };
  if (company) return { company: company[1], module: keys[company[2]] };
  const mobile = /^\/mobile\/(time|work-schedule|absences|documents|payroll)(?:\/|$)/.exec(p);
  return mobile ? { mobile: true, module: keys[mobile[1]] } : null;
}
