-- =============================================================================
-- EnterpriseX ERP - Synthetic Seed Data (Assessment 03 / 13)
-- Safe synthetic data only; zero real credentials or PII.
-- =============================================================================

INSERT INTO organizations (id, code, name, base_currency)
VALUES ('11111111-1111-1111-1111-111111111111', 'ENTX', 'EnterpriseX Demo Corp', 'USD')
ON CONFLICT DO NOTHING;

INSERT INTO branches (id, org_id, code, name)
VALUES ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'HQ-US', 'Headquarters North America')
ON CONFLICT DO NOTHING;

INSERT INTO departments (id, org_id, branch_id, code, name)
VALUES ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'OPS', 'Operations & Supply Chain')
ON CONFLICT DO NOTHING;

INSERT INTO warehouses (id, org_id, branch_id, code, name)
VALUES ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'WH-MAIN', 'Main Distribution Center')
ON CONFLICT DO NOTHING;

-- Chart of Accounts
INSERT INTO chart_of_accounts (org_id, code, name, type) VALUES
('11111111-1111-1111-1111-111111111111', '1000', 'Cash and Bank', 'ASSET'),
('11111111-1111-1111-1111-111111111111', '1200', 'Accounts Receivable', 'ASSET'),
('11111111-1111-1111-1111-111111111111', '1400', 'Inventory Asset', 'ASSET'),
('11111111-1111-1111-1111-111111111111', '2000', 'Accounts Payable', 'LIABILITY'),
('11111111-1111-1111-1111-111111111111', '2100', 'Goods Received Not Invoiced (GRNI)', 'LIABILITY'),
('11111111-1111-1111-1111-111111111111', '4000', 'Sales Revenue', 'REVENUE'),
('11111111-1111-1111-1111-111111111111', '5000', 'Cost of Goods Sold', 'EXPENSE')
ON CONFLICT DO NOTHING;

-- Financial Period
INSERT INTO financial_periods (org_id, period_code, start_date, end_date, status)
VALUES ('11111111-1111-1111-1111-111111111111', '2026-12', '2026-12-01', '2026-12-31', 'OPEN')
ON CONFLICT DO NOTHING;

-- Synthetic Vendors
INSERT INTO vendors (org_id, code, name, email, tax_id, payment_terms_days) VALUES
('11111111-1111-1111-1111-111111111111', 'VND-001', 'Apex Industrial Components', 'ap@apex-sandbox.invalid', 'TAX-9001', 30),
('11111111-1111-1111-1111-111111111111', 'VND-002', 'Nordic Logistics Hardware', 'billing@nordic-sandbox.invalid', 'TAX-9002', 45)
ON CONFLICT DO NOTHING;

-- Synthetic Items
INSERT INTO items (org_id, sku, name, unit_of_measure, standard_cost, unit_price) VALUES
('11111111-1111-1111-1111-111111111111', 'SKU-1001', 'Precision Servo Actuator', 'EA', 120.0000, 195.0000),
('11111111-1111-1111-1111-111111111111', 'SKU-1002', 'Industrial Sensor Module', 'EA', 45.0000, 89.0000)
ON CONFLICT DO NOTHING;
