from __future__ import annotations

import uuid
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class AgentNode(str, Enum):
    PLAN = "PLAN"
    RETRIEVE = "RETRIEVE"
    PROPOSE_ACTION = "PROPOSE_ACTION"
    AWAITING_HUMAN_APPROVAL = "AWAITING_HUMAN_APPROVAL"
    EXECUTE = "EXECUTE"
    COMPLETED = "COMPLETED"
    ESCALATED = "ESCALATED"
    FAILED = "FAILED"


ALLOWED_TOOLS = {
    "procurement_officer": {"lookup_po", "propose_po_receipt"},
    "warehouse_operator": {"lookup_po", "propose_po_receipt"},
    "finance_officer": {"lookup_po", "lookup_invoice", "propose_payment"},
    "department_manager": {"lookup_po", "lookup_invoice", "approve_po"},
    "erp_admin": {"lookup_po", "lookup_invoice", "propose_po_receipt", "propose_payment", "approve_po"},
    "sales_user": {"lookup_so"},
}


class AgentState(BaseModel):
    thread_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    org_id: str
    user_id: str
    role: str
    goal: str
    current_node: AgentNode = AgentNode.PLAN
    iteration: int = 0
    max_iterations: int = 5
    selected_tool: Optional[str] = None
    tool_args: Dict[str, Any] = Field(default_factory=dict)
    pending_approval: bool = False
    approved_by: Optional[str] = None
    idempotency_key: Optional[str] = None
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class AgentWorkflowEngine:
    """Bounded stateful agentic workflow with checkpoints, RBAC tool checks, HITL, and idempotency."""

    def __init__(self) -> None:
        self.checkpoints: Dict[str, AgentState] = {}
        self.executed_idempotency_keys: Dict[str, Dict[str, Any]] = {}

    def start_workflow(
        self,
        org_id: str,
        user_id: str,
        role: str,
        goal: str,
        tool_name: str,
        tool_args: Dict[str, Any],
        idempotency_key: str,
    ) -> AgentState:
        state = AgentState(
            org_id=org_id,
            user_id=user_id,
            role=role,
            goal=goal,
            selected_tool=tool_name,
            tool_args=tool_args,
            idempotency_key=idempotency_key,
        )

        # Bounded iteration & per-step RBAC tool allowlist check
        state.iteration += 1
        allowed = ALLOWED_TOOLS.get(role, set())
        if tool_name not in allowed:
            state.current_node = AgentNode.ESCALATED
            state.error = f"Tool '{tool_name}' is not permitted for role '{role}'"
            self.checkpoints[state.thread_id] = state
            return state

        if state.iteration > state.max_iterations:
            state.current_node = AgentNode.FAILED
            state.error = "Exceeded bounded workflow iterations"
            self.checkpoints[state.thread_id] = state
            return state

        # Consequential write tools require explicit human-in-the-loop approval
        is_write_tool = tool_name in {"propose_po_receipt", "propose_payment", "approve_po"}
        if is_write_tool:
            state.current_node = AgentNode.AWAITING_HUMAN_APPROVAL
            state.pending_approval = True
            self.checkpoints[state.thread_id] = state
            return state

        # Read-only tools execute immediately
        state.current_node = AgentNode.COMPLETED
        state.result = {"tool": tool_name, "status": "ok", "args": tool_args}
        self.checkpoints[state.thread_id] = state
        return state

    def approve_and_resume(self, thread_id: str, approver_id: str, approver_role: str, approved: bool) -> AgentState:
        state = self.checkpoints.get(thread_id)
        if not state:
            raise KeyError("Workflow thread not found")
        if state.current_node != AgentNode.AWAITING_HUMAN_APPROVAL:
            raise ValueError(f"Workflow is not awaiting approval (current: {state.current_node})")
        if approver_role not in {"department_manager", "finance_officer", "erp_admin"}:
            raise PermissionError(f"Role '{approver_role}' cannot approve consequential agent actions")

        if not approved:
            state.pending_approval = False
            state.current_node = AgentNode.ESCALATED
            state.approved_by = approver_id
            state.result = {"status": "rejected_by_human"}
            return state

        # Idempotency guard so retries do not duplicate consequential actions
        if state.idempotency_key and state.idempotency_key in self.executed_idempotency_keys:
            state.pending_approval = False
            state.approved_by = approver_id
            state.current_node = AgentNode.COMPLETED
            state.result = self.executed_idempotency_keys[state.idempotency_key]
            return state

        state.pending_approval = False
        state.approved_by = approver_id
        state.current_node = AgentNode.COMPLETED
        outcome = {
            "status": "executed_after_human_approval",
            "tool": state.selected_tool,
            "approved_by": approver_id,
            "idempotency_key": state.idempotency_key,
        }
        if state.idempotency_key:
            self.executed_idempotency_keys[state.idempotency_key] = outcome
        state.result = outcome
        return state


agent_engine = AgentWorkflowEngine()
