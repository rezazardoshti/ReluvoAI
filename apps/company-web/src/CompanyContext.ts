import { createContext, useContext, type ReactNode } from 'react';
import { companyApi } from './company-api';
export const ProjectFinanceAccess = createContext(false);
export const CompanyContext = createContext('');
export function useCompanyId() {
  const id = useContext(CompanyContext);
  if (!id) throw new Error('Firmenkontext fehlt.');
  return id;
}
export function companyAppUrl(path: string, companyId: string) {
  return companyId ? path + '?' + new URLSearchParams({ firma: companyId }) : path;
}

export const CompanyManagementContext = createContext<{
  request: typeof companyApi;
  root: string;
  renderArchived: (id: string) => ReactNode;
} | null>(null);

export const useCompanyManagement = () => useContext(CompanyManagementContext);
export const useManagementApi = () => useCompanyManagement()?.request ?? companyApi;
