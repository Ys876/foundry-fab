from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from agent import run_agent
from mock_feeder import feeder_loop

LEDGER_PATH = Path(__file__).parent / "data" / "ledger.jsonl"

# ---------------------------------------------------------------------------
# Shared in-memory queue — feeder pushes here; /feed SSE drains it
# ---------------------------------------------------------------------------
lot_queue: asyncio.Queue = asyncio.Queue()


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(feeder_loop(lot_queue))
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


app = FastAPI(title="foundry-fab decision engine", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------

class QueryRequest(BaseModel):
    query: str


class ActionRequest(BaseModel):
    action_type: str
    equipment_id: str
    lot_ids: List[str]
    rationale: str
    operator_id: Optional[str] = "OP-UNKNOWN"


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.post("/query")
async def query_endpoint(body: QueryRequest):
    """Run the agent orchestrator and return a structured recommendation."""
    result = await run_agent(body.query)
    return result


@app.post("/action")
async def action_endpoint(body: ActionRequest):
    """Append an operator-approved decision to the decision ledger."""
    entry = {
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "source": "operator",
        "action_type": body.action_type,
        "equipment_id": body.equipment_id,
        "lot_ids": body.lot_ids,
        "rationale": body.rationale,
        "operator_id": body.operator_id,
        "status": "approved",
    }
    with open(LEDGER_PATH, "a") as fh:
        fh.write(json.dumps(entry) + "\n")
    return {"status": "recorded", "entry": entry}


@app.get("/feed")
async def feed_endpoint():
    """
    SSE stream of synthetic lot completions pushed by mock_feeder every 8 s.
    Sends a keepalive comment every 25 s when the queue is idle.
    """
    async def event_stream():
        while True:
            try:
                lot = await asyncio.wait_for(lot_queue.get(), timeout=25.0)
                yield f"data: {json.dumps(lot)}\n\n"
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
