import { useEffect, useRef, useState } from 'preact/hooks'
import {
  commit,
  copyText,
  generate,
  pull,
  push,
  refreshFormatSource,
  setAllStaged,
  setStaged,
  stagedCount,
} from '../actions'
import { refreshGit, set, shallow, useStore, type FormatSource } from '../store'
import { PanelToggle, Splitter } from './Splitter'
import { Banner, Empty, Spinner } from './common'
import { statusColor } from './Changes'

const srcLabel: Record<FormatSource, string> = {
  project: 'your project format',
  repo: 'repository template',
  global: 'global format',
  default: 'default format',
}

export function GitView() {
  const s = useStore(
    (x) => ({
      project: x.project,
      gitStatus: x.gitStatus,
      gitBusy: x.gitBusy,
      gitInfo: x.gitInfo,
      prLink: x.prLink,
      gitError: x.errors.git,
      formatSource: x.formatSource,
      commitCollapsed: x.collapsed.commit,
      storeMsg: x.commitMessage,
      storePr: x.prText,
    }),
    shallow,
  )
  // The two texts live here while typing and go to the store on blur, on leaving the view and
  // before Generate/Commit: writing the store on every key re-rendered the whole app.
  const [msg, setMsg] = useState(s.storeMsg)
  const [pr, setPr] = useState(s.storePr)
  const latest = useRef({ msg, pr })
  latest.current = { msg, pr }
  useEffect(() => setMsg(s.storeMsg), [s.storeMsg])
  useEffect(() => setPr(s.storePr), [s.storePr])
  const flush = () => set({ commitMessage: latest.current.msg, prText: latest.current.pr })
  useEffect(() => {
    void refreshGit()
    void refreshFormatSource()
    return flush
  }, [])
  if (!s.project)
    return (
      <main class="pane grow">
        <Empty title="No project open" hint="Open a Git folder to commit changes." />
      </main>
    )
  const g = s.gitStatus
  const staged = stagedCount()
  const busy = s.gitBusy
  const ahead = g?.ahead ?? 0
  return (
    <>
      {!s.commitCollapsed && (
        <>
          <section class="pane commit-pane">
            <div class="head">
              <b>Commit</b>
              <span class="grow" />
              <button
                type="button"
                class="btn sm"
                disabled={!!busy || !g?.hasUpstream}
                onClick={() => void pull()}
                title={g?.hasUpstream === false ? 'No upstream branch' : undefined}
              >
                {busy === 'pull' ? 'Pulling…' : 'Pull'}
                {g && g.behind > 0 && ` ${g.behind}`}
              </button>
              <button
                type="button"
                class="btn sm"
                disabled={!!busy || (g?.hasUpstream === true && ahead === 0)}
                onClick={() => void push()}
              >
                {busy === 'push' ? 'Pushing…' : 'Push'}
                {ahead > 0 && ` ${ahead}`}
              </button>
              <PanelToggle id="commit" name="commit panel" side="left" />
            </div>
            <Banner area="git" />
            {s.gitInfo && !s.gitError && (
              <div class="banner info" role="status">
                <span class="banner-text trunc">{s.gitInfo.split('\n')[0]}</span>
                {s.prLink && (
                  <button
                    type="button"
                    class="btn sm"
                    title={s.prLink}
                    onClick={() => void window.leight.git.openPr(s.prLink!)}
                  >
                    Open PR
                  </button>
                )}
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Dismiss"
                  onClick={() => set({ gitInfo: null, prLink: null })}
                >
                  ×
                </button>
              </div>
            )}
            <div class="scroll">
              {!g ? (
                <div class="pad">
                  <Spinner />
                </div>
              ) : g.files.length === 0 ? (
                <p class="empty pad">No changes to commit.</p>
              ) : (
                <>
                  <div class="select-all">
                    <span class="muted">
                      {g.files.filter((f) => f.staged).length} of {g.files.length} selected
                    </span>
                    <span class="grow" />
                    <button
                      type="button"
                      class="btn sm"
                      disabled={!!busy || g.files.every((f) => f.staged)}
                      onClick={() => void setAllStaged(true)}
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      class="btn sm"
                      disabled={!!busy || !g.files.some((f) => f.staged)}
                      onClick={() => void setAllStaged(false)}
                    >
                      Select none
                    </button>
                  </div>
                  <ul class="files commit-files">
                    {g.files.map((f) => (
                      <li key={f.path}>
                        <label class="row mono">
                          <input
                            type="checkbox"
                            checked={f.staged}
                            onChange={(e) => void setStaged(f.path, e.currentTarget.checked)}
                          />
                          <span class={statusColor(f.status)} aria-label={`status ${f.status}`}>
                            {f.status}
                          </span>
                          <span class="trunc grow">{f.path}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div class="pad">
                <textarea
                  class="field mono msg"
                  aria-label="Commit message"
                  placeholder="Commit message"
                  value={msg}
                  onInput={(e) => setMsg(e.currentTarget.value)}
                  onBlur={flush}
                />
                <div class="between">
                  <button
                    type="button"
                    class="btn"
                    disabled={!!busy}
                    onClick={() => {
                      flush()
                      void generate('commit')
                    }}
                  >
                    {busy === 'genCommit' ? 'Generating…' : 'Generate message'}
                  </button>
                  <button
                    type="button"
                    class="btn pri"
                    disabled={!!busy || staged === 0 || !msg.trim()}
                    onClick={() => {
                      flush()
                      void commit()
                    }}
                  >
                    {busy === 'commit'
                      ? 'Committing…'
                      : `Commit ${staged} file${staged === 1 ? '' : 's'}`}
                  </button>
                </div>
              </div>
            </div>
          </section>
          <Splitter id="commit" dir={1} label="Resize the commit panel" />
        </>
      )}
      <section class="pane grow pr-pane">
        <div class="head">
          {s.commitCollapsed && <PanelToggle id="commit" name="commit panel" side="left" />}
          <b>Pull request</b>
          <span class="chip">{srcLabel[s.formatSource]}</span>
          <span class="grow" />
          <button
            type="button"
            class="btn sm"
            disabled={!!busy}
            onClick={() => {
              flush()
              void generate('pr')
            }}
          >
            {busy === 'genPr' ? 'Generating…' : 'Generate description'}
          </button>
          <button
            type="button"
            class="btn sm"
            disabled={!pr}
            onClick={() => void copyText(pr, 'Description copied')}
          >
            Copy
          </button>
        </div>
        {s.commitCollapsed && <Banner area="git" />}
        <textarea
          class="prtext mono"
          aria-label="Pull request description"
          placeholder="Generate a description, then edit it here."
          value={pr}
          onInput={(e) => setPr(e.currentTarget.value)}
          onBlur={flush}
        />
      </section>
    </>
  )
}
