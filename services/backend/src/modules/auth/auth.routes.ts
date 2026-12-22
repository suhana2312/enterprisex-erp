import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError, ok } from '../../shared/http.js';
import { AuthUser, authenticate } from './rbac.js';

const router = Router();

// Synthetic demo users (no real passwords or PII)
const DEMO_USERS: Record<string, AuthUser & { password: string }> = {
  'procurement@enterprisex.local': {
    id: 'u-proc-01',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    departmentId: '33333333-3333-3333-3333-333333333333',
    email: 'procurement@enterprisex.local',
    password: 'demo-procurement-pass',
    role: 'procurement_officer',
    approvalLimit: 0,
  },
  'warehouse@enterprisex.local': {
    id: 'u-wh-01',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    warehouseId: '44444444-4444-4444-4444-444444444444',
    email: 'warehouse@enterprisex.local',
    password: 'demo-warehouse-pass',
    role: 'warehouse_operator',
    approvalLimit: 0,
  },
  'sales@enterprisex.local': {
    id: 'u-sales-01',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    email: 'sales@enterprisex.local',
    password: 'demo-sales-pass',
    role: 'sales_user',
    approvalLimit: 0,
  },
  'finance@enterprisex.local': {
    id: 'u-fin-01',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    email: 'finance@enterprisex.local',
    password: 'demo-finance-pass',
    role: 'finance_officer',
    approvalLimit: 25000,
  },
  'manager@enterprisex.local': {
    id: 'u-mgr-01',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    departmentId: '33333333-3333-3333-3333-333333333333',
    email: 'manager@enterprisex.local',
    password: 'demo-manager-pass',
    role: 'department_manager',
    approvalLimit: 50000,
  },
  'admin@enterprisex.local': {
    id: 'u-adm-01',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    email: 'admin@enterprisex.local',
    password: 'demo-admin-pass',
    role: 'erp_admin',
    approvalLimit: 1000000,
  },
};

const activeRefreshTokens = new Map<string, AuthUser>();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

router.post('/login', (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const userRecord = DEMO_USERS[email.toLowerCase()];
    if (!userRecord || userRecord.password !== password) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    const { password: _pwd, ...authUser } = userRecord;
    const accessToken = jwt.sign(authUser, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    });
    const refreshToken = uuidv4();
    activeRefreshTokens.set(refreshToken, authUser);

    return ok(res, { accessToken, refreshToken, user: authUser });
  } catch (err) {
    return next(err);
  }
});

router.post('/refresh', (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const user = activeRefreshTokens.get(refreshToken);
    if (!user) {
      throw new AppError(401, 'REFRESH_REVOKED', 'Refresh token is invalid or revoked');
    }
    // Rotate refresh token
    activeRefreshTokens.delete(refreshToken);
    const newRefreshToken = uuidv4();
    activeRefreshTokens.set(newRefreshToken, user);
    const accessToken = jwt.sign(user, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    });
    return ok(res, { accessToken, refreshToken: newRefreshToken });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    activeRefreshTokens.delete(refreshToken);
    return ok(res, { revoked: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, (req, res) => {
  return ok(res, { user: req.user });
});

export default router;
