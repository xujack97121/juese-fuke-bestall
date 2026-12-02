import { Link, useMatches } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Settings } from 'lucide-react'
import { LanguageSwitch } from '@/components/common/LanguageSwitch'
import { t, useLang } from '@/i18n'
import wordmark from '@/assets/bestall-wordmark.png'
import './bestall.css'

const tabs = [
  { label: '总控台', to: '/' }, { label: '热点雷达', to: '/radar' },
  { label: '获客线索', to: '/leads' }, { label: 'AI内容', to: '/ai-images' },
] as const
const aiTabs = [{ label: 'AI生图', to: '/ai-images' }, { label: '爆款复刻', to: '/gallery' }] as const

export function BestallHeader() {
  const lang = useLang()
  const match = useMatches({ select: matches => matches[matches.length - 1] })
  const current = match.routeId
  const ai = !['/', '/radar', '/leads', '/model-settings', '__root__'].includes(current)
  const selected = ai ? '/ai-images' : current
  const sub = current === '/ai-images' ? current : '/gallery'
  const title = t(match.staticData.title || '总控台')
  useEffect(() => { document.title = `${title} · Bestall` }, [title])
  return <header className="bestall-header" lang={lang === 'zh' ? 'zh-CN' : 'en'}>
    <div className="bestall-signature">
      <Link to="/" className="bestall-name" aria-label={t('Bestall 首页')}><img src={wordmark} alt="Bestall" width={480} height={160} /></Link>
      <small className="bestall-slogan" lang="zh-CN">最好的一切，从AI开始</small>
    </div>
    <nav className="bestall-tabs" aria-label={t('功能标签')}>{tabs.map(tab => <Link key={tab.to} to={tab.to} activeOptions={{exact:true}} preload={false}
      data-selected={selected === tab.to} aria-current={selected === tab.to ? 'location' : undefined}>{t(tab.label)}</Link>)}</nav>
    {ai && <nav className="bestall-subtabs" aria-label={t('AI内容子标签')}>{aiTabs.map(tab => <Link key={tab.to} to={tab.to} preload={false} activeOptions={{exact:true}}
      data-selected={sub === tab.to} aria-current={sub === tab.to ? 'location' : undefined}>{t(tab.label)}</Link>)}</nav>}
    <div className="bestall-tools"><LanguageSwitch />
      <Link to="/model-settings" preload={false} className="bestall-settings-link" aria-label={t('设置')} title={t('全局设置')}><Settings size={17} /><span>{t('设置')}</span></Link>
    </div>
  </header>
}

export function EmptyModule() { return <main className="bestall-empty" aria-label="模块内容" /> }
