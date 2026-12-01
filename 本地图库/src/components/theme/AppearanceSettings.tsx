import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from './ThemeProvider'

const options = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '日间模式', icon: Sun },
  { value: 'dark', label: '夜间模式', icon: Moon },
] as const

export function AppearanceSettings() {
  const { theme, setTheme } = useTheme()
  return <section className="mc-appearance" aria-labelledby="appearance-title">
    <div><h2 id="appearance-title">主题外观</h2><p>立即应用到所有页面和工作台。</p></div>
    <div className="mc-appearance-options" role="group" aria-labelledby="appearance-title">
      {options.map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={theme === value} onClick={() => setTheme(value)}>
        <Icon size={16} aria-hidden="true" />{label}
      </button>)}
    </div>
  </section>
}
