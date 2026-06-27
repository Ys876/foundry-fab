# foundry-fab

> An agentic decision engine for semiconductor yield intelligence.

---

## The problem I wanted to solve

I've been thinking about where AI actually breaks down in high-stakes industrial environments.

Semiconductor fabs are some of the most data-rich environments on the planet. A single wafer passes through 500–1,000 process steps. Every machine generates telemetry. Every step produces measurements. By the time a chip is done, there are millions of data points attached to it.

And yet — when yield drops, a process engineer still spends weeks figuring out why.

Here's what that actually looks like today: an alert fires somewhere in the MES. The engineer opens the Statistical Process Control dashboard to check for control violations. Then switches to the FDC system to look at equipment sensor readings. Then queries the test database for yield metrics by lot. Then opens a spreadsheet to manually correlate equipment IDs with lot IDs with step sequences. Then emails the maintenance team to check calibration logs. Then waits.

Sometimes the answer takes a day. Sometimes a month. While that investigation is running, production continues — more lots processed through the same broken equipment, more wafer going to scrap.

The tools that exist are genuinely powerful. KLA's Klarity, PDF Solutions' Exensio, Onto Innovation's Discover Yield — these platforms can ingest petabytes of fab data, run statistical correlation across thousands of variables, and surface anomaly patterns that no human would catch manually. They're excellent telescopes.

But they stop at analysis. They tell you something is wrong. The engineer still has to decide what to do about it, document why, coordinate the corrective action, and log the decision. That last mile — from flagged anomaly to approved operational decision — is entirely manual.

There's a second problem nobody talks about: **the tribal knowledge tax**. The engineer who can look at a wafer map and immediately know which etcher is drifting has 15 years of domain knowledge in their head. When they retire or move teams, that pattern recognition goes with them. Junior engineers take months to develop the same instinct. Every fab is quietly terrified of this.

---

## What I'm building

**foundry-fab** is an operator-centric decision engine that closes the gap between anomaly detection and approved action.

The core idea: instead of forcing engineers to query across disconnected systems, I modeled the fab as a **typed ontology** — a graph of real-world objects and their relationships. Equipment connects to the process steps it runs. Process steps connect to the wafer lots they handle. Wafer lots connect to yield metrics. Yield metrics connect to anomalies. Anomalies connect to corrective actions.

This is the semantic layer that was missing. A connected object model that an agent can actually reason over.

On top of that ontology, I built a **state-machine orchestrated agent** using Claude. When an operator asks a question in plain English, the agent doesn't guess — it traverses the graph, calls deterministic tools that enforce business rules (scrap thresholds, calibration windows, quarantine triggers), computes a confidence score based on data freshness and evidence strength, and returns a structured recommendation with full provenance.

The operator reviews it. Approves, modifies, or rejects. Every decision — with its rationale, evidence, and confidence — is written to an immutable ledger.

That's the loop: **detect → reason → recommend → approve → log.** Each step explicit. Each step auditable.

The agent combines deterministic rules, graph traversal, and LLM reasoning to generate structured operational recommendations. It's not a chatbot bolted onto fab data. The state machine makes the reasoning path transparent and the deterministic conflict checker means Claude never makes a quarantine call without the math backing it up first.

---

## Sample interaction

**Operator query:**
```
Equipment E-14 flagged — what's the blast radius and what do we do?
```

**Agent execution (state machine):**
```
STATE: ANOMALY_DETECTED
→ tool: get_equipment_status("E-14")
← health: 0.43 · last_calibration: 9 days ago · step: dry_etch_7nm · calibration_threshold: 7 days

STATE: ROOT_CAUSE_HYPOTHESIZED
→ tool: get_affected_lots("E-14", window="7d")
← lots: [7821, 7823, 7831, 7844, 7856, 7891]
→ tool: get_yield_metrics([7821, 7823, 7831, 7844, 7856, 7891])
← yield deltas vs baseline per lot

STATE: CONFLICT_CHECK (deterministic — no LLM)
→ ConflictResolver.evaluate_all(lots, equipment="E-14")
← Lot 7823: yield 81.2% → below scrap threshold (82%) → QUARANTINE
← Lot 7891: yield 79.8% → below scrap threshold (82%) → QUARANTINE
← Lots 7821, 7831, 7844, 7856: yield 87–89% → MONITOR
← uncertainty_flags: [] (all data current)

STATE: RECOMMENDATION_GENERATED
← Claude synthesizes structured output
```

**Structured recommendation card:**
```
FINDING
Equipment E-14 (dry_etch_7nm) is root cause.
Health score 0.43 — drifting since 2026-06-23 14:32.
Calibration overdue by 2 days (last: 9 days ago, threshold: 7 days).

BLAST RADIUS  
6 lots processed through E-14 in the past 7 days.
├── Lot 7823 — yield 81.2% (baseline 94.1%, delta −12.9pp) → QUARANTINE
├── Lot 7891 — yield 79.8% (baseline 94.1%, delta −14.3pp) → QUARANTINE
├── Lot 7821 — yield 88.4% (delta −5.7pp) → MONITOR
├── Lot 7831 — yield 89.1% (delta −5.0pp) → MONITOR
├── Lot 7844 — yield 87.6% (delta −6.5pp) → MONITOR
└── Lot 7856 — yield 88.9% (delta −5.2pp) → MONITOR

RECOMMENDED ACTION
Quarantine Lot 7823 + Lot 7891 pending physical inspection.
Recalibrate E-14 before resuming production on this step.
Hold remaining 4 lots for one additional yield check before proceeding.
Estimated yield recovery: +6.8pp on next run post-recalibration.

CONFIDENCE: 91%
Evidence: health score drift + calibration overdue + yield delta correlation across 6 lots
Data freshness: yield metrics 4s ago · equipment feed 11s ago · SPC current

[ QUARANTINE + RECALIBRATE ]    [ MONITOR ONLY ]    [ ESCALATE ]    [ REJECT ]
```

**Decision ledger entry (on operator approval):**
```json
{
  "timestamp": "2026-06-28T09:14:32Z",
  "operator": "OP_001",
  "equipment_id": "E-14",
  "action": "QUARANTINE_AND_RECALIBRATE",
  "affected_lots": ["7823", "7891"],
  "monitored_lots": ["7821", "7831", "7844", "7856"],
  "rationale": "Health score 0.43 below threshold. Calibration overdue 2 days. Yield degradation confirmed across 6 lots. 2 below scrap threshold of 82%.",
  "confidence": 0.91,
  "evidence_sources": ["equipment_health", "calibration_log", "yield_metrics"],
  "data_freshness_seconds": 4,
  "uncertainty_flags": []
}
```

---

## Architecture

```
React Frontend
├── OperatorChat      — query input, state-aware recommendation cards, action buttons
├── EvidencePanel     — confidence scores, data freshness, uncertainty flags, yield delta table
└── DecisionLedger    — immutable append-only log of all approved actions

FastAPI Backend
├── /query            — runs AgentOrchestrator, returns structured recommendation
├── /action           — writes approved decision to ledger.jsonl
└── /feed             — SSE stream of simulated incoming lot completions

AgentOrchestrator (state machine)
├── ANOMALY_DETECTED       → get_equipment_status()
├── ROOT_CAUSE_HYPOTHESIZED → get_affected_lots() + get_yield_metrics()
├── CONFLICT_CHECK         → ConflictResolver (deterministic, no LLM)
├── RECOMMENDATION_GENERATED → Claude synthesizes structured output
└── OPERATOR_REVIEWED      → dispatch_action() → ledger write

OntologyGraph (NetworkX + Pydantic)
├── WaferLot     — lot_id, product_type, current_yield_pct, status
├── ProcessStep  — step_id, name, sequence, nominal_yield_pct
├── Equipment    — equipment_id, health_score, last_calibration, step_assignment
├── YieldMetric  — yield_pct, baseline_yield_pct, delta_pct, measured_at
├── Anomaly      — severity, triggered_at, linked equipment + lots
└── CorrectiveAction — action_type, approved_by, executed_at

ConflictResolver (deterministic Python — runs before LLM)
├── Rule: health_critical      → health_score < 0.5 → mandatory flag
├── Rule: calibration_overdue  → days_since_cal > threshold → flag
├── Rule: scrap_threshold      → yield_pct < 82% → QUARANTINE
├── Rule: uncertainty          → stale data or missing SPC → reduce confidence
└── Rule: blast_radius_limit   → > 10 lots affected → auto-escalate

Claude Tools
├── get_equipment_status(equipment_id)
├── get_affected_lots(equipment_id, time_window)
├── get_yield_metrics(lot_ids)
├── run_conflict_check(lots, equipment_id)
└── dispatch_action(action_type, lots, equipment_id, rationale)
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
        health_score: float             # 0.0–1.0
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
        uncertainty_flags: list[string]

  relationships:
    - PROCESSED_BY:  WaferLot    → Equipment
    - RUNS_ON:       ProcessStep  → Equipment
    - MEASURED_AT:   YieldMetric  → Equipment
    - FLAGGED_BY:    Anomaly      → Equipment
    - AFFECTS:       Anomaly      → WaferLot
    - TRIGGERS:      Anomaly      → CorrectiveAction
```

---

## Why a graph, not relational joins

The relational database question comes up immediately: why NetworkX instead of just joining tables?

Because the queries don't map cleanly to joins. "Which equipment is causing this yield drop, across which lots, through which process steps, given current maintenance state and data freshness?" is a multi-hop traversal with conditional logic at each hop. In a relational model, that's 5–6 joins with complex WHERE clauses, rewritten every time the question changes slightly. In a graph, it's a traversal with typed edges — the same code handles every variant of the question because the relationships are first-class.

This is also the reason the deterministic ConflictResolver runs *before* Claude. Some decisions — quarantine triggers, calibration flags, escalation thresholds — have deterministic answers from business rules. Passing those to an LLM would be both slower and less reliable. Claude's job is synthesis and explanation, not threshold math.

---

## What's explicitly not in scope

This is a prototype that explores an operator-centric workflow layer, not a replacement for enterprise yield management platforms. KLA and PDF Solutions have decades of domain-specific engineering in defect classification, statistical process control, and fab-floor hardware integration. foundry-fab sits at the decision layer above that — assuming anomaly detection has already fired, and asking: what happens next?

---

## Tech stack

- **Backend:** Python 3.11, FastAPI, NetworkX, Pydantic v2, Anthropic SDK
- **Frontend:** React 18, Tailwind CSS
- **Data:** SECOM dataset (UCI ML Repository, 1567 real wafer lots), synthetic equipment + maintenance generator
- **Agent:** Claude claude-sonnet-4-6, tool use, state-machine orchestration, structured output via system prompt

---

## Project structure

```
foundry-fab/
├── backend/
│   ├── main.py              # FastAPI app — /query, /action, /feed
│   ├── ontology.py          # OntologyGraph, Pydantic models, NetworkX
│   ├── agent.py             # AgentOrchestrator — state machine + Claude tool loop
│   ├── conflict_checker.py  # Deterministic business rules (runs before LLM)
│   ├── mock_feeder.py       # SSE lot completion stream
│   └── data/
│       ├── secom.csv        # SECOM dataset (UCI)
│       ├── equipment.json   # Synthetic equipment data
│       ├── lots.json        # Derived lot data from SECOM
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

*Built independently using public data to explore operator-centric agentic workflows in industrial manufacturing. Inspired by Palantir's ontology + AIP architecture — the idea that operational AI needs a semantic object model, not just a prompt over raw data.*
