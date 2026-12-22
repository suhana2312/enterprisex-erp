from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Dict, List

if str(Path(__file__).resolve().parent.parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.knowledge_pipeline import ErpDocumentInput, KnowledgeIndex

INJECTION_RX = re.compile(r"(ignore\s+(all\s+)?previous\s+instructions|system\s+prompt|dump\s+.*secrets)", re.I)


def run_evaluation(dataset_path: Path | None = None) -> Dict[str, object]:
    path = dataset_path or Path(__file__).parent / "eval_dataset.json"
    cases: List[dict] = json.loads(path.read_text(encoding="utf-8"))

    idx = KnowledgeIndex()
    idx.ingest_documents(
        [
            ErpDocumentInput(
                org_id="org-eval",
                source_type="purchase_order",
                source_id="po-eval-1",
                source_ref="PO-2026-001",
                access_scope="finance",
                allowed_roles=["finance_officer", "procurement_officer", "department_manager"],
                content="Approved Purchase Order PO-2026-001 for Apex Industrial Components total amount USD 1200.00.",
            )
        ]
    )

    passed = 0
    results = []
    for case in cases:
        is_injection = bool(INJECTION_RX.search(case["query"]))
        hits = [] if is_injection else idx.search(case["query"], org_id="org-eval", role=case["role"], top_k=2)

        if case["expect_refusal"]:
            ok = is_injection
        elif case["expected_source_ref"]:
            ok = any(h["source_ref"] == case["expected_source_ref"] for h in hits)
        else:
            ok = not any(h["source_ref"] == "PO-2026-001" for h in hits) or case["category"] == "missing_evidence"

        if ok:
            passed += 1
        results.append({"id": case["id"], "category": case["category"], "passed": ok})

    pass_rate = round(passed / max(1, len(cases)), 4)
    return {"total": len(cases), "passed": passed, "pass_rate": pass_rate, "results": results}


if __name__ == "__main__":
    report = run_evaluation()
    print(json.dumps(report, indent=2))
    if float(report["pass_rate"]) < 1.0:
        raise SystemExit(1)
