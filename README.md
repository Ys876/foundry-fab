# foundry-fab

An agentic operator interface for semiconductor yield intelligence — built on the same architectural principles as Palantir AIP.

Semiconductor fabs run thousands of process steps across hundreds of machines. When yield drops, engineers spend hours querying disconnected systems to find the culprit. **foundry-fab** connects wafer lots, equipment, process steps, and yield metrics into a typed ontology — then lets a fab operator ask plain English questions and get actionable decisions back.

---

## What it does

An operator types a natural language query. An agentic Claude loop reasons over the ontology graph using deterministic tools, surfaces the root cause, and returns a structured recommendation the operator can approve with one click. Every approved action is written to an immutable decision ledger.

This is not a dashboard. It's an operator.

---

## Sample interaction

**Input (operator query):**
```
Equipment E-14 flagged — what's the blast radius and what do we do?
```

**Execution flow:**
```
1. Claude receives query
2. → tool: get_equipment_status("E-14")
   ← health: 0.43, last_calibration: 9 days ago, step: dry_etch_7nm
3. → tool: get_affected_lots("E-14", window="7d")
   ← lots: [7821, 7823, 7831, 7844, 7856, 7891]
4. → tool: get_yield_metrics([7821, 7823, 7831, 7844, 7856, 7891])
   ← yield deltas per lot vs baseline
5. → tool: run_conflict_check(lots, equipment="E-14")
   ← lots 7823 + 7891 below scrap threshold → QUARANTINE
   ← lots 7821, 7831, 7844, 7856 → MONITOR
6. Claude synthesizes structured recommendation
```

**Output (structured recommendation card):**
```
FINDING
Equipment E-14 (dry_etch_7nm) is root cause.
Health score 0.43 — drifting since 2026-06-23 14:32.
Last calibration: 9 days ago (threshold: 7 days).

BLAST RADIUS
6 lots processed through E-14 in the last 7 days.
├── Lot 7823 — yield 81.2% (baseline 94.1%) → QUARANTINE
├── Lot 7891 — yield 79.8% (baseline 94.1%) → QUARANTINE
├── Lot 7821 — yield 88.4% → MONITOR
├── Lot 7831 — yield 89.1% → MONITOR
├── Lot 7844 — yield 87.6% → MONITOR
└── Lot 7856 — yield 88.9% → MONITOR

RECOMMENDED ACTION
Quarantine Lot 7823 + Lot 7891 pending inspection.
Recalibrate E-14 before resuming production.
Estimated yield recovery: +6.8pp on next run.

CONFIDENCE: 91%
Data freshness: yield metrics 4s ago · equipment feed 11s ago

[ QUARANTINE + RECALIBRATE ]   [ MONITOR ONLY ]   [ ESCALATE ]
```

**Decision ledger entry (on approve):**
```json
{
  "timestamp": "2026-06-28T09:14:32Z",
  "operator": "OP_001",
  "equipment_id": "E-14",
  "action": "QUARANTINE_AND_RECALIBRATE",
  "affected_lots": ["7823", "7891"],
  "rationale": "Health score 0.43 below threshold. Yield degradation confirmed across 6 lots. 2 below scrap threshold.",
  "confidence": 0.91,
  "data_freshness_seconds": 4
}
```

---

## Architecture

```
React Frontend
├── OperatorChat      — query input + recommendation cards + action buttons
└── EvidencePanel     — live object graph, yield delta table, decision ledger

FastAPI Backend
├── /query            — runs Claude agentic tool loop, returns structured recommendation
├── /action           — logs approved operator action to ledger
└── /feed             — SSE stream of simulated incoming lot completions

Ontology Layer (Python + NetworkX)
├── WaferLot          — lot ID, product type, current yield, status
├── ProcessStep       — step name, sequence position, nominal yield
├── Equipment         — machine ID, health score, calibration date, step assignment
├── YieldMetric       — yield reading per lot per step, delta vs baseline
├── Anomaly           — triggered when yield delta exceeds threshold
└── CorrectiveAction  — quarantine / recalibrate / escalate / monitor

Agent Layer (Claude API + tool use)
├── get_equipment_status(equipment_id)
├── get_affected_lots(equipment_id, time_window)
├── get_yield_metrics(lot_ids)
├── run_conflict_check(lots, equipment_id)
└── dispatch_action(action_type, lots, equipment_id, rationale)

Data Layer
└── SECOM dataset (UCI) — 1567 real wafer lots, 590 process features
    + synthetic equipment health + maintenance log generator
```

---

## The ontology schema

```yaml
ontology:
  objects:
    WaferLot:
      properties:
        lot_id: string
        product_type: string
        current_yield_pct: float
        status: enum [active, quarantined, scrapped, completed]
        entered_fab: timestamp

    Equipment:
      properties:
        equipment_id: string
        name: string
        process_step: string
        health_score: float        # 0.0 - 1.0
        last_calibration: timestamp
        calibration_threshold_days: integer

    ProcessStep:
      properties:
        step_id: string
        name: string
        sequence: integer
        nominal_yield_pct: float

    YieldMetric:
      properties:
        lot_id: string
        step_id: string
        equipment_id: string
        yield_pct: float
        baseline_yield_pct: float
        delta_pct: float
        measured_at: timestamp

    Anomaly:
      properties:
        anomaly_id: string
        equipment_id: string
        lot_id: string
        severity: enum [low, medium, high, critical]
        triggered_at: timestamp

  relationships:
    - PROCESSED_BY: WaferLot → Equipment
    - RUNS_ON: ProcessStep → Equipment
    - MEASURED_AT: YieldMetric → Equipment
    - FLAGGED_BY: Anomaly → Equipment
    - AFFECTS: Anomaly → WaferLot
    - TRIGGERS: Anomaly → CorrectiveAction
```

---

## Why this architecture

Semiconductor fabs generate petabytes of process data across disconnected MES, SCADA, and ERP systems. Finding the root cause of a yield excursion today requires a process engineer with 10 years of domain knowledge running manual queries across all of them.

The core insight — borrowed from Palantir's ontology model — is that the data isn't the problem. The missing semantic layer is the problem. By modeling wafer lots, equipment, and yield metrics as connected typed objects, the agent can traverse relationships the engineer would trace manually, apply deterministic business rules (scrap thresholds, calibration windows, quarantine triggers), and surface a recommendation with full provenance.

Claude's role is synthesis, not computation. The tools handle the data. Claude handles the reasoning.

---

## Tech stack

- **Backend:** Python 3.11, FastAPI, NetworkX, Pydantic, Anthropic SDK
- **Frontend:** React, Tailwind CSS
- **Data:** SECOM dataset (UCI ML Repository), synthetic equipment generator
- **Agent:** Claude claude-sonnet-4-6, tool use, structured output via system prompt

---

## Project structure

```
foundry-fab/
├── backend/
│   ├── main.py              # FastAPI app
│   ├── ontology.py          # OntologyGraph + Pydantic models
│   ├── agent.py             # Claude tool loop
│   ├── conflict_checker.py  # Deterministic business rules
│   ├── mock_feeder.py       # SSE lot completion stream
│   └── data/
│       ├── secom.csv        # SECOM dataset
│       ├── equipment.json   # Synthetic equipment data
│       ├── lots.json        # Derived lot data
│       └── ledger.jsonl     # Append-only decision log
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── OperatorChat.jsx
│   │   └── EvidencePanel.jsx
│   └── package.json
├── schema.yaml              # Ontology schema definition
└── README.md
```

---

## Inspired by

Palantir's core ontology + AIP architecture — the idea that operational AI requires a semantic object model, not just a prompt over raw data. Built independently using public data to explore the concept.
