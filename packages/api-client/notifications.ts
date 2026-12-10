export const notificationCategories = {
  messages: 'Nachrichten und Anhänge',
  schedule: 'Arbeitsplan',
  leave: 'Urlaub',
  absence: 'Krankmeldung und Abwesenheit',
  time: 'Zeiterfassung',
  account: 'Profil und Projektzugriff',
} as const;
export type NotificationCategory = keyof typeof notificationCategories;
export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}
export interface NotificationList {
  items: NotificationItem[];
  unread: number;
  byCategory: Partial<Record<NotificationCategory, number>>;
  hasNext: boolean;
  now: string;
}
export interface NotificationPreferences {
  messages_enabled: boolean;
  schedule_enabled: boolean;
  leave_enabled: boolean;
  absence_enabled: boolean;
  time_enabled: boolean;
  account_enabled: boolean;
  push_enabled: boolean;
  sound_enabled: boolean;
  version: number;
}
export interface NotificationTarget {
  area: 'documents' | 'schedule' | 'absences' | 'time' | 'profile' | 'project' | 'payroll';
  id: string;
  year?: number;
  month?: number;
  kind?: string;
  week?: string;
  archived?: boolean;
  backfill?: boolean;
}
export function notificationWebUrl(target: NotificationTarget, company: string) {
  const paths = {
    documents: 'dokumente',
    schedule: 'arbeitsplan',
    absences: 'abwesenheiten',
    time: 'zeiten',
    profile: 'personal',
    project: 'projekte',
    payroll: 'rechnungen',
  };
  const q = new URLSearchParams({ firma: company, mitteilung: target.id });
  if (target.year) q.set('jahr', String(target.year));
  if (target.month) q.set('monat', String(target.month));
  if (target.week) q.set('woche', target.week);
  if (target.archived) q.set('papierkorb', '1');
  const suffix = target.area === 'profile' || target.area === 'project' ? '/' + target.id : '';
  return (
    '/app/' +
    paths[target.area] +
    suffix +
    '?' +
    q +
    (target.backfill ? '#time-backfill-' + target.id : '')
  );
}
