import { lazy, type ComponentType } from 'react';
import { modules, type ModuleId } from '../../../../packages/module-catalog/catalog';

const screens: Record<ModuleId, ComponentType> = {
  personal: lazy(() => import('./staff/Screen')),
  zeiten: lazy(() => import('./time/Screen')),
  arbeitsplan: lazy(() => import('./work-schedule/Screen')),
  abwesenheiten: lazy(() => import('./absences/Screen')),
  projekte: lazy(() => import('./projects/Screen')),
  rechnungen: lazy(() => import('./invoices/Screen')),
  dokumente: lazy(() => import('./documents/Screen')),
  chat: lazy(() => import('./chat/Screen')),
};

export const companyFeatures = modules.map((module) => ({
  ...module,
  Component: screens[module.id],
}));
