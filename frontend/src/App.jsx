import { useEffect, useState } from 'react'
import OperatorChat from './components/OperatorChat'
import EvidencePanel from './components/EvidencePanel'

export default function App() {
  const [lots,      setLots]      = useState([])
  const [ledger,    setLedger]    = useState([])
  const [latestLot, setLatestLot] = useState(null)
  const [flashKey,  setFlashKey]  = useState(0)

  // SSE — connect on mount, reconnects automatically on error
  useEffect(() => {
    const es = new EventSource('http://localhost:8000/feed')
    es.onmessage = (e) => {
      if (e.data.startsWith(':')) return          // keepalive comment
      try {
        const lot = JSON.parse(e.data)
        setLatestLot(lot)
        setFlashKey(k => k + 1)
      } catch { /* ignore malformed frames */ }
    }
    return () => es.close()
  }, [])

  function handleRecommendation(data) {
    const yieldCall = data.tool_calls?.find(t => t.tool === 'get_yield_metrics')
    if (yieldCall?.result?.lot_details?.length) {
      setLots(yieldCall.result.lot_details)
    }
  }

  function handleAction(entry) {
    setLedger(prev => [...prev, entry])
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-[#0f1117]">

      {/* ── Header ────────────────────────────────────────────────── */}
      <header className="shrink-0 h-12 bg-[#0a0d14] border-b border-slate-800
                         flex items-center justify-between px-6">
        <div className="flex items-center gap-3">
          <span className="w-2 h-2 rounded-full bg-blue-500 shadow-[0_0_6px_#3b82f6]" />
          <span className="text-white text-sm font-bold tracking-[0.15em] uppercase">
            Foundry-Fab
          </span>
          <span className="text-slate-600 text-xs">/ Decision Engine</span>
        </div>
        <div className="flex items-center gap-3 mono text-[10px] text-slate-600">
          <span>claude-sonnet-4-6</span>
          <span className="text-slate-800">·</span>
          <span>FastAPI :8000</span>
          <span className="text-slate-800">·</span>
          <span>SSE /feed</span>
        </div>
      </header>

      {/* ── Lot Ticker ────────────────────────────────────────────── */}
      <div className="shrink-0 h-8 bg-slate-900 border-b border-slate-800 overflow-hidden">
        {latestLot ? (
          <div
            key={flashKey}
            className="h-full flex items-center gap-2.5 px-5 animate-flash-in"
          >
            <span className="flex items-center gap-1.5 mono text-[10px] font-bold
                             tracking-widest text-slate-500 uppercase shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              LIVE
            </span>
            <Dot />
            <span className="mono text-xs font-bold text-blue-400">{latestLot.id}</span>
            <Dot />
            <span className="text-xs text-slate-300">{latestLot.product}</span>
            <Dot />
            <span className={`mono text-xs font-bold ${
              latestLot.yield_pct < 82 ? 'text-red-400' : 'text-emerald-400'
            }`}>
              {latestLot.yield_pct?.toFixed(1)}%
            </span>
            <Dot />
            <span className="text-xs text-slate-500">{latestLot.process_step}</span>
            <Dot />
            <span className="mono text-xs text-slate-600">
              {latestLot.equipment_ids?.join(', ')}
            </span>
            {latestLot.yield_pct < 82 && (
              <>
                <Dot />
                <span className="text-[10px] font-bold tracking-wide text-red-400">
                  ⚠ BELOW THRESHOLD
                </span>
              </>
            )}
          </div>
        ) : (
          <div className="h-full flex items-center gap-2 px-5">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-700" />
            <span className="text-[11px] text-slate-700">
              Waiting for lot completions from /feed…
            </span>
          </div>
        )}
      </div>

      {/* ── Two-column body ───────────────────────────────────────── */}
      <div className="flex-1 min-h-0 flex">

        {/* Left — Operator Chat */}
        <div className="w-[56%] border-r border-slate-700 bg-white flex flex-col min-h-0">
          <OperatorChat
            onRecommendation={handleRecommendation}
            onAction={handleAction}
          />
        </div>

        {/* Right — Evidence Panel */}
        <div className="flex-1 bg-white flex flex-col min-h-0">
          <EvidencePanel lots={lots} ledger={ledger} />
        </div>

      </div>
    </div>
  )
}

function Dot() {
  return <span className="text-slate-700 select-none">·</span>
}
