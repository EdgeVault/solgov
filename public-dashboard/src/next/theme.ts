// Light/dark choice. Default is the device setting; a choice is remembered where storage is available.
// Key: sg-theme ('light' | 'dark', absent = device).
import { useCallback, useEffect, useState } from 'react'
import { transition } from './motion'

export type Theme = 'light' | 'dark'

const THEME_KEY = 'sg-theme'

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked (private mode, embedded views). The choice then lasts for this visit only.
  }
}

function deviceTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

// Runs when the module loads, before React paints, so a remembered choice never flashes the other theme.
export function applyStoredTheme() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const t = read(THEME_KEY)
  if (t === 'light' || t === 'dark') root.setAttribute('data-theme', t)
}

// Keeps the browser chrome (mobile address bar) in step with the page ground.
export function syncThemeColour() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const t = root.getAttribute('data-theme')
  const dark = t === 'dark' || (t !== 'light' && deviceTheme() === 'dark')
  const colour = dark ? '#12161c' : '#eceef0'
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.appendChild(meta)
  }
  meta.content = colour
}

applyStoredTheme()

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(() => {
    const t = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null
    return t === 'light' || t === 'dark' ? t : deviceTheme()
  })

  useEffect(() => {
    syncThemeColour()
  }, [theme])

  // Follow the device while no choice has been stored.
  useEffect(() => {
    let mq: MediaQueryList
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)')
    } catch {
      return
    }
    const onChange = () => {
      if (!document.documentElement.hasAttribute('data-theme')) setThemeState(mq.matches ? 'dark' : 'light')
    }
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  const setTheme = useCallback((t: Theme) => {
    write(THEME_KEY, t)
    transition(() => {
      document.documentElement.setAttribute('data-theme', t)
      setThemeState(t)
    }, 'theme', t)
  }, [])

  return { theme, setTheme }
}
