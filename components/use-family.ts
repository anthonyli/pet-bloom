'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { familyCode, FAMILY_DEVICE_LIMIT, type FamilyChild, type FamilyRecord, type FamilyView } from '@/lib/family'
import type { ScoreEffect } from '@/lib/types'
import { api, ApiError } from './use-garden'

const seenKey = 'pet-bloom.family.last-evaluation'
const pollInterval = 8000
type Issue = 'offline' | 'expired' | 'invalid' | 'incomplete' | 'origin' | null
type FamilyResponse = FamilyView | { children: FamilyChild[] }
const unauthorized = (error: unknown) => error instanceof ApiError && error.status === 401
const forbidden = (error: unknown) => error instanceof ApiError && error.status === 403

// The only persisted marker is an opaque evaluation ID. Never store a child,
// link, family session, score or reason in Web Storage.
function readMarker() {
  try { return localStorage.getItem(seenKey) } catch { return null }
}
function writeMarker(id: string | null) {
  try { if (id) localStorage.setItem(seenKey, id); else localStorage.removeItem(seenKey) } catch { /* Private browsing */ }
}

export function useFamily() {
  const [navigation, setNavigation] = useState('')
  const [lastResponse, setResponse] = useState<FamilyResponse | null>()
  const current = useRef<FamilyResponse | null>(null)
  const response = navigation ? undefined : lastResponse
  const view = !response || 'records' in response ? response : null
  const children = response?.children ?? []
  const [issue, setIssue] = useState<Issue>(null)
  const [busy, setBusy] = useState(false)
  const pendingLink = useRef('')
  const tabLink = useRef('')
  const [queue, setQueue] = useState<ScoreEffect[]>([])
  const seen = useRef<string[]>([])
  const serial = useRef(0)
  const reading = useRef<number | null>(null)
  const writing = useRef(false)
  const effect = queue[0]

  useEffect(() => {
    if (!effect) return
    const timer = window.setTimeout(() => setQueue(items => items[0] === effect ? items.slice(1) : items), 1800)
    return () => window.clearTimeout(timer)
  }, [effect])

  const accept = useCallback((data: FamilyResponse, changed: boolean) => {
    const previous = current.current
    current.current = data
    setResponse(data)
    setIssue(null)
    if (!('records' in data)) {
      // The selected child was revoked. Never choose a sibling implicitly.
      setQueue([])
      writeMarker(null)
      return false
    }
    const sameChild = !changed && previous && 'records' in previous && previous.children?.[0]?.key === data.children?.[0]?.key
    const last = data.records.findIndex(record => seen.current.includes(record.id))
    // On the first visit show just the latest event. After that play new
    // events in chronological order, dropping any which have been undone.
    const count = last >= 0 ? last : sameChild && !previous.records.length ? data.records.length : 1
    const fresh = data.records.slice(0, count).reverse().filter(record => !record.undone)
    const active = new Set(data.records.filter(record => !record.undone).map(record => record.id))
    setQueue(items => [
      ...(sameChild ? items.filter(item => active.has(item.id)) : []),
      ...fresh.map(({ id, points }) => ({ id, delta: points, key: id }))
    ])
    const newest = data.records[0]?.id ?? null
    if ((seen.current[0] ?? null) !== newest) {
      // Keep recent markers in memory so switching back doesn't replay an old score.
      if (newest) seen.current = [newest, ...seen.current.filter(id => !active.has(id))].slice(0, FAMILY_DEVICE_LIMIT)
      writeMarker(newest)
    }
    return true
  }, [])

  const reset = useCallback((error: Issue) => {
    current.current = null
    tabLink.current = ''
    pendingLink.current = ''
    seen.current = []
    writeMarker(null)
    setResponse(null)
    setQueue([])
    setIssue(error)
  }, [])

  const refresh = useCallback(async (mode: 'poll' | 'claim' | 'switch' | 'recover' = 'poll') => {
    if (reading.current === serial.current || (writing.current && mode === 'poll')) return false
    const request = ++serial.current
    reading.current = request
    try {
      // Keep the link in memory only for browsers that decline the session cookie.
      const readLink = () => api<FamilyView>('family/view', 'POST', { code: tabLink.current })
      const data = tabLink.current ? await readLink() : await api<FamilyResponse>('family').catch(error => {
        if (mode !== 'claim' || !unauthorized(error) || request !== serial.current) throw error
        tabLink.current = pendingLink.current
        return readLink()
      })
      return serial.current === request && accept(data, mode === 'claim' || mode === 'switch')
    } catch (error) {
      if (serial.current !== request) return false
      if (forbidden(error)) reset('origin')
      else if (unauthorized(error)) reset(mode === 'claim' ? 'invalid' : current.current ? 'expired' : null)
      else setIssue('offline')
      return false
    } finally {
      if (reading.current === request) reading.current = null
    }
  }, [accept, reset])

  const changeSession = useCallback(async (input?: string) => {
    if (writing.current) return false
    const code = input === undefined ? '' : familyCode(input)
    ++serial.current
    pendingLink.current = code
    if (input !== undefined && !code) {
      if (current.current) setIssue('incomplete')
      else reset('incomplete')
      return false
    }
    writing.current = true
    setBusy(true)
    setIssue(null)
    try {
      if (code) {
        await api('family', 'POST', { code })
        tabLink.current = ''
        setQueue([])
        const loaded = await refresh('claim')
        if (loaded) pendingLink.current = ''
        return loaded
      }
      await api('family', 'DELETE')
      reset(null)
      return true
    } catch (error) {
      const problem = forbidden(error) ? 'origin' : unauthorized(error) || (error instanceof ApiError && [400, 413].includes(error.status)) ? 'invalid' : 'offline'
      if (problem !== 'offline') pendingLink.current = ''
      if (current.current || problem === 'offline') setIssue(problem)
      else reset(problem)
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }, [refresh, reset])

  const switchChild = useCallback(async (key: string) => {
    if (writing.current || !current.current?.children?.some(child => child.key === key)) return false
    writing.current = true
    ++serial.current
    pendingLink.current = ''
    setBusy(true)
    setIssue(null)
    try {
      await api('family', 'PATCH', { key })
      tabLink.current = ''
      setQueue([])
      const loaded = await refresh('switch')
      return loaded && (!current.current?.children?.length || current.current.children[0].key === key)
    } catch (error) {
      if (unauthorized(error)) await refresh('recover')
      else setIssue(forbidden(error) ? 'origin' : 'offline')
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }, [refresh])

  const retry = useCallback(() => pendingLink.current ? changeSession(pendingLink.current) : refresh(), [changeSession, refresh])

  // A new private URL replaces the current page. If another cookie write is
  // in flight, hide its result and open the latest link as soon as it finishes.
  useEffect(() => {
    if (busy || !navigation) return
    current.current = null
    tabLink.current = ''
    setResponse(undefined)
    setQueue([])
    setNavigation('')
    void changeSession(navigation)
  }, [busy, navigation, changeSession])

  useEffect(() => {
    const readLink = () => {
      const hash = location.hash
      if (!hash.startsWith('#code=')) return false
      history.replaceState(history.state, '', location.pathname + location.search)
      ++serial.current
      setNavigation(hash)
      return true
    }
    const marker = readMarker()
    seen.current = marker ? [marker] : []
    // Only the active mount handles the URL, even with Strict Mode effect replay.
    let active = true
    queueMicrotask(() => { if (active && !readLink()) void refresh() })
    const resume = () => { if (current.current && !document.hidden) void refresh() }
    const timer = window.setInterval(resume, pollInterval)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('hashchange', readLink)
    return () => {
      active = false
      ++serial.current
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('hashchange', readLink)
    }
  }, [refresh])

  function replay(record: FamilyRecord) {
    const selected = current.current
    if (!selected || !('records' in selected) || !selected.records.some(row => row.id === record.id && !row.undone)) return
    window.scrollTo({ top: 0 })
    const repeat = { id: record.id, delta: record.points, key: `replay-${Date.now()}` }
    setQueue(previous => [repeat, ...previous.slice(1).filter(item => item.id !== record.id)])
  }

  return { view, children, busy, issue, effect, refresh, retry, changeSession, switchChild, replay }
}
