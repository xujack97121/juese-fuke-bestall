import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Boxes } from 'lucide-react'
import '@/workbench/workbench.css'

export const Route = createFileRoute('/')({ staticData: { title: '总控台', layout: 'workbench' }, component: ControlCenter })

function ControlCenter() {
  return <div className="wb" lang="zh-CN">
    <main className="wb-wrap wb-main"><div className="wb-intro"><div className="wb-kicker">CONTROL CENTER / HOME</div>
      <h1>总控台</h1><p>从这里进入你的创作项目。</p></div>
      <section className="wb-project" aria-labelledby="projects-title"><div className="wb-section-heading"><h2 id="projects-title">我的项目</h2><span>PROJECTS / 01</span><i/></div>
        <div className="wb-feature"><div className="wb-copy"><div className="wb-module"><Boxes size={15}/>AI内容 <i/> REPLICA STUDIO</div>
          <h2>爆款复刻</h2><p>从角色参考到创作配方，集中管理姿势、穿搭与人像素材。</p>
          <Link className="wb-action" to="/workbench">进入爆款复刻 <ArrowRight size={17}/></Link>
        </div><div className="wb-board"><div className="wb-board-label"><span>PROJECT MAP</span><span>01 / 01</span></div>
          <div className="cc-map"><strong>AI内容</strong><div><span>爆款复刻</span><small>角色素材库 · 角色合成台</small></div></div>
        </div></div></section>
    </main><footer className="wb-wrap wb-footer"><span>Bestall / 总控台</span><span lang="en">CONTROL CENTER</span></footer>
  </div>
}
