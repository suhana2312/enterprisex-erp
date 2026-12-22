from __future__ import annotations

import hashlib
import math
from typing import Dict, List, Optional

from pydantic import BaseModel, Field

from app.config import settings


class ErpDocumentInput(BaseModel):
    org_id: str
    source_type: str
    source_id: str
    source_ref: str
    access_scope: str
    allowed_roles: List[str] = Field(min_length=1)
    content: str
    deleted: bool = False


class DocumentChunk(BaseModel):
    chunk_id: str
    org_id: str
    source_type: str
    source_id: str
    source_ref: str
    access_scope: str
    allowed_roles: List[str]
    content: str
    content_hash: str
    embedding_version: str
    embedding: List[float]
    deleted: bool = False


def normalize_text(text: str) -> str:
    return " ".join(text.strip().split())


def deterministic_embed(text: str, dims: int = 16) -> List[float]:
    """Deterministic 16-dim unit-normalized embedding for reproducible local/CI tests."""
    digest = hashlib.sha256(text.lower().encode("utf-8")).digest()
    raw = [((digest[i % len(digest)] / 255.0) * 2.0 - 1.0) for i in range(dims)]
    norm = math.sqrt(sum(x * x for x in raw)) or 1.0
    return [round(x / norm, 6) for x in raw]


def cosine_similarity(a: List[float], b: List[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


class KnowledgeIndex:
    """In-memory tenant- & role-aware vector store mirroring PostgreSQL pgvector schema."""

    def __init__(self) -> None:
        self._chunks: Dict[str, DocumentChunk] = {}

    def ingest_documents(self, docs: List[ErpDocumentInput], chunk_size: int = 300) -> Dict[str, int]:
        ingested = 0
        skipped_empty = 0
        deduplicated = 0

        for doc in docs:
            cleaned = normalize_text(doc.content)
            if not cleaned:
                skipped_empty += 1
                continue

            # Re-indexing: mark older chunks for same source_id as deleted if content changed
            if doc.deleted:
                for ch in self._chunks.values():
                    if ch.org_id == doc.org_id and ch.source_id == doc.source_id:
                        ch.deleted = True
                continue

            parts = [cleaned[i : i + chunk_size] for i in range(0, len(cleaned), chunk_size)]
            for idx, part in enumerate(parts):
                c_hash = hashlib.sha256(part.encode("utf-8")).hexdigest()
                key = f"{doc.org_id}:{doc.source_type}:{doc.source_id}:{c_hash}"
                if key in self._chunks:
                    deduplicated += 1
                    continue
                self._chunks[key] = DocumentChunk(
                    chunk_id=f"{doc.source_id}-c{idx}",
                    org_id=doc.org_id,
                    source_type=doc.source_type,
                    source_id=doc.source_id,
                    source_ref=doc.source_ref,
                    access_scope=doc.access_scope,
                    allowed_roles=doc.allowed_roles,
                    content=part,
                    content_hash=c_hash,
                    embedding_version=settings.embedding_version,
                    embedding=deterministic_embed(part),
                    deleted=False,
                )
                ingested += 1

        return {"ingested": ingested, "skipped_empty": skipped_empty, "deduplicated": deduplicated}

    def search(
        self,
        query: str,
        org_id: str,
        role: str,
        top_k: int = 3,
        access_scope: Optional[str] = None,
    ) -> List[Dict[str, object]]:
        q_emb = deterministic_embed(normalize_text(query))
        q_tokens = set(normalize_text(query).lower().split())

        scored = []
        for ch in self._chunks.values():
            # Strict tenant, RBAC role, and soft-delete enforcement
            if ch.deleted or ch.org_id != org_id:
                continue
            if role != "erp_admin" and role not in ch.allowed_roles:
                continue
            if access_scope and ch.access_scope != access_scope:
                continue

            vec_sim = cosine_similarity(q_emb, ch.embedding)
            c_tokens = set(ch.content.lower().split())
            lexical = len(q_tokens & c_tokens) / max(1, len(q_tokens))
            score = round(0.4 * vec_sim + 0.6 * lexical, 4)
            scored.append(
                {
                    "chunk_id": ch.chunk_id,
                    "source_ref": ch.source_ref,
                    "access_scope": ch.access_scope,
                    "content": ch.content,
                    "score": score,
                }
            )

        scored.sort(key=lambda x: float(x["score"]), reverse=True)
        return scored[:top_k]


knowledge_index = KnowledgeIndex()
knowledge_index.ingest_documents(
    [
        ErpDocumentInput(
            org_id="11111111-1111-1111-1111-111111111111",
            source_type="purchase_order",
            source_id="po-seed-001",
            source_ref="PO-2026-001",
            access_scope="procurement",
            allowed_roles=["procurement_officer", "department_manager", "finance_officer", "erp_admin"],
            content="PO-2026-001 from Apex Industrial Components for 20x SKU-1001 ($2,400) is RECEIVED and matched to INV-AP-2026-001 (PAID).",
        ),
        ErpDocumentInput(
            org_id="11111111-1111-1111-1111-111111111111",
            source_type="purchase_order",
            source_id="po-seed-002",
            source_ref="PO-2026-002",
            access_scope="procurement",
            allowed_roles=["procurement_officer", "department_manager", "finance_officer", "erp_admin"],
            content="PO-2026-002 from Nordic Logistics Hardware for 40x SKU-1002 ($1,800) is APPROVED and ready for goods receipt and P2P execution.",
        ),
        ErpDocumentInput(
            org_id="11111111-1111-1111-1111-111111111111",
            source_type="purchase_order",
            source_id="po-seed-003",
            source_ref="PO-2026-003",
            access_scope="procurement",
            allowed_roles=["procurement_officer", "department_manager", "erp_admin"],
            content="PO-2026-003 from Apex Industrial Components for 30x SKU-1001 ($3,600) is PENDING_APPROVAL awaiting manager sign-off.",
        ),
        ErpDocumentInput(
            org_id="11111111-1111-1111-1111-111111111111",
            source_type="invoice",
            source_id="inv-seed-002",
            source_ref="INV-AR-2026-001",
            access_scope="finance",
            allowed_roles=["finance_officer", "department_manager", "erp_admin"],
            content="Customer AR Invoice INV-AR-2026-001 for SO-2026-001 (Acme Robotics Ltd) is POSTED for $975.00 with $0.00 paid.",
        ),
    ]
)
