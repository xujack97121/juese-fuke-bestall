import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { BookOpen, TrendingUp } from 'lucide-react'
import { DouyinBoard, NotesSearch } from '@/radar/Panels'
import '@/radar/radar.css'

export const Route = createFileRoute('/radar')({ staticData: { title: '热点雷达', layout: 'workbench' }, component: Radar })

function Radar() {
  const [panel, setPanel] = useState<'douyin' | 'xhs'>('douyin')
  const [opened, setOpened] = useState(false)
  return <main className="radar" lang="zh-CN" aria-label="热点雷达"><div className="radar-wrap">
    <nav aria-label="热点雷达子功能"><button aria-current={panel === 'douyin' ? 'page' : undefined} onClick={() => setPanel('douyin')}><TrendingUp size={19}/>抖音热点</button><button aria-current={panel === 'xhs' ? 'page' : undefined} onClick={() => { setOpened(true); setPanel('xhs') }}><BookOpen size={18}/>小红书笔记</button></nav>
    <section hidden={panel !== 'douyin'}><DouyinBoard /></section>
    {opened && <section hidden={panel !== 'xhs'}><NotesSearch active={panel === 'xhs'} /></section>}
  </div></main>
}
