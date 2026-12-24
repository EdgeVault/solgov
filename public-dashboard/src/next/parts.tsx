// The pages that load on their own. A page is fetched when its link is pointed at or pressed, and the page on
// screen stays until the next one is ready, so moving between them never shows a half-empty page.
import { createElement, lazy, useState } from 'react'
import type { ComponentType } from 'react'

const from = {
  map: () => import('./Map'),
  drift: () => import('./Drift'),
  charts: () => import('./Charts'),
  use: () => import('./Use'),
  daos: () => import('./Daos'),
  outside: () => import('./Outside'),
  staked: () => import('./Staked'),
}
export type PartKey = keyof typeof from
type Any = ComponentType<any>
const got: Partial<Record<PartKey, Any>> = {}
const asked: Partial<Record<PartKey, Promise<{ default: Any }>>> = {}

function fetchPart(k: PartKey): Promise<{ default: Any }> {
  asked[k] ??= from[k]().then(
    (m) => {
      got[k] = m.default as Any
      return m as { default: Any }
    },
    (e) => {
      delete asked[k]
      throw e
    },
  )
  return asked[k]
}

const later = Object.fromEntries(Object.keys(from).map((k) => [k, lazy(() => fetchPart(k as PartKey))])) as unknown as Record<PartKey, Any>

// Null when nothing has to be fetched, otherwise the fetch to wait for.
export const need = (page: string): Promise<unknown> | null => (page in from && !got[page as PartKey] ? fetchPart(page as PartKey) : null)
export const warm = (page: string) => void need(page)?.catch(() => {})
export const warmAll = () => Object.keys(from).forEach(warm)

// The page itself, drawn at once when it is already here.
export function Part({ k, ...rest }: { k: PartKey } & Record<string, unknown>) {
  const [C] = useState<Any>(() => got[k] ?? later[k])
  return createElement(C, rest)
}

// Which of them an address opens.
export function pageAt(href: string): string {
  const s = href.replace(/[?#].*$/, '').split('/')[1] ?? ''
  return s === 'activity' || s === 'govwatch' ? 'use' : s === 'drift-2026' ? 'drift' : s === 'exploits' ? 'charts' : s
}
