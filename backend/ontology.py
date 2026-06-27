from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import List, Optional

import networkx as nx
from pydantic import BaseModel

DATA_DIR = Path(__file__).parent / "data"


class Equipment(BaseModel):
    id: str
    name: str
    type: str
    health_score: float
    calibration_date: date
    process_steps: List[str]
    location: str
    wafers_processed: int


class Lot(BaseModel):
    id: str
    product: str
    wafer_count: int
    yield_pct: Optional[float] = None
    equipment_ids: Optional[List[str]] = None
    process_step: Optional[str] = None
    status: str
    operator: str


def load_equipment() -> List[Equipment]:
    with open(DATA_DIR / "equipment.json") as f:
        return [Equipment(**item) for item in json.load(f)]


def load_lots() -> List[Lot]:
    with open(DATA_DIR / "lots.json") as f:
        return [Lot(**item) for item in json.load(f)]


def build_graph() -> nx.DiGraph:
    """
    Rebuild the fab ontology graph from JSON on every call.
    Nodes: equipment (E-xx) and lots (L-xxx).
    Edges: lot -> equipment with relation="processed_by".
    """
    G = nx.DiGraph()

    for eq in load_equipment():
        G.add_node(
            eq.id,
            node_type="equipment",
            name=eq.name,
            equipment_type=eq.type,
            health_score=eq.health_score,
            calibration_date=str(eq.calibration_date),
            process_steps=eq.process_steps,
            location=eq.location,
            wafers_processed=eq.wafers_processed,
        )

    for lot in load_lots():
        G.add_node(
            lot.id,
            node_type="lot",
            product=lot.product,
            wafer_count=lot.wafer_count,
            yield_pct=lot.yield_pct,
            process_step=lot.process_step,
            status=lot.status,
            operator=lot.operator,
        )
        if lot.equipment_ids:
            for eq_id in lot.equipment_ids:
                if G.has_node(eq_id):
                    G.add_edge(lot.id, eq_id, relation="processed_by")

    return G
