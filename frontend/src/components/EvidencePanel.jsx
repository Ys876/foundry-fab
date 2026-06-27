import { useEffect, useRef } from 'react'

const FAB_BASELINE_PCT = 90.0

function yieldBadge(pct) {
  if (pct == null) return { label: 'NO DATA', cls: 'bg-slate-100 text-slate-500' }
  if (pct < 82)    return { label: 'QUARANTINE', cls: 'bg-red-100 text-red-700 font-bold' }
  if (pct < 88)    return { label: 'WARN',       cls: 'bg-amber-100 text-amber-700' }
  return                  { label: 'OK',         cls: 'bg-emerald-100 text-emerald-700' }
}

function deltaColor(d) {
  if (d == null) return 'text-slate-400'
  if (d >= 0)    return 'text-emerald-600'
  if (d >= -4)   return 'text-amber-600'
  return 'text-red-600'
}

function deltaText(d) {
  if (d == null) return '—'
  return `${d >= 0 ? '+' : ''}${d.toFixed(1)}%`
}

const ACTION_LABELS = {
  quarantine_lot:        { label: 'QUARANTINE',   cls: 'bg-red-100    text-red-700'     },
  hold_lot:              { label: 'HOLD',          cls: 'bg-amber-100  text-amber-700'   },
  schedule_maintenance:  { label: 'MAINTENANCE',   cls: 'bg-orange-100 text-orange-700'  },
  schedule_recalibration:{ label: 'RECALIBRATE',   cls: 'bg-blue-100   text-blue-700'    },
  release_lot:           { label: 'RELEASE',       cls: 'bg-emerald-100 text-emerald-700'},
  escalate:              { label: 'ESCALATE',      cls: 'bg-purple-100 text-purple-700'  },
}

function actionMeta(type) {
  return ACTION_LABELS[type] || { label: type?.toUpperCase() || '—', cls: 'bg-slate-100 text-slate-600' }
}

// ---------------------------------------------------------------------------
// Yield Delta Table
// ---------------------------------------------------------------------------
function YieldTable({ lots }) {
  if (!lots?.length) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-center py-8">
        <svg className="w-6 h-6 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round"
            d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
        <div>
          <p className="text-xs text-slate-400 font-medium">No yield data yet</p>
          <p className="text-[10px] text-slate-300 mt-0.5">Run a query to populate this table</p>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-auto h-full">
      <table className="w-full text-xs border-collapse">
        <thead className="sticky top-0 bg-slate-50 z-10">
          <tr>
            {['Lot ID', 'Yield', 'Baseline', 'Delta', 'Status'].map(h => (
              <th key={h}
                className="text-left px-3 py-2 text-[10px] font-bold tracking-widest
                           text-slate-400 uppercase border-b border-slate-200 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lots.map((lot, i) => {
            const delta = lot.yield_pct != null ? lot.yield_pct - FAB_BASELINE_PCT : null
            const badge = yieldBadge(lot.yield_pct)
            return (
              <tr key={lot.id || i} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                <td className="px-3 py-2 mono font-medium text-slate-800 whitespace-nowrap">{lot.id}</td>
                <td className="px-3 py-2 mono text-slate-700">
                  {lot.yield_pct != null ? `${lot.yield_pct.toFixed(1)}%` : '—'}
                </td>
                <td className="px-3 py-2 mono text-slate-400">{FAB_BASELINE_PCT.toFixed(1)}%</td>
                <td className={`px-3 py-2 mono font-semibold ${deltaColor(delta)}`}>
                  {deltaText(delta)}
                </td>
                <td className="px-3 py-2">
                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${badge.cls}`}>
                    {badge.label}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Decision Ledger
// ---------------------------------------------------------------------------
function DecisionLedger({ entries }) {
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [entries])

  if (!entries?.length) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-center py-8">
        <svg className="w-6 h-6 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round"
            d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
        <div>
          <p className="text-xs text-slate-400 font-medium">No decisions recorded</p>
          <p className="text-[10px] text-slate-300 mt-0.5">Approved actions appear here</p>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-y-auto h-full">
      {entries.map((entry, i) => {
        const ts   = new Date(entry.timestamp)
        const time = ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        const meta = actionMeta(entry.action_type)
        return (
          <div key={i} className="flex gap-3 items-start px-4 py-2.5 border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors">
            <span className="mono text-[10px] text-slate-400 shrink-0 pt-0.5 w-[52px] leading-tight">{time}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${meta.cls}`}>
                  {meta.label}
                </span>
                <span className="mono text-[11px] font-bold text-slate-700">{entry.equipment_id}</span>
                <span className="text-[10px] text-slate-400 mono">{entry.operator_id}</span>
              </div>
              {entry.lot_ids?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {entry.lot_ids.map(id => (
                    <span key={id}
                      className="mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                      {id}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      })}
      <div ref={bottomRef} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// EvidencePanel (exported)
// ---------------------------------------------------------------------------
export default function EvidencePanel({ lots, ledger }) {
  return (
    <div className="flex flex-col h-full">
      {/* Column header */}
      <div className="shrink-0 px-5 py-3 border-b border-slate-200 bg-slate-50">
        <p className="text-xs font-bold tracking-widest text-slate-500 uppercase">Evidence Panel</p>
      </div>

      {/* Top half — Yield Delta */}
      <div className="flex-1 min-h-0 flex flex-col border-b border-slate-200">
        <div className="shrink-0 px-4 py-1.5 bg-white border-b border-slate-100 flex items-center justify-between">
          <p className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">Yield Delta</p>
          <p className="text-[10px] text-slate-400 mono">baseline {FAB_BASELINE_PCT}%</p>
        </div>
        <div className="flex-1 min-h-0 bg-white">
          <YieldTable lots={lots} />
        </div>
      </div>

      {/* Bottom half — Decision Ledger */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="shrink-0 px-4 py-1.5 bg-white border-b border-slate-100">
          <p className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">Decision Ledger</p>
        </div>
        <div className="flex-1 min-h-0 bg-white">
          <DecisionLedger entries={ledger} />
        </div>
      </div>
    </div>
  )
}
