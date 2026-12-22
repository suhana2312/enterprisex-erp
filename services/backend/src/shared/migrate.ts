import fs from 'node:fs';
import path from 'node:path';
import { PoolClient } from 'pg';
import { hashPassword } from './crypto.js';
import { pool } from './db.js';

let migrationPromise: Promise<boolean> | null = null;

const SEED_USERS = [
  { id: '10000000-0000-0000-0000-000000000001', email: 'procurement@enterprisex.local', pass: 'demo-procurement-pass', name: 'Alex Procurement', role: 'procurement_officer', limit: 0, dept: '33333333-3333-3333-3333-333333333333', wh: null },
  { id: '10000000-0000-0000-0000-000000000002', email: 'warehouse@enterprisex.local', pass: 'demo-warehouse-pass', name: 'Sam Warehouse', role: 'warehouse_operator', limit: 0, dept: null, wh: '44444444-4444-4444-4444-444444444444' },
  { id: '10000000-0000-0000-0000-000000000003', email: 'sales@enterprisex.local', pass: 'demo-sales-pass', name: 'Jordan Sales', role: 'sales_user', limit: 0, dept: null, wh: null },
  { id: '10000000-0000-0000-0000-000000000004', email: 'finance@enterprisex.local', pass: 'demo-finance-pass', name: 'Taylor Finance', role: 'finance_officer', limit: 25000, dept: null, wh: null },
  { id: '10000000-0000-0000-0000-000000000005', email: 'manager@enterprisex.local', pass: 'demo-manager-pass', name: 'Morgan Manager', role: 'department_manager', limit: 50000, dept: '33333333-3333-3333-3333-333333333333', wh: null },
  { id: '10000000-0000-0000-0000-000000000006', email: 'admin@enterprisex.local', pass: 'demo-admin-pass', name: 'Casey Admin', role: 'erp_admin', limit: 1000000, dept: null, wh: null },
];

async function runMigrationsAndSeed(client: PoolClient): Promise<void> {
  const migrationsDir = path.resolve(process.cwd(), '../../database/migrations');
  const seedsDir = path.resolve(process.cwd(), '../../database/seeds');

  // Check if core tables already exist
  const check = await client.query(`SELECT to_regclass('public.organizations') AS tbl`);
  if (!check.rows[0]?.tbl && fs.existsSync(migrationsDir)) {
    const sql1 = fs.readFileSync(path.join(migrationsDir, '001_core_erp_schema.sql'), 'utf-8');
    await client.query(sql1);

    // Try pgvector migration; fall back to DOUBLE PRECISION[] if pgvector extension is unavailable on host
    const sql2 = fs.readFileSync(path.join(migrationsDir, '002_ai_pgvector_schema.sql'), 'utf-8');
    try {
      await client.query('SAVEPOINT pgvec_sp');
      await client.query(sql2);
      await client.query('RELEASE SAVEPOINT pgvec_sp');
    } catch {
      await client.query('ROLLBACK TO SAVEPOINT pgvec_sp');
      const fallbackSql2 = sql2
        .replace('CREATE EXTENSION IF NOT EXISTS vector;', '')
        .replace('embedding vector(16)', 'embedding DOUBLE PRECISION[]');
      await client.query(fallbackSql2);
    }

    const sql3Path = path.join(migrationsDir, '003_erp_extensions.sql');
    if (fs.existsSync(sql3Path)) {
      await client.query(fs.readFileSync(sql3Path, 'utf-8'));
    }
  }

  // Seed organizations, COA, periods, vendors, items
  if (fs.existsSync(seedsDir)) {
    const seedSql = fs.readFileSync(path.join(seedsDir, '001_seed_data.sql'), 'utf-8');
    await client.query(seedSql);
  }

  // Seed the 6 synthetic ERP users with scrypt password hashes
  const orgId = '11111111-1111-1111-1111-111111111111';
  const branchId = '22222222-2222-2222-2222-222222222222';
  for (const u of SEED_USERS) {
    await client.query(
      `INSERT INTO users (id, org_id, branch_id, department_id, warehouse_id, email, password_hash, full_name, role, approval_limit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::user_role, $10)
       ON CONFLICT (email) DO NOTHING`,
      [u.id, orgId, branchId, u.dept, u.wh, u.email, hashPassword(u.pass), u.name, u.role, u.limit]
    );
  }
}

export async function ensureDbReady(): Promise<boolean> {
  if (process.env.NODE_ENV === 'test' && !process.env.USE_PG_IN_TESTS) {
    return false;
  }
  if (!migrationPromise) {
    migrationPromise = (async () => {
      try {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await runMigrationsAndSeed(client);
          await client.query('COMMIT');
          return true;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      } catch {
        return false;
      }
    })();
  }
  return migrationPromise;
}
