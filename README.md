# EnterpriseX — Integrated Finance, Procurement, Inventory & Sales ERP

**Project 08 | Technical Skills Evaluation Cohort**

## Live Public URLs
- **Web Application (Vercel):** https://enterprisex-erp-neon.vercel.app
- **Core Business API (Render):** https://enterprisex-backend-tma6.onrender.com (Readiness: https://enterprisex-backend-tma6.onrender.com/ready)
- **Python Finance & AI Service (Render):** https://enterprisex-python-ai.onrender.com (Docs: https://enterprisex-python-ai.onrender.com/docs)

**Default Demo Login:** `manager@enterprisex.local` / `demo-manager-pass`

EnterpriseX is a modular, full-stack ERP connecting purchasing, vendor management, goods receipt, stock ledger valuation, sales orders, invoicing, finance, reporting, and bounded AI/agentic workflows.

## Architecture Overview
- **Frontend (`apps/web`)**: Next.js App Router, TypeScript, Tailwind CSS, TanStack Query, Zod, permission-aware dashboards, and grounded AI Assistant panel.
- **Core Business API (`services/backend`)**: Node.js, Express, TypeScript, JWT + refresh/revocation, org/branch/warehouse/module RBAC & approval limits, transactional Purchase-to-Pay (`execute-p2p`) with compensating rollback, integrations, and AI/MCP gateway.
- **Python Finance, Reporting & AI Service (`services/python-ai`)**: Python 3.12, FastAPI, Pydantic, journal validation, tax calculation, reconciliation, consolidated analytics, tenant/role-aware `pgvector` knowledge pipeline, stateful HITL agentic workflow, and golden-dataset evaluation harness.
- **Database (`database/`)**: PostgreSQL 16 + `pgvector` migrations (`001_core_erp_schema.sql`, `002_ai_pgvector_schema.sql`) and synthetic seed data (`001_seed_data.sql`).
- **DevOps & Governance**: `docker-compose.yml`, non-root Dockerfiles, `.github/CODEOWNERS`, `.github/workflows/ci.yml`, OpenAPI (`docs/openapi.yaml`), Postman collection, Mermaid diagrams, and Assessment 14/15 runbooks.

## 15 Assessments Coverage Matrix
| Assessment | Module / Artifact | Location |
|---|---|---|
| 01 – Frontend Architecture + AI UX | Next.js dashboards & AI Assistant | `apps/web/` |
| 02 – Backend Architecture + LLM API | Express modular APIs & AI gateway | `services/backend/src/` |
| 03 – Database Design + pgvector | PostgreSQL + pgvector migrations & seeds | `database/migrations/` |
| 04 – ERP Authorization + AI Security | RBAC, approval limits, injection defense | `services/backend/src/modules/auth/` |
| 05 – Python Finance + AI Data Pipeline | Journal/tax/reconciliation & RAG pipeline | `services/python-ai/app/` |
| 06 – FastAPI Reporting + AI Service | Consolidated analytics & FastAPI service | `services/python-ai/app/main.py` |
| 07 – Cross-Module Workflow + Agent | P2P compensation & HITL stateful agent | `p2p-engine.ts`, `agentic_workflow.py` |
| 08 – Integrations + MCP Tools | Email/storage/vendor mock & MCP registry | `integrations.service.ts`, `ai-gateway.routes.ts` |
| 09 – Docker Infrastructure | Compose, healthchecks, private networks | `docker-compose.yml` |
| 10 – Git & Domain Governance | CODEOWNERS & versioned prompt registry | `.github/CODEOWNERS`, `prompts/registry.json` |
| 11 – CI/CD + AI Quality Gates | GitHub Actions + eval gate | `.github/workflows/ci.yml` |
| 12 – E2E Testing + Eval Harness | Playwright, Vitest, pytest, eval harness | `tests/e2e/`, `eval_harness.py` |
| 13 – API Documentation | OpenAPI 3.1, Postman, Mermaid diagrams | `docs/` |
| 14 – Deployment & AI Observability | Private tier, backups, `/metrics`, rollback | `docs/assessments/ASSESSMENT_14_DEPLOYMENT.md` |
| 15 – Incident Simulation | P2P rollback, idempotency & AI runbook | `docs/assessments/ASSESSMENT_15_INCIDENT_RUNBOOK.md` |

## Local Setup & Verification
1. **Copy environment template**: `cp .env.example .env`
2. **Run Python FastAPI tests & AI evaluation harness**:
   ```bash
   cd services/python-ai
   python -m venv .venv
   # Windows: .venv\Scripts\activate  |  Linux/macOS: source .venv/bin/activate
   pip install -r requirements.txt
   pytest -v
   python app/eval_harness.py
   ```
3. **Run Node.js Backend & Frontend** (requires Node.js 20+):
   ```bash
   cd services/backend && npm ci && npm test
   cd ../../apps/web && npm ci && npm test
   ```
4. **Run Full Stack via Docker Compose** (requires Docker):
   ```bash
   docker compose up --build
   ```

## Known Limitations & Mocked Boundaries
- Email delivery, vendor credit API, and default LLM provider (`AI_PROVIDER=mock`) are deterministic sandboxes for offline/CI reproducibility.
- In-memory store fallback is provided in `services/backend/src/shared/store.ts` so Supertest runs without a live PostgreSQL instance; production deployments connect to PostgreSQL 16 + `pgvector`.
