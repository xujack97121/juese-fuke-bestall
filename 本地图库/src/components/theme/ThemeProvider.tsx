import { createContext, useContext, type ReactNode } from 'react'
import { useAppTheme } from './useAppTheme'

const ThemeContext = createContext<ReturnType<typeof useAppTheme> | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = useAppTheme()
  return <ThemeContext value={preference}>{children}</ThemeContext>
}

// oxlint-disable-next-line react/only-export-components
export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme 必须在 ThemeProvider 内使用')
  return ctx
}
