from __future__ import annotations

import csv
import io
import time
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List

from pydantic import BaseModel, Field, field_validator


class JournalLineInput(BaseModel):
    account_code: str = Field(min_length=1, max_length=32)
    account_name: str = Field(min_length=1, max_length=255)
    debit: Decimal = Field(ge=Decimal("0"))
    credit: Decimal = Field(ge=Decimal("0"))

    @field_validator("credit")
    @classmethod
    def check_not_both_positive(cls, v: Decimal, info) -> Decimal:
        debit = info.data.get("debit", Decimal("0"))
        if debit > 0 and v > 0:
            raise ValueError("A single journal line cannot have both positive debit and credit")
        if debit == 0 and v == 0:
            raise ValueError("A journal line must have either debit > 0 or credit > 0")
        return v


class JournalValidationRequest(BaseModel):
    period_code: str = Field(min_length=4, max_length=16)
    lines: List[JournalLineInput] = Field(min_length=2)


class JournalValidationResult(BaseModel):
    is_valid: bool
    total_debit: Decimal
    total_credit: Decimal
    imbalance: Decimal
    line_count: int


def validate_journal(req: JournalValidationRequest) -> JournalValidationResult:
    total_debit = sum((l.debit for l in req.lines), Decimal("0.00"))
    total_credit = sum((l.credit for l in req.lines), Decimal("0.00"))
    imbalance = (total_debit - total_credit).copy_abs()
    return JournalValidationResult(
        is_valid=imbalance == Decimal("0.00") and total_debit > Decimal("0.00"),
        total_debit=total_debit.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        total_credit=total_credit.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        imbalance=imbalance.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        line_count=len(req.lines),
    )


class TaxCalculationRequest(BaseModel):
    subtotal: Decimal = Field(ge=Decimal("0"))
    tax_rate: Decimal = Field(ge=Decimal("0"), le=Decimal("1"))
    exempt_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))


class TaxCalculationResult(BaseModel):
    taxable_amount: Decimal
    tax_amount: Decimal
    total_amount: Decimal


def calculate_tax(req: TaxCalculationRequest) -> TaxCalculationResult:
    taxable = max(Decimal("0.00"), req.subtotal - req.exempt_amount)
    tax = (taxable * req.tax_rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total = (req.subtotal + tax).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return TaxCalculationResult(
        taxable_amount=taxable.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        tax_amount=tax,
        total_amount=total,
    )


class ReconciliationRecord(BaseModel):
    reference: str
    amount: Decimal


class ReconciliationRequest(BaseModel):
    ledger_records: List[ReconciliationRecord]
    bank_records: List[ReconciliationRecord]


class ReconciliationResult(BaseModel):
    matched_references: List[str]
    missing_in_bank: List[str]
    missing_in_ledger: List[str]
    amount_mismatches: List[Dict[str, str]]
    is_reconciled: bool


def reconcile_records(req: ReconciliationRequest) -> ReconciliationResult:
    ledger_map = {r.reference: r.amount for r in req.ledger_records}
    bank_map = {r.reference: r.amount for r in req.bank_records}

    matched: List[str] = []
    mismatches: List[Dict[str, str]] = []
    missing_in_bank: List[str] = []
    missing_in_ledger: List[str] = []

    for ref, l_amt in sorted(ledger_map.items()):
        if ref not in bank_map:
            missing_in_bank.append(ref)
        elif bank_map[ref] != l_amt:
            mismatches.append({"reference": ref, "ledger": str(l_amt), "bank": str(bank_map[ref])})
        else:
            matched.append(ref)

    for ref in sorted(bank_map.keys()):
        if ref not in ledger_map:
            missing_in_ledger.append(ref)

    return ReconciliationResult(
        matched_references=matched,
        missing_in_bank=missing_in_bank,
        missing_in_ledger=missing_in_ledger,
        amount_mismatches=mismatches,
        is_reconciled=not missing_in_bank and not missing_in_ledger and not mismatches,
    )


def export_trial_balance_csv(lines: List[JournalLineInput]) -> str:
    agg: Dict[str, Dict[str, Decimal]] = {}
    for line in lines:
        bucket = agg.setdefault(
            line.account_code,
            {"debit": Decimal("0.00"), "credit": Decimal("0.00")},
        )
        bucket["debit"] += line.debit
        bucket["credit"] += line.credit

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["account_code", "debit", "credit", "net_balance"])
    for code in sorted(agg.keys()):
        d = agg[code]["debit"].quantize(Decimal("0.01"))
        c = agg[code]["credit"].quantize(Decimal("0.01"))
        writer.writerow([code, str(d), str(c), str((d - c).quantize(Decimal("0.01")))])
    return buf.getvalue()


def benchmark_journal_validation(iterations: int = 500) -> Dict[str, float]:
    sample = JournalValidationRequest(
        period_code="2026-12",
        lines=[
            JournalLineInput(account_code="1400", account_name="Inventory", debit=Decimal("100.00"), credit=Decimal("0")),
            JournalLineInput(account_code="2000", account_name="AP", debit=Decimal("0"), credit=Decimal("100.00")),
        ],
    )
    start = time.perf_counter()
    for _ in range(iterations):
        validate_journal(sample)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return {"iterations": float(iterations), "total_ms": round(elapsed_ms, 3), "per_op_ms": round(elapsed_ms / iterations, 5)}
