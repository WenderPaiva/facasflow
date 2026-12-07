import { EnterpriseDatabase, TenantAccount } from '../types/order';

export const DEFAULT_TENANT_ACCOUNTS: TenantAccount[] = [];

export function createEnterpriseSeedDatabase(
  company_id: string = 'tenant_qualifacas'
): EnterpriseDatabase {
  return {
    version: 6,
    company_id,
    companies: [],
    orders: [],
    deliveries: [],
    returns: [],
    stock: [],
    notas: [],
    noteSequence: 0,
    expenses: [],
    serviceProviders: [],
    payrollEmployees: [],
    investments: [],
    employees: [],
  };
}
