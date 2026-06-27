from __future__ import annotations

import json
import os
from datetime import date, datetime
from enum import Enum
from pathlib import Path
from typing import Any, Dict, List, Optional

import anthropic
from dotenv import load_dotenv

from conflict_checker import _check_equipment, run_checks
from ontology import build_graph, load_equipment, load_lots

load_dotenv(Path(__file__).parent / ".env")

client = anthropic.AsyncAnthropic(api_key=os.environ["ANTHROPIC_API_KEY"])
MODEL = "claude-sonnet-4-6"
LEDGER_PATH = Path(__file__).parent / "data" / "ledger.jsonl"


# ---------------------------------------------------------------------------
# State machine
# ---------------------------------------------------------------------------

class AgentState(str, Enum):
    ANOMALY_DETECTED = "ANOMALY_DETECTED"
    ROOT_CAUSE_HYPOTHESIZED = "ROOT_CAUSE_HYPOTHESIZED"
    CONFLICT_CHECK = "CONFLICT_CHECK"
    RECOMMENDATION_GENERATED = "RECOMMENDATION_GENERATED"
    OPERATOR_REVIEWED = "OPERATOR_REVIEWED"


_STATE_ORDER: Dict[AgentState, int] = {
    AgentState.ANOMALY_DETECTED: 0,
    AgentState.ROOT_CAUSE_HYPOTHESIZED: 1,
    AgentState.CONFLICT_CHECK: 2,
    AgentState.RECOMMENDATION_GENERATED: 3,
    AgentState.OPERATOR_REVIEWED: 4,
}

_TOOL_STATE_MAP: Dict[str, AgentState] = {
    "get_equipment_status": AgentState.ROOT_CAUSE_HYPOTHESIZED,
    "get_affected_lots": AgentState.ROOT_CAUSE_HYPOTHESIZED,
    "get_yield_metrics": AgentState.ROOT_CAUSE_HYPOTHESIZED,
    "run_conflict_check": AgentState.CONFLICT_CHECK,
    "dispatch_action": AgentState.OPERATOR_REVIEWED,
}


# ---------------------------------------------------------------------------
# System prompt
# ---------------------------------------------------------------------------

SYSTEM_PROMPT = """You are a semiconductor fab decision engine embedded in a 300 mm wafer fab. \
Your role is to analyse equipment health, lot yield data, and calibration records, then produce \
precise, actionable recommendations for process engineers.

DIAGNOSTIC SEQUENCE — call tools in this exact order before writing any response:
1. get_equipment_status   — assess the flagged equipment's health and calibration age.
2. get_affected_lots      — identify which lots ran on that equipment recently.
3. get_yield_metrics      — quantify the yield impact across those lots.
4. run_conflict_check     — validate deterministic rules and obtain the confidence score.
5. dispatch_action        — commit the recommended intervention to the decision ledger.

Do NOT write your final response until all five tool calls are complete. \
Never skip run_conflict_check or dispatch_action.

REQUIRED OUTPUT FORMAT — your response MUST contain exactly these six labelled sections in order:

FINDING
One paragraph identifying the root cause. Cite: equipment ID, health score, days since last \
calibration, affected lot count, and yield range. Be specific and quantitative.

BLAST RADIUS
Enumerate the affected lots by ID. State: total lot count, mean yield %, number of lots below \
the 82.0 % quarantine threshold, and which products are at risk.

RECOMMENDED ACTION
A single, time-bound directive — what action, to which entity, completed by when. \
Example: "Quarantine lots L-007, L-029 immediately; schedule E-07 for maintenance within 4 hours; \
hold all new PVD production pending recalibration."

CONFIDENCE (0-100%)
A single integer on its own line, followed by one sentence justifying the score based on data \
completeness and rule consistency.

UNCERTAINTY FLAGS
Bulleted list of data gaps or assumptions that could alter the recommendation. \
Include at least one item.

ACTION
Confirm which dispatch_action call was committed: state action_type, affected lot IDs, \
equipment ID, and the rationale written to the ledger."""


# ---------------------------------------------------------------------------
# Tool schemas
# ---------------------------------------------------------------------------

TOOLS: List[Dict] = [
    {
        "name": "get_equipment_status",
        "description": (
            "Retrieve current health score, calibration age, process steps, location, and active "
            "rule flags for a specific piece of equipment. Call this first to assess the anomaly."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "equipment_id": {
                    "type": "string",
                    "description": "Equipment ID, e.g. 'E-07'",
                },
            },
            "required": ["equipment_id"],
        },
    },
    {
        "name": "get_affected_lots",
        "description": (
            "Return lots that were processed on a given equipment within an approximate time window. "
            "Lots are approximated by recency: higher lot-ID suffix = more recently completed."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "equipment_id": {
                    "type": "string",
                    "description": "Equipment ID to query",
                },
                "time_window_days": {
                    "type": "integer",
                    "description": "Look-back window in days, e.g. 14",
                },
            },
            "required": ["equipment_id", "time_window_days"],
        },
    },
    {
        "name": "get_yield_metrics",
        "description": (
            "Compute yield statistics — mean, min, max, count below quarantine threshold — "
            "for a provided list of lot IDs."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "lot_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Lot IDs to analyse",
                },
            },
            "required": ["lot_ids"],
        },
    },
    {
        "name": "run_conflict_check",
        "description": (
            "Run all deterministic conflict rules for the specified lots and equipment. "
            "Returns equipment flags, per-lot flags, quarantine list, missing-data entities, "
            "and the overall system confidence score."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "lot_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Lot IDs to include in the check",
                },
                "equipment_id": {
                    "type": "string",
                    "description": "Equipment ID to include in the check",
                },
            },
            "required": ["lot_ids", "equipment_id"],
        },
    },
    {
        "name": "dispatch_action",
        "description": (
            "Commit the recommended intervention to the decision ledger. "
            "This MUST be the final tool call before writing the structured response."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "action_type": {
                    "type": "string",
                    "enum": [
                        "quarantine_lot",
                        "hold_lot",
                        "schedule_maintenance",
                        "schedule_recalibration",
                        "release_lot",
                        "escalate",
                    ],
                    "description": "Category of action to dispatch",
                },
                "lot_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Lot IDs subject to this action",
                },
                "equipment_id": {
                    "type": "string",
                    "description": "Equipment ID subject to this action",
                },
                "rationale": {
                    "type": "string",
                    "description": "One-sentence rationale for the action",
                },
            },
            "required": ["action_type", "lot_ids", "equipment_id", "rationale"],
        },
    },
]


# ---------------------------------------------------------------------------
# Tool implementations
# ---------------------------------------------------------------------------

def _tool_get_equipment_status(equipment_id: str) -> Dict[str, Any]:
    today = date.today()
    eq = next((e for e in load_equipment() if e.id == equipment_id), None)
    if eq is None:
        return {"error": f"Equipment {equipment_id} not found"}
    flags = _check_equipment(eq, today)
    return {
        "id": eq.id,
        "name": eq.name,
        "type": eq.type,
        "health_score": eq.health_score,
        "calibration_date": str(eq.calibration_date),
        "days_since_calibration": (today - eq.calibration_date).days,
        "process_steps": eq.process_steps,
        "location": eq.location,
        "wafers_processed": eq.wafers_processed,
        "active_flags": [
            {"rule": f.rule, "severity": f.severity, "detail": f.detail}
            for f in flags
        ],
    }


def _tool_get_affected_lots(equipment_id: str, time_window_days: int) -> Dict[str, Any]:
    G = build_graph()
    if not G.has_node(equipment_id):
        return {"error": f"Equipment {equipment_id} not found in graph"}

    all_lot_ids = sorted(
        G.predecessors(equipment_id),
        key=lambda x: int(x.split("-")[1]),
    )
    # Simulate recency: assume ~1 lot per day across the fab (50 lots ≈ 50 days)
    cutoff = max(0, 50 - time_window_days)
    recent_ids = {lid for lid in all_lot_ids if int(lid.split("-")[1]) > cutoff}
    lots = [l for l in load_lots() if l.id in recent_ids]

    return {
        "equipment_id": equipment_id,
        "time_window_days": time_window_days,
        "total_lots_on_equipment": len(all_lot_ids),
        "lots_in_window": [
            {
                "id": l.id,
                "product": l.product,
                "yield_pct": l.yield_pct,
                "process_step": l.process_step,
                "status": l.status,
            }
            for l in lots
        ],
    }


def _tool_get_yield_metrics(lot_ids: List[str]) -> Dict[str, Any]:
    matched = [l for l in load_lots() if l.id in lot_ids]
    yields = [l.yield_pct for l in matched if l.yield_pct is not None]
    return {
        "lot_count": len(matched),
        "lots_with_yield_data": len(yields),
        "mean_yield_pct": round(sum(yields) / len(yields), 2) if yields else None,
        "min_yield_pct": min(yields) if yields else None,
        "max_yield_pct": max(yields) if yields else None,
        "below_quarantine_threshold": sum(1 for y in yields if y < 82.0),
        "quarantine_threshold_pct": 82.0,
        "lot_details": [
            {
                "id": l.id,
                "product": l.product,
                "yield_pct": l.yield_pct,
                "status": l.status,
            }
            for l in matched
        ],
    }


def _tool_run_conflict_check(lot_ids: List[str], equipment_id: str) -> Dict[str, Any]:
    lot_id_set = set(lot_ids)
    report = run_checks()
    eq_flags = [f for f in report.flags if f.entity_id == equipment_id]
    lot_flags = [f for f in report.flags if f.entity_id in lot_id_set]
    return {
        "equipment_id": equipment_id,
        "equipment_flags": [
            {"rule": f.rule, "severity": f.severity, "detail": f.detail}
            for f in eq_flags
        ],
        "lot_flags": [
            {
                "lot_id": f.entity_id,
                "rule": f.rule,
                "severity": f.severity,
                "detail": f.detail,
            }
            for f in lot_flags
        ],
        "quarantined_in_selection": [l for l in report.quarantined_lots if l in lot_id_set],
        "missing_data_in_selection": [l for l in report.missing_data_entities if l in lot_id_set],
        "overall_confidence": report.confidence,
    }


def _tool_dispatch_action(
    action_type: str,
    lot_ids: List[str],
    equipment_id: str,
    rationale: str,
) -> Dict[str, Any]:
    entry = {
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "source": "agent",
        "action_type": action_type,
        "equipment_id": equipment_id,
        "lot_ids": lot_ids,
        "rationale": rationale,
        "status": "pending_operator_review",
    }
    with open(LEDGER_PATH, "a") as fh:
        fh.write(json.dumps(entry) + "\n")
    return {"status": "dispatched", "ledger_entry": entry}


def _execute_tool(name: str, inputs: Dict[str, Any]) -> Dict[str, Any]:
    try:
        if name == "get_equipment_status":
            return _tool_get_equipment_status(**inputs)
        elif name == "get_affected_lots":
            return _tool_get_affected_lots(**inputs)
        elif name == "get_yield_metrics":
            return _tool_get_yield_metrics(**inputs)
        elif name == "run_conflict_check":
            return _tool_run_conflict_check(**inputs)
        elif name == "dispatch_action":
            return _tool_dispatch_action(**inputs)
        else:
            return {"error": f"Unknown tool: {name}"}
    except Exception as exc:
        return {"error": str(exc), "tool": name}


# ---------------------------------------------------------------------------
# Orchestrator
# ---------------------------------------------------------------------------

async def run_agent(query: str) -> Dict[str, Any]:
    """
    Agentic loop: sends query, executes tool calls until end_turn,
    tracks state machine transitions, returns structured result.
    """
    state = AgentState.ANOMALY_DETECTED
    messages: List[Dict] = [{"role": "user", "content": query}]
    tool_call_log: List[Dict] = []
    final_text = ""

    while True:
        response = await client.messages.create(
            model=MODEL,
            system=SYSTEM_PROMPT,
            tools=TOOLS,
            messages=messages,
            max_tokens=4096,
        )

        tool_blocks = [b for b in response.content if b.type == "tool_use"]

        # Advance state for each tool called — only forward transitions
        for block in tool_blocks:
            next_state = _TOOL_STATE_MAP.get(block.name)
            if next_state and _STATE_ORDER[next_state] > _STATE_ORDER[state]:
                state = next_state

        if response.stop_reason == "end_turn":
            final_text = " ".join(
                b.text for b in response.content if hasattr(b, "text")
            ).strip()
            # After all tools done, advance CONFLICT_CHECK → RECOMMENDATION_GENERATED
            # unless dispatch_action already moved us to OPERATOR_REVIEWED
            if state == AgentState.CONFLICT_CHECK:
                state = AgentState.RECOMMENDATION_GENERATED
            break

        # Execute tools and collect results for the next turn
        tool_results = []
        for block in tool_blocks:
            result = _execute_tool(block.name, block.input)
            tool_call_log.append({
                "tool": block.name,
                "input": block.input,
                "result": result,
            })
            tool_results.append({
                "type": "tool_result",
                "tool_use_id": block.id,
                "content": json.dumps(result),
            })

        messages.append({"role": "assistant", "content": response.content})
        messages.append({"role": "user", "content": tool_results})

    return {
        "state": state.value,
        "response": final_text,
        "tool_calls": tool_call_log,
    }
