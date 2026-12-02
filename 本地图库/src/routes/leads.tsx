import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { BarChart3, MessagesSquare, Mail, Radio } from 'lucide-react'
import { errorText, leadsRequest } from '@/leads/api'
import { SeoPanel } from '@/leads/SeoPanel'
import { GeoPanel } from '@/leads/GeoPanel'
import type { Connections, Platform, PublicConfig } from '@/leads/model'
import '@/leads/leads.css'

export const Route = createFileRoute('/leads')({ staticData: { title: '获客线索', layout: 'workbench' }, component: Leads })

const tabs = [['SEO', BarChart3], ['GEO', Radio], ['互动评论', MessagesSquare], ['消息', Mail]] as const

function Leads() {
  const [tab, setTab] = useState<typeof tabs[number][0]>('SEO')
  const [connections, setConnections] = useState<Connections>({})
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    leadsRequest<Connections>('connections').then(next => { if (active) { setConnections(next); setReady(true) } })
      .catch(err => { if (active) setError(errorText(err)) })
    return () => { active = false }
  }, [attempt])
  const props = { connections, ready, onChange: (platform: Platform, config: PublicConfig | undefined) => {
    setConnections(current => ({ ...current, [platform]: config }))
  } }
  return <main className="ld" aria-label="获客线索" lang="zh-CN"><div className="ld-wrap">
    <nav className="ld-tabs" aria-label="获客线索板块">{tabs.map(([label, Icon]) => <button key={label} aria-current={tab === label ? 'page' : undefined} onClick={() => setTab(label)}><Icon size={17} />{label}</button>)}</nav>
    {(tab === 'SEO' || tab === 'GEO') && !ready && (error ? <p role="alert" className="ld-error">{error} <button onClick={() => { setError(''); setAttempt(value => value + 1) }}>重试</button></p> : <p role="status" className="ld-note">正在读取本机配置…</p>)}
    <div hidden={tab !== 'SEO'}><SeoPanel {...props} /></div><div hidden={tab !== 'GEO'}><GeoPanel {...props} /></div>
    {tab === '消息' && <section className="ld-empty" aria-label="个人微信接入"><Mail size={24} aria-hidden="true" /><strong>个人微信接入</strong>
      <p>{/^Win/i.test(navigator.platform) ? 'Windows 版暂未开放此功能。' : '此功能仅兼容 Windows 系统。'}</p>
    </section>}
  </div></main>
}
