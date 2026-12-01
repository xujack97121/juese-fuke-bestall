import { useLayoutEffect, useState } from 'react'

export type Theme = 'light' | 'dark' | 'system'

const storageKey = 'todaynew-admin:theme'
const legacyDrawKey = 'image-draw-ai-theme'
const isTheme = (value: string | null): value is Theme => value === 'light' || value === 'dark' || value === 'system'

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(storageKey)
    if (isTheme(saved)) return saved
    const legacy = localStorage.getItem(legacyDrawKey)
    if (isTheme(legacy)) {
      localStorage.setItem(storageKey, legacy)
      localStorage.removeItem(legacyDrawKey)
      return legacy
    }
  } catch { /* Storage may be unavailable in a private window. */ }
  return 'system'
}

export function useAppTheme() {
  const [theme, setMode] = useState<Theme>(readTheme)

  useLayoutEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setMode(readTheme())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  useLayoutEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const resolved = theme === 'system' ? media.matches ? 'dark' : 'light' : theme
      const root = document.documentElement
      root.classList.toggle('dark', resolved === 'dark')
      root.dataset.theme = resolved
      root.style.colorScheme = resolved
    }
    apply()
    if (theme !== 'system') return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])

  function setTheme(next: Theme) {
    setMode(next)
    try { localStorage.setItem(storageKey, next) } catch { /* Keep the in-memory selection. */ }
  }

  return { theme, setTheme }
}
