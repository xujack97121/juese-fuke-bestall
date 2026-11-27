import { Link, useMatches } from '@tanstack/react-router'
import { useEffect } from 'react'
import wordmark from '@/assets/bestall-wordmark.png'
import './bestall.css'

const tabs = [
  { label: '总控台', to: '/' }, { label: '爆款雷达', to: '/radar' },
  { label: '获客线索', to: '/leads' }, { label: 'AI内容', to: '/ai-images' },
] as const
const aiTabs = [{ label: 'AI生图', to: '/ai-images' }, { label: '爆款复刻', to: '/workbench' }] as const

export function BestallHeader() {
  const match = useMatches({ select: matches => matches[matches.length - 1] })
  const current = match.routeId
  const ai = !['/', '/radar', '/leads', '__root__'].includes(current)
  const selected = ai ? '/ai-images' : current
  const sub = current === '/ai-images' ? current : '/workbench'
  useEffect(() => { document.title = `${match.staticData.title || '总控台'} · Bestall` }, [match.staticData.title])
  return <header className="bestall-header" lang="zh-CN">
    <div className="bestall-row"><div className="bestall-signature"><Link to="/" className="bestall-name" aria-label="Bestall 首页"><img src={wordmark} alt="Bestall" width={480} height={160} /></Link><span className="bestall-slogan">最好的一切，从AI开始</span></div>
      <nav className="bestall-tabs" aria-label="功能标签">{tabs.map(tab => <Link key={tab.to} to={tab.to} activeOptions={{exact:true}} preload={false}
        data-selected={selected === tab.to} aria-current={selected === tab.to ? 'location' : undefined}>{tab.label}</Link>)}</nav>
    </div>
    {ai && <div className="bestall-subrow"><nav aria-label="AI内容子标签">{aiTabs.map(tab => <Link key={tab.to} to={tab.to} preload={false} activeOptions={{exact:true}}
      data-selected={sub === tab.to} aria-current={sub === tab.to ? 'location' : undefined}>{tab.label}</Link>)}</nav></div>}
  </header>
}

export function EmptyModule() { return <main className="bestall-empty" aria-label="模块内容" /> }
