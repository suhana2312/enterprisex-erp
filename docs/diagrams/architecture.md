# EnterpriseX Architecture, ER & Sequence Diagrams

## 1. System Architecture Diagram
```mermaid
flowchart LR
  User["ERP User Browser"] --> Web["Next.js App Router (:3000)"]
  Web -->|"REST + JWT"| Backend["Express Core API (:4000)"]
  Backend -->|"Transactions"| PG["PostgreSQL 16 + pgvector"]
  Backend -->|"Cache / Jobs"| Redis["Redis 7"]
  Backend -->|"Internal HTTP + Correlation ID"| PyAI["Python FastAPI Service (:8000)"]
  PyAI -->|"Vector Search / Checkpoints"| PG
```

## 2. Core Entity-Relationship Diagram
```mermaid
erDiagram
  ORGANIZATIONS ||--o{ BRANCHES : has
  ORGANIZATIONS ||--o{ USERS : employs
  VENDORS ||--o{ PURCHASE_ORDERS : supplies
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : fulfills
  GOODS_RECEIPTS ||--o{ STOCK_LEDGER : posts
  PURCHASE_ORDERS ||--o{ INVOICES : bills
  INVOICES ||--o{ PAYMENTS : settles
  INVOICES ||--o{ JOURNAL_ENTRIES : posts
  JOURNAL_ENTRIES ||--o{ JOURNAL_LINES : contains
```

## 3. AI & Agentic Request Sequence (with Human-in-the-Loop)
```mermaid
sequenceDiagram
  participant U as User
  participant API as Express AI Gateway
  participant PY as FastAPI Agent Service
  participant DB as PostgreSQL / pgvector
  U->>API: POST /api/v1/ai/assistant (JWT)
  API->>API: Validate Input & Prompt-Injection Check
  API->>PY: Forward with org_id, role, correlation_id
  PY->>DB: Tenant & Role-Filtered Vector Search
  DB-->>PY: Authorized Chunks + source_ref
  PY-->>API: Grounded Answer + Citations (or HITL Checkpoint)
  API-->>U: Response with Source Citations
```
