from __future__ import annotations

import asyncio
import random
from datetime import datetime
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import asyncio as _asyncio

_PRODUCTS = [
    "DRAM-512X", "NAND-128G", "CPU-7NM", "GPU-5NM",
    "SOC-14NM", "MCU-22NM", "SENSOR-45NM", "POWER-90NM",
]
_PROCESS_STEPS = [
    "lithography", "etch", "cvd", "pvd", "cmp",
    "implant", "diffusion", "metrology", "inspection", "cleaning",
]
_EQUIPMENT_IDS = [f"E-{i:02d}" for i in range(1, 21)]
_OPERATORS = [f"OP-{i:03d}" for i in range(1, 9)]

_lot_counter = 51


def _generate_lot() -> dict:
    global _lot_counter

    # ~15 % of synthetic lots fall below the 82 % quarantine threshold
    if random.random() < 0.15:
        yield_pct = round(random.uniform(76.0, 81.9), 1)
    else:
        yield_pct = round(random.uniform(82.0, 97.0), 1)

    lot = {
        "id": f"L-{_lot_counter:03d}",
        "product": random.choice(_PRODUCTS),
        "wafer_count": 25,
        "yield_pct": yield_pct,
        "equipment_ids": random.sample(_EQUIPMENT_IDS, k=random.randint(1, 2)),
        "process_step": random.choice(_PROCESS_STEPS),
        "status": "complete",
        "operator": random.choice(_OPERATORS),
        "completed_at": datetime.utcnow().isoformat() + "Z",
    }
    _lot_counter += 1
    return lot


async def feeder_loop(queue: "asyncio.Queue[dict]") -> None:
    """Push one synthetic lot completion into *queue* every 8 seconds."""
    while True:
        await asyncio.sleep(8)
        lot = _generate_lot()
        await queue.put(lot)
