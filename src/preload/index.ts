import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { LeightApi } from '../shared/api'

const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)
const on = (channel: string) => (cb: (...a: never[]) => void) => {
  const h = (_e: IpcRendererEvent, ...a: unknown[]) => (cb as (...x: unknown[]) => void)(...a)
  ipcRenderer.on(channel, h)
  return () => void ipcRenderer.removeListener(channel, h)
}

const api = {
  limits: { get: call('limits:get'), onChanged: on('limits:changed') },
  app: { detectClaude: call('app:detectClaude'), copy: call('app:copy') },
  project: {
    open: call('project:open'),
    openPath: call('project:openPath'),
    gitInit: call('project:gitInit'),
    openWorkspace: call('project:openWorkspace'),
    setRepo: call('project:setRepo'),
    current: call('project:current'),
    listFiles: call('project:listFiles'),
  },
  sessions: {
    list: call('sessions:list'),
    create: call('sessions:create'),
    rename: call('sessions:rename'),
    restart: call('sessions:restart'),
    shell: call('sessions:shell'),
    close: call('sessions:close'),
    write: call('sessions:write'),
    resize: call('sessions:resize'),
    sendText: call('sessions:sendText'),
    buffer: call('sessions:buffer'),
    saved: call('sessions:saved'),
    save: call('sessions:save'),
    resume: call('sessions:resume'),
    deleteSaved: call('sessions:deleteSaved'),
    onData: on('sessions:data'),
    onState: on('sessions:state'),
    onRemoved: on('sessions:removed'),
  },
  changes: {
    list: call('changes:list'),
    diff: call('changes:diff'),
    onChanged: on('changes:changed'),
  },
  files: { read: call('files:read'), write: call('files:write'), show: call('files:show') },
  pr: { status: call('pr:status'), create: call('pr:create') },
  git: {
    status: call('git:status'),
    branches: call('git:branches'),
    switchBranch: call('git:switchBranch'),
    createBranch: call('git:createBranch'),
    setStaged: call('git:setStaged'),
    commit: call('git:commit'),
    pull: call('git:pull'),
    push: call('git:push'),
    openPr: call('git:openPr'),
    generate: call('git:generate'),
    getFormat: call('git:getFormat'),
    saveFormat: call('git:saveFormat'),
    formatSource: call('git:formatSource'),
  },
  review: { run: call('review:run') },
  duel: {
    get: call('duel:get'),
    onChanged: on('duel:changed'),
    diff: call('duel:diff'),
    keep: call('duel:keep'),
    keepFiles: call('duel:keepFiles'),
    merge: call('duel:merge'),
    discard: call('duel:discard'),
  },
  instructions: { get: call('instructions:get'), set: call('instructions:set') },
  templates: { get: call('templates:get'), set: call('templates:set') },
  skills: {
    list: call('skills:list'),
    defaults: call('skills:defaults'),
    setDefaults: call('skills:setDefaults'),
    always: call('skills:always'),
    setAlways: call('skills:setAlways'),
  },
  settings: { get: call('settings:get'), set: call('settings:set') },
} as unknown as LeightApi

contextBridge.exposeInMainWorld('leight', api)
