# Assessment 14 – Production Deployment, Backups & AI Observability

## 1. Network & Security Topology
- **Public tier**: TLS reverse proxy (Nginx/Caddy) terminates HTTPS (`443`) and forwards only to `web:3000` and `backend:4000` on `erp-public`.
- **Private tier (`erp-internal`, `internal: true`)**: `postgres`, `redis`, and `python-ai` are unreachable from the public internet.
- **Secrets**: Injected via environment variables or secret manager; never baked into Docker images or committed to Git.

## 2. Controlled Migrations & Backups
```bash
# Backup PostgreSQL
docker compose exec -T postgres pg_dump -U enterprisex_app enterprisex > backup_$(date +%F).sql

# Restore Verification
docker compose exec -T postgres psql -U enterprisex_app -d enterprisex < backup_2026-12-22.sql
```

## 3. AI Observability & Safe Rollback
- Metrics exposed at `python-ai:8000/metrics`: `requests_total`, `ai_queries_total`, `ai_fallbacks_total`, `ai_blocked_total`, `total_latency_ms`.
- **Emergency Disable**: Set `AI_ENABLED=false` and reload `backend`/`python-ai` — core ERP workflows remain 100% operational.
- **Prompt Rollback**: Update `AI_PROMPT_VERSION=v1.1.0` per `services/python-ai/app/prompts/registry.json`.
