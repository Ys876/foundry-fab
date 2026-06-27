import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import RecommendationCard from './RecommendationCard'

const API = 'http://localhost:8000'

function UserBubble({ text }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[80%] bg-blue-600 text-white text-sm px-4 py-2.5 rounded-2xl rounded-br-sm shadow-sm">
        {text}
      </div>
    </div>
  )
}

function ThinkingBubble() {
  return (
    <div className="flex justify-start">
      <div className="bg-slate-100 px-4 py-3 rounded-2xl rounded-bl-sm flex items-center gap-1.5">
        {[0, 150, 300].map(d => (
          <span
            key={d}
            className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </div>
    </div>
  )
}

function StateTrail({ state }) {
  const STATES = [
    'ANOMALY_DETECTED',
    'ROOT_CAUSE_HYPOTHESIZED',
    'CONFLICT_CHECK',
    'RECOMMENDATION_GENERATED',
    'OPERATOR_REVIEWED',
  ]
  const idx = STATES.indexOf(state)
  return (
    <div className="flex items-center gap-1 mb-2 flex-wrap">
      {STATES.map((s, i) => (
        <span
          key={s}
          className={`
            mono text-[9px] font-bold tracking-wide px-1.5 py-0.5 rounded
            ${i < idx ? 'bg-slate-200 text-slate-500'
              : i === idx ? 'bg-blue-100 text-blue-700'
              : 'bg-transparent text-slate-300'}
          `}
        >
          {s.replace(/_/g, ' ')}
        </span>
      ))}
    </div>
  )
}

export default function OperatorChat({ onRecommendation, onAction }) {
  const [messages, setMessages] = useState([])
  const [input, setInput]       = useState('')
  const [loading, setLoading]   = useState(false)
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  async function send() {
    const query = input.trim()
    if (!query || loading) return
    setInput('')
    setMessages(prev => [...prev, { role: 'user', text: query }])
    setLoading(true)

    try {
      const { data } = await axios.post(`${API}/query`, { query })
      setMessages(prev => [...prev, { role: 'assistant', data }])
      onRecommendation?.(data)
    } catch (e) {
      setMessages(prev => [
        ...prev,
        { role: 'error', text: e?.response?.data?.detail || 'Backend error — is the server running?' },
      ])
    } finally {
      setLoading(false)
    }
  }

  function handleKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Column header */}
      <div className="px-5 py-3 border-b border-slate-200 bg-slate-50">
        <p className="text-xs font-bold tracking-widest text-slate-500 uppercase">Operator Console</p>
      </div>

      {/* Message history */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-center py-12">
            <div className="w-12 h-12 rounded-full bg-blue-50 flex items-center justify-center">
              <svg className="w-6 h-6 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round"
                  d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z"
                />
              </svg>
            </div>
            <div>
              <p className="text-sm font-medium text-slate-600">Query the decision engine</p>
              <p className="text-xs text-slate-400 mt-1">
                e.g. "E-07 health is degraded. Investigate PVD yield impact over the last 14 days."
              </p>
            </div>
          </div>
        )}

        {messages.map((msg, i) => {
          if (msg.role === 'user') return <UserBubble key={i} text={msg.text} />

          if (msg.role === 'error') return (
            <div key={i} className="flex justify-start">
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-2.5 rounded-xl max-w-[85%]">
                {msg.text}
              </div>
            </div>
          )

          // Assistant message with recommendation
          const { state, response, tool_calls } = msg.data
          return (
            <div key={i} className="space-y-2">
              <StateTrail state={state} />
              <RecommendationCard
                rawResponse={response}
                toolCalls={tool_calls}
                state={state}
                onAction={onAction}
              />
            </div>
          )
        })}

        {loading && <ThinkingBubble />}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div className="px-4 py-3 border-t border-slate-200 bg-white">
        <div className="flex gap-2 items-end">
          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKey}
            rows={2}
            disabled={loading}
            placeholder="Describe the anomaly or ask about an equipment ID…"
            className="
              flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50
              px-4 py-2.5 text-sm text-slate-800 placeholder-slate-400
              focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent
              disabled:opacity-50 leading-relaxed
            "
          />
          <button
            onClick={send}
            disabled={!input.trim() || loading}
            className="
              shrink-0 w-10 h-10 rounded-xl bg-blue-600 hover:bg-blue-700
              disabled:bg-slate-200 disabled:cursor-not-allowed
              flex items-center justify-center transition-colors duration-150
            "
          >
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
            </svg>
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mt-1.5 ml-1">Enter to send · Shift+Enter for newline</p>
      </div>
    </div>
  )
}
