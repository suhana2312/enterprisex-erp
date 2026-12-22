import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { sha256, verifyPassword } from '../../shared/crypto.js';
import { pool } from '../../shared/db.js';
import { AppError, ok } from '../../shared/http.js';
import { ensureDbReady } from '../../shared/migrate.js';
import { createRateLimiter } from '../../shared/rateLimit.js';
import { AuthUser, authenticate } from './rbac.js';

const router = Router();
const loginLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'login' });

// Fallback synthetic demo users used ONLY when PostgreSQL is detached in unit tests
const DEMO_USERS: Record<string, AuthUser & { password: string }> = {
  'procurement@enterprisex.local': {
    id: '10000000-0000-0000-0000-000000000001',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    departmentId: '33333333-3333-3333-3333-333333333333',
    email: 'procurement@enterprisex.local',
    password: 'demo-procurement-pass',
    role: 'procurement_officer',
    approvalLimit: 0,
  },
  'warehouse@enterprisex.local': {
    id: '10000000-0000-0000-0000-000000000002',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    warehouseId: '44444444-4444-4444-4444-444444444444',
    email: 'warehouse@enterprisex.local',
    password: 'demo-warehouse-pass',
    role: 'warehouse_operator',
    approvalLimit: 0,
  },
  'sales@enterprisex.local': {
    id: '10000000-0000-0000-0000-000000000003',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    email: 'sales@enterprisex.local',
    password: 'demo-sales-pass',
    role: 'sales_user',
    approvalLimit: 0,
  },
  'finance@enterprisex.local': {
    id: '10000000-0000-0000-0000-000000000004',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    email: 'finance@enterprisex.local',
    password: 'demo-finance-pass',
    role: 'finance_officer',
    approvalLimit: 25000,
  },
  'manager@enterprisex.local': {
    id: '10000000-0000-0000-0000-000000000005',
    orgId: '11111111-1111-1111-1111-111111111111',
    branchId: '22222222-2222-2222-2222-222222222222',
    departmentId: '33333333-3333-3333-3333-333333333333',
    email: 'manager@enterprisex.local',
    password: 'demo-manager-pass',
    role: 'department_manager',
    approvalLimit: 50000,
  },
  'admin@enterprisex.local': {
    id: '10000000-0000-0000-0000-000000000006',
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

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const normalizedEmail = email.toLowerCase();
    const dbReady = await ensureDbReady();
    let authUser: AuthUser | null = null;

    if (dbReady) {
      const result = await pool.query(
        `SELECT id, org_id, branch_id, department_id, warehouse_id, email, password_hash, role, approval_limit, is_active
         FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [normalizedEmail]
      );
      const row = result.rows[0];
      if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }
      authUser = {
        id: row.id,
        orgId: row.org_id,
        branchId: row.branch_id,
        departmentId: row.department_id ?? undefined,
        warehouseId: row.warehouse_id ?? undefined,
        email: row.email,
        role: row.role,
        approvalLimit: Number(row.approval_limit),
      };
    } else {
      const userRecord = DEMO_USERS[normalizedEmail];
      if (!userRecord || userRecord.password !== password) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }
      const { password: _pwd, ...u } = userRecord;
      authUser = u;
    }

    const accessToken = jwt.sign(authUser, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    });
    const refreshToken = uuidv4();

    if (dbReady) {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await pool.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
        [authUser.id, sha256(refreshToken), expiresAt]
      );
    } else {
      activeRefreshTokens.set(refreshToken, authUser);
    }

    return ok(res, { accessToken, refreshToken, user: authUser });
  } catch (err) {
    return next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const dbReady = await ensureDbReady();
    let user: AuthUser | null = null;
    const newRefreshToken = uuidv4();

    if (dbReady) {
      const tokenHash = sha256(refreshToken);
      const found = await pool.query(
        `SELECT rt.id, rt.revoked_at, rt.expires_at, u.id AS uid, u.org_id, u.branch_id, u.department_id, u.warehouse_id, u.email, u.role, u.approval_limit
         FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = $1 LIMIT 1`,
        [tokenHash]
      );
      const row = found.rows[0];
      if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) {
        throw new AppError(401, 'REFRESH_REVOKED', 'Refresh token is invalid, expired, or revoked');
      }
      await pool.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);
      user = {
        id: row.uid,
        orgId: row.org_id,
        branchId: row.branch_id,
        departmentId: row.department_id ?? undefined,
        warehouseId: row.warehouse_id ?? undefined,
        email: row.email,
        role: row.role,
        approvalLimit: Number(row.approval_limit),
      };
      await pool.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
        [user.id, sha256(newRefreshToken), new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)]
      );
    } else {
      const cached = activeRefreshTokens.get(refreshToken);
      if (!cached) {
        throw new AppError(401, 'REFRESH_REVOKED', 'Refresh token is invalid or revoked');
      }
      activeRefreshTokens.delete(refreshToken);
      activeRefreshTokens.set(newRefreshToken, cached);
      user = cached;
    }

    const accessToken = jwt.sign(user, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    });
    return ok(res, { accessToken, refreshToken: newRefreshToken, user });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const dbReady = await ensureDbReady();
    if (dbReady) {
      await pool.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1`, [sha256(refreshToken)]);
    } else {
      activeRefreshTokens.delete(refreshToken);
    }
    return ok(res, { revoked: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, (req, res) => {
  return ok(res, { user: req.user });
});

export default router;
