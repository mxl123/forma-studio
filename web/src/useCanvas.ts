import { useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, message, type Detail } from './core.ts'
import type { Design } from './protoData'
import { mergeCanvas, equalDesign, type Collision, type Decision } from './canvasMerge.ts'

type Draft = { version: number; revision: number; author: string; design?: Design }
type Options = {
  enabled: boolean
  base: Detail
  onChange: (design: Design) => void
  onError: (e: unknown) => void
}
export type Conflict = { author: string; paths: Collision[]; base: Design; theirs: Design; revision: number }

export function useCanvas(options: Options) {
  const callbacks = useRef(options)
  callbacks.current = options
  const [issue, report] = useState('')
  const [conflict, ask] = useState<Conflict>()
  const [pending, syncing] = useState(false)
  const {
    enabled,
    base: { version, id },
  } = options
  const session = useMemo(
    () => createCanvasSession(options, callbacks, report, ask, syncing),
    [enabled, version, id],
  )
  useEffect(() => session.start(), [session])
  return { ...session, issue, conflict, pending }
}

export function createCanvasSession(
  options: Options,
  callbacks: { current: Options },
  report: (message: string) => void,
  ask: (conflict?: Conflict) => void,
  syncing: (pending: boolean) => void,
) {
  const {
    enabled,
    base: { id, version },
  } = options
  const initial = options.base.design
  const path = '/projects/' + id + '/canvas'
  let server = initial
  let local = initial
  let revision = 0
  let blocked: Conflict | undefined
  let timer: number | undefined
  let running: Promise<void> | undefined
  let active = false
  let retry = false
  let readNeeded = true
  let problem = ''
  const show = (design: Design) => {
    local = equalDesign(design, initial) ? initial : design
    callbacks.current.onChange(local)
  }
  const work = async () => {
    if (!active || blocked) return
    // The server checks version and revision under a write lock. Skip
    // speculative reads between local edits, but always pull after a
    // notification, a rejected write or an uncertain acknowledgement.
    if (readNeeded) {
      readNeeded = false
      const incoming = await api<Draft>(path + '?since=' + revision)
      if (!active) return
      if (incoming.version !== version) {
        window.dispatchEvent(new Event('forma:project'))
        throw new ApiError('项目已更新，请核对版本', 409)
      }
      if (incoming.design && incoming.revision > revision) {
        const merged = mergeCanvas(server, local, incoming.design)
        if (merged.conflicts.length) {
          blocked = {
            author: incoming.author,
            paths: merged.conflicts,
            base: server,
            theirs: incoming.design,
            revision: incoming.revision,
          }
          ask(blocked)
          return
        }
        server = incoming.design
        revision = incoming.revision
        if (!equalDesign(local, merged.design)) show(merged.design)
      }
    }
    if (!equalDesign(local, server)) {
      const sent = local
      const data = await api<Draft>(path, { baseVersion: version, revision, design: sent })
      if (!active) return
      revision = data.revision
      server = sent
    }
    syncing(!equalDesign(local, server))
    report((problem = ''))
  }
  const schedule = (delay = 80) => {
    if (!active || blocked) return
    if (running) {
      retry = true
      return
    }
    clearTimeout(timer)
    timer = window.setTimeout(pump, delay)
  }
  const pump = (): Promise<void> => {
    if (running) return running
    clearTimeout(timer)
    retry = false
    running = work()
      .catch((e) => {
        if (!active) return
        readNeeded = true
        if (e instanceof ApiError && e.status === 409 && e.message.includes('共享画布')) retry = true
        else {
          if (e instanceof ApiError && [403, 404].includes(e.status)) callbacks.current.onError(e)
          report((problem = message(e)))
        }
      })
      .finally(() => {
        running = undefined
        if (active && !blocked && (retry || (!problem && !equalDesign(local, server)))) schedule()
      })
    return running
  }
  const wake = () => {
    readNeeded = true
    schedule(20)
  }
  return {
    start() {
      ask(undefined)
      report('')
      syncing(false)
      if (!enabled) return
      active = true
      wake()
      const every = setInterval(() => {
        if (!document.hidden) wake()
      }, 6500)
      window.addEventListener('forma:canvas', wake)
      window.addEventListener('online', wake)
      document.addEventListener('visibilitychange', wake)
      return () => {
        active = false
        clearTimeout(timer)
        clearInterval(every)
        window.removeEventListener('forma:canvas', wake)
        window.removeEventListener('online', wake)
        document.removeEventListener('visibilitychange', wake)
      }
    },
    edit(design: Design) {
      show(design)
      if (enabled) {
        syncing(true)
        schedule(125)
      }
    },
    resolve(choice: Decision | Record<string, Decision>) {
      if (!blocked) return
      const merged = mergeCanvas(blocked.base, local, blocked.theirs, choice)
      if (typeof choice === 'object' && merged.conflicts.some((c) => !choice[c.path])) {
        blocked = { ...blocked, paths: merged.conflicts }
        ask(blocked)
        return
      }
      server = blocked.theirs
      revision = blocked.revision
      blocked = undefined
      ask(undefined)
      show(merged.design)
      wake()
    },
    async flush() {
      for (let i = 0; i < 6 && active && !blocked; i++) {
        if (running || readNeeded || problem || !equalDesign(local, server)) await pump()
        if (problem || blocked || !active) break
        if (!readNeeded && equalDesign(local, server)) return { revision, design: local }
      }
      throw new ApiError(problem || '请先解决画布冲突，等待同步完成', 503)
    },
    wake,
  }
}
