import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/http.js';

export type ErpRole =
  | 'procurement_officer'
  | 'warehouse_operator'
  | 'sales_user'
  | 'finance_officer'
  | 'department_manager'
  | 'erp_admin';

export type ErpModule =
  | 'procurement'
  | 'inventory'
  | 'sales'
  | 'finance'
  | 'approvals'
  | 'reporting'
  | 'audit'
  | 'ai';

export interface AuthUser {
  id: string;
  orgId: string;
  branchId: string;
  departmentId?: string;
  warehouseId?: string;
  email: string;
  role: ErpRole;
  approvalLimit: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const ROLE_MODULE_MATRIX: Record<ErpRole, ErpModule[]> = {
  procurement_officer: ['procurement', 'approvals', 'reporting', 'ai'],
  warehouse_operator: ['inventory', 'procurement', 'sales', 'ai'],
  sales_user: ['sales', 'inventory', 'reporting', 'ai'],
  finance_officer: ['finance', 'approvals', 'reporting', 'audit', 'ai'],
  department_manager: ['procurement', 'sales', 'finance', 'approvals', 'reporting', 'audit', 'ai'],
  erp_admin: ['procurement', 'inventory', 'sales', 'finance', 'approvals', 'reporting', 'audit', 'ai'],
};

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Missing or invalid authorization header'));
  }
  const token = header.slice(7);
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthUser;
    req.user = payload;
    return next();
  } catch {
    return next(new AppError(401, 'TOKEN_INVALID', 'Access token is invalid or expired'));
  }
}

export function requireModule(moduleName: ErpModule) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }
    const allowed = ROLE_MODULE_MATRIX[req.user.role] ?? [];
    if (!allowed.includes(moduleName)) {
      return next(new AppError(403, 'FORBIDDEN_MODULE', `Role ${req.user.role} cannot access ${moduleName}`));
    }
    return next();
  };
}

export function requireScope(opts: { branchId?: string; warehouseId?: string; orgId?: string }) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const u = req.user;
    if (!u) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    if (u.role === 'erp_admin') return next();
    if (opts.orgId && u.orgId !== opts.orgId) {
      return next(new AppError(403, 'FORBIDDEN_TENANT', 'Cross-tenant access is denied'));
    }
    if (opts.branchId && u.branchId !== opts.branchId) {
      return next(new AppError(403, 'FORBIDDEN_BRANCH', 'Branch-level access denied'));
    }
    if (opts.warehouseId && u.warehouseId && u.warehouseId !== opts.warehouseId) {
      return next(new AppError(403, 'FORBIDDEN_WAREHOUSE', 'Warehouse-level access denied'));
    }
    return next();
  };
}

export function checkApprovalLimit(user: AuthUser, amount: number): boolean {
  if (user.role === 'erp_admin') return true;
  if (user.role !== 'department_manager' && user.role !== 'finance_officer') return false;
  return amount <= user.approvalLimit;
}
