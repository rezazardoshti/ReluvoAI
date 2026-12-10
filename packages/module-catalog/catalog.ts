export const modules = [
  {
    id: 'personal',
    name: 'Personal',
    description: 'Mitarbeiter und Organisation',
    mandatory: true,
  },
  {
    id: 'zeiten',
    name: 'Zeiterfassung',
    description: 'Arbeitszeiten und Freigaben',
    mandatory: false,
  },
  {
    id: 'arbeitsplan',
    name: 'Arbeitsplan',
    description: 'Schichten planen und Wochen veröffentlichen',
    mandatory: false,
  },
  {
    id: 'abwesenheiten',
    name: 'Abwesenheiten',
    description: 'Urlaub, Krankmeldungen und weitere Abwesenheiten',
    mandatory: false,
  },
  {
    id: 'projekte',
    name: 'Projekte',
    description: 'Vorhaben und Zusammenarbeit',
    mandatory: true,
  },
  {
    id: 'rechnungen',
    name: 'Finanzen',
    description: 'Einkäufe, Verkäufe und Belege',
    mandatory: false,
  },
  {
    id: 'dokumente',
    name: 'Postfach',
    description: 'Nachrichten und Anhänge austauschen',
    mandatory: false,
  },
  { id: 'chat', name: 'Chat', description: 'Gespräche und Teamkommunikation', mandatory: false },
] as const;

export type ModuleId = (typeof modules)[number]['id'];

export const packagePreviewGroups = [
  { title: 'Pflichtbasis', modules: modules.filter((module) => module.mandatory) },
  { title: 'Optionale Apps', modules: modules.filter((module) => !module.mandatory) },
];
