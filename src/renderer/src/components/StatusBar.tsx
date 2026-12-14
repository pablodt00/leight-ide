import { go } from '../actions'
import { groupSessions } from '../groups'
import { select, shallow, useStore } from '../store'
import { clampPct, level, limitText, summarize, tokenText } from '../statusbar'

function Bar(props: { pct: number; label: string }) {
  return (
    <span
      class={`bar ${level(props.pct)}`}
      role="meter"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.pct}
    >
      <i style={{ width: `${props.pct}%` }} />
    </span>
  )
}

// Only what changes and is worth a glance: context, usage limits, git when it needs action,
// and what the agents are doing.
export function StatusBar() {
  const s = useStore(
    (x) => ({
      sessions: x.sessions,
      selectedId: x.selectedId,
      limits: x.limits,
      ahead: x.gitStatus?.ahead ?? 0,
      behind: x.gitStatus?.behind ?? 0,
      notice: x.notice,
    }),
    shallow,
  )
  const sel = s.sessions.find((x) => x.id === s.selectedId)
  const groups = groupSessions(s.sessions)
  const waiting = groups.find((x) => x.state === 'waiting')
  const { working, waiting: nWaiting } = summarize(groups)
  const { ahead, behind } = s
  const lim = limitText(s.limits?.fiveHour, s.limits?.sevenDay)
  const ctx = clampPct(sel?.context)
  const five = clampPct(s.limits?.fiveHour?.used)
  const week = clampPct(s.limits?.sevenDay?.used)
  return (
    <footer>
      {sel && ctx !== null && (
        <span class="item muted" title={tokenText(sel.tokens)}>
          Context
          <Bar pct={ctx} label="Context used" />
          {Math.round(ctx)}%
        </span>
      )}
      {(five !== null || week !== null) && (
        <span class="item muted" title={lim.title}>
          {five !== null && (
            <>
              5h
              <Bar pct={five} label="5-hour usage limit used" />
              {Math.round(five)}%
            </>
          )}
          {lim.showWeek && week !== null && <span>· week {Math.round(week)}%</span>}
        </span>
      )}
      {ahead > 0 && (
        <button type="button" class="item link" onClick={() => go('git')}>
          ↑ {ahead} to push
        </button>
      )}
      {behind > 0 && (
        <button type="button" class="item link" onClick={() => go('git')}>
          ↓ {behind} behind
        </button>
      )}
      <span class="grow" />
      {s.notice && (
        <span class="item muted" role="status">
          {s.notice}
        </span>
      )}
      {working > 0 && <span class="item muted">{working} working</span>}
      {waiting && (
        <button
          type="button"
          class="item warn link"
          title={
            waiting.duelId
              ? `Agent duel “${waiting.title}” is waiting`
              : `Claude is waiting in “${waiting.title}”`
          }
          onClick={() => select(waiting.select)}
        >
          <span class="dot" />
          {nWaiting > 1 ? `${nWaiting} waiting` : `Waiting: ${waiting.title}`}
        </button>
      )}
    </footer>
  )
}
