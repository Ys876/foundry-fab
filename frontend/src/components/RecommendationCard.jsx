import { useState } from 'react'
import axios from 'axios'
import Toast from './Toast'

const API = 'http://localhost:8000'

/**
 * Parse the six labelled sections out of the agent's text response.
 * Handles both plain-text headers and markdown ## headers.
 */
function parseSections(text) {
  const HEADERS = [
    'FINDING',
    'BLAST RADIUS',
    'RECOMMENDED ACTION',
    'CONFIDENCE',
    'UNCERTAINTY FLAGS',
    'ACTION',
  ]

  // Build a regex that matches any header variant at the start of a line
  const headerRe = new RegExp(
    `^(?:#{1,3}\\s*|\\*{0,2})(${HEADERS.map(h => h.replace(' ', '[ _]')).join('|')})(?:\\s*\\(0-100%\\))?\\*{0,2}\\s*$`,
    'im'
  )

  const sections = {}
  let currentKey = null
  let buffer = []

  for (const line of text.split('\n')) {
    const m = line.match(headerRe)
    if (m) {
      if (currentKey) sections[currentKey] = buffer.join('\n').trim()
      // Normalise key
      currentKey = HEADERS.find(h => m[1].toUpperCase().replace('_', ' ').startsWith(h)) || m[1].toUpperCase()
      buffer = []
    } else if (currentKey) {
      buffer.push(line)
    }
  }
  if (currentKey) sections[currentKey] = buffer.join('\n').trim()
  return sections
}

function extractConfidenceValue(text) {
  const m = text.match(/\b(\d{1,3})\s*%/)
  return m ? parseInt(m[1], 10) : null
}

function confidenceColor(pct) {
  if (pct === null) return 'text-slate-400'
  if (pct >= 75) return 'text-emerald-600'
  if (pct >= 50) return 'text-amber-500'
  return 'text-red-500'
}

function BulletList({ text }) {
  const lines = text.split('\n').filter(l => l.trim().match(/^[-*•]/))
  if (!lines.length) return <p className="text-slate-600 text-sm">{text}</p>
  return (
    <ul className="space-y-1">
      {lines.map((l, i) => (
        <li key={i} className="flex gap-2 text-sm text-slate-600">
          <span className="text-slate-400 shrink-0">—</span>
          <span>{l.replace(/^[-*•]\s*/, '')}</span>
        </li>
      ))}
    </ul>
  )
}

function SectionBlock({ label, children, accent }) {
  return (
    <div className={`border-l-2 pl-3 ${accent || 'border-slate-200'}`}>
      <p className="text-[10px] font-bold tracking-widest text-slate-400 uppercase mb-1">{label}</p>
      {children}
    </div>
  )
}

const ACTION_BUTTONS = [
  { label: 'QUARANTINE + RECALIBRATE', action: 'quarantine_lot',        style: 'bg-red-600 hover:bg-red-700 text-white' },
  { label: 'MONITOR ONLY',             action: 'hold_lot',              style: 'bg-amber-500 hover:bg-amber-600 text-white' },
  { label: 'ESCALATE',                 action: 'escalate',              style: 'bg-blue-600 hover:bg-blue-700 text-white' },
  { label: 'REJECT',                   action: null,                    style: 'bg-slate-100 hover:bg-slate-200 text-slate-700' },
]

export default function RecommendationCard({ rawResponse, toolCalls, state, onAction }) {
  const [toast, setToast]       = useState(null)
  const [dismissed, setDismissed] = useState(false)
  const [sent, setSent]         = useState(null)

  const sections = parseSections(rawResponse)
  const confidencePct = extractConfidenceValue(sections['CONFIDENCE'] || '')

  // Pull equipment_id and lot_ids from tool call log
  const statusCall  = toolCalls.find(t => t.tool === 'get_equipment_status')
  const yieldCall   = toolCalls.find(t => t.tool === 'get_yield_metrics')
  const equipmentId = statusCall?.input?.equipment_id || ''
  const lotIds      = yieldCall?.input?.lot_ids || []

  if (dismissed) return null

  async function handleAction(btn) {
    if (!btn.action) { setDismissed(true); return }
    try {
      await axios.post(`${API}/action`, {
        action_type:  btn.action,
        equipment_id: equipmentId,
        lot_ids:      lotIds,
        rationale:    `Operator approved: ${btn.label} for ${equipmentId}`,
        operator_id:  'OP-CONSOLE',
      })
      setSent(btn.label)
      setToast(`Action recorded: ${btn.label}`)
      onAction?.({
        timestamp:    new Date().toISOString(),
        action_type:  btn.action,
        equipment_id: equipmentId,
        lot_ids:      lotIds,
        operator_id:  'OP-CONSOLE',
        status:       'approved',
      })
    } catch (e) {
      setToast('Error — check backend connection')
    }
  }

  return (
    <>
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Header bar */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-800">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
            <span className="text-xs font-bold tracking-widest text-slate-200 uppercase">
              Decision Required
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="mono text-[10px] text-slate-400">{state}</span>
            {confidencePct !== null && (
              <span className={`mono text-xs font-bold ${confidenceColor(confidencePct)}`}>
                {confidencePct}% conf
              </span>
            )}
          </div>
        </div>

        <div className="p-4 space-y-4">
          {/* FINDING */}
          {sections['FINDING'] && (
            <SectionBlock label="Finding" accent="border-red-400">
              <p className="text-sm text-slate-700 leading-relaxed">
                {sections['FINDING'].replace(/\*\*/g, '')}
              </p>
            </SectionBlock>
          )}

          {/* BLAST RADIUS */}
          {sections['BLAST RADIUS'] && (
            <SectionBlock label="Blast Radius" accent="border-amber-400">
              <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                {sections['BLAST RADIUS'].replace(/\*\*/g, '').replace(/[|]/g, '').replace(/^[-\s]+$/gm, '')}
              </p>
            </SectionBlock>
          )}

          {/* RECOMMENDED ACTION */}
          {sections['RECOMMENDED ACTION'] && (
            <SectionBlock label="Recommended Action" accent="border-blue-400">
              <p className="text-sm font-medium text-slate-800 leading-relaxed">
                {sections['RECOMMENDED ACTION'].replace(/\*\*/g, '')}
              </p>
            </SectionBlock>
          )}

          {/* UNCERTAINTY FLAGS */}
          {sections['UNCERTAINTY FLAGS'] && (
            <SectionBlock label="Uncertainty Flags" accent="border-slate-300">
              <BulletList text={sections['UNCERTAINTY FLAGS']} />
            </SectionBlock>
          )}

          {/* Action buttons */}
          {sent ? (
            <div className="flex items-center gap-2 pt-1">
              <svg className="w-4 h-4 text-emerald-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              <span className="text-sm text-emerald-700 font-medium">Committed: {sent}</span>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 pt-1">
              {ACTION_BUTTONS.map(btn => (
                <button
                  key={btn.label}
                  onClick={() => handleAction(btn)}
                  className={`
                    mono text-[11px] font-bold tracking-wide px-3 py-1.5 rounded
                    transition-colors duration-150 ${btn.style}
                  `}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
