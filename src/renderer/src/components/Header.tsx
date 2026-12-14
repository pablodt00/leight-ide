import { Logo, Search } from '../icons'
import { BranchMenu } from './BranchMenu'
import { go } from '../actions'
import { openFolder, set, shallow, switchRepo, useStore, type View } from '../store'

const views: Array<{ id: View; name: string; key: string }> = [
  { id: 'agent', name: 'Agent', key: 'Ctrl 1' },
  { id: 'editor', name: 'Editor', key: 'Ctrl 2' },
  { id: 'git', name: 'Git', key: 'Ctrl 3' },
]

export function Header() {
  const s = useStore(
    (x) => ({ view: x.view, project: x.project, branch: x.gitStatus?.branch ?? x.project?.branch }),
    shallow,
  )
  const branch = s.branch
  return (
    <header>
      <div class="brand">
        <Logo />
        <b>Leight</b>
      </div>
      <nav class="seg" aria-label="Views">
        {views.map((v) => (
          <button
            type="button"
            key={v.id}
            class={s.view === v.id ? 'tab on' : 'tab'}
            aria-pressed={s.view === v.id}
            onClick={() => go(v.id)}
          >
            {v.name}
            <kbd>{v.key}</kbd>
          </button>
        ))}
      </nav>
      <div class="proj">
        <button
          type="button"
          class="proj-btn"
          onClick={() => void openFolder()}
          title="Open another folder"
        >
          <b>{s.project?.name ?? 'No project'}</b>
        </button>
        {s.project?.repos && (
          <select
            class="repo-select mono"
            aria-label="Repository"
            title="Repository that Git and branches act on"
            value={s.project.repo}
            onChange={(e) => void switchRepo(e.currentTarget.value)}
          >
            {s.project.repos.map((r) => (
              <option key={r} value={r}>
                {r.slice(s.project!.root.length + 1)}
              </option>
            ))}
          </select>
        )}
        {branch && <BranchMenu current={branch} />}
      </div>
      <button
        type="button"
        class="field search"
        onClick={() => set({ palette: true })}
        aria-label="Search or run a command"
      >
        <Search />
        <span class="lbl">Search or run a command</span>
        <kbd class="lbl">Ctrl Shift P</kbd>
      </button>
    </header>
  )
}
