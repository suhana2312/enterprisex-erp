-- =============================================================================
-- EnterpriseX ERP - Migration 002: AI-Ready Data Model (pgvector & Audit)
-- Covers: Tenant- & role-aware chunk metadata, embedding version, access scope,
--         retention fields, AI request logs (no secrets/PII), agent checkpoints
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE ai_document_chunks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_type VARCHAR(64) NOT NULL,       -- e.g., 'purchase_order', 'invoice', 'policy'
    source_id UUID NOT NULL,
    source_ref VARCHAR(255) NOT NULL,       -- human-readable ref e.g. 'PO-2026-0001'
    access_scope VARCHAR(64) NOT NULL,      -- e.g., 'finance', 'procurement', 'warehouse', 'executive'
    allowed_roles TEXT[] NOT NULL,          -- explicit RBAC allowlist
    branch_id UUID REFERENCES branches(id),
    content TEXT NOT NULL,
    content_hash VARCHAR(64) NOT NULL,      -- SHA-256 for deduplication & re-indexing
    embedding_version VARCHAR(64) NOT NULL,
    embedding vector(16),                   -- 16-dim deterministic / configurable vector
    retention_until TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, source_type, source_id, content_hash)
);

CREATE INDEX idx_ai_chunks_org_scope ON ai_document_chunks(org_id, access_scope) WHERE deleted_at IS NULL;

CREATE TABLE ai_request_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id),
    correlation_id VARCHAR(128) NOT NULL,
    workflow_name VARCHAR(128) NOT NULL,
    prompt_version VARCHAR(64) NOT NULL,
    provider VARCHAR(64) NOT NULL,
    model VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL,            -- 'SUCCESS', 'FALLBACK', 'REJECTED', 'ERROR'
    latency_ms INT NOT NULL DEFAULT 0,
    input_tokens INT NOT NULL DEFAULT 0,
    output_tokens INT NOT NULL DEFAULT 0,
    estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_ai_logs_corr ON ai_request_logs(correlation_id);

CREATE TABLE ai_agent_checkpoints (
    thread_id VARCHAR(128) PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id),
    current_node VARCHAR(64) NOT NULL,
    state_json JSONB NOT NULL,
    pending_approval BOOLEAN NOT NULL DEFAULT FALSE,
    approved_by UUID REFERENCES users(id),
    idempotency_key VARCHAR(128),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
