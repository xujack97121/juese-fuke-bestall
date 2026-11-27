import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, Layers2 } from 'lucide-react'
import { projects } from '@/workbench/projects'
import '@/workbench/workbench.css'

export const Route = createFileRoute('/workbench')({
  staticData: { title: '爆款复刻', layout: 'workbench' },
  component: Workbench,
})

function Workbench() {
  return (
    <div className="wb" lang="zh-CN">
      <main className="wb-wrap wb-main">
        <div className="wb-intro"><div className="wb-kicker">AI内容 <span>/</span> REPLICA STUDIO</div>
          <h1>爆款复刻</h1><p>选择创作工具，或直接进入需要的素材分类。</p>
        </div>
        {projects.map((project, index) => <section className="wb-project" key={project.id} aria-labelledby={`${project.id}-title`}>
          <div className="wb-feature">
            <div className="wb-copy">
              <div className="wb-module"><Layers2 size={14} aria-hidden="true" /><span>工具 {String(index + 1).padStart(2, '0')}</span><i aria-hidden="true" /><span lang="en">{project.edition}</span></div>
              <h2 id={`${project.id}-title`}>{project.name}</h2><p>{project.description}</p>
              <Link className="wb-action" to={project.to} preload={false}>{project.action}<ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
            <div className="wb-board" aria-label="本地素材预览">
              <div className="wb-board-label" aria-hidden="true"><span>REFERENCE SHEET</span><span>FIG. {String(index + 1).padStart(2, '0')}</span></div>
              <div className="wb-prints">{project.previews.map(preview => <figure className="wb-print" key={preview.src}>
                <img src={preview.src} alt={preview.alt} width="150" height="185" />
                <figcaption><span>{preview.label}</span><small>{preview.reference}</small></figcaption>
              </figure>)}</div>
            </div>
          </div>
          <div className="wb-section-heading"><h3>快捷入口</h3><span lang="en">QUICK ACCESS</span><i aria-hidden="true" /></div>
          <nav className="wb-shortcuts" aria-label={`${project.name}快捷入口`}>{project.shortcuts.map(({ label, detail, to, icon: Icon }) => (
            <Link className="wb-shortcut" to={to} key={to} preload={false}>
              <span className="wb-icon"><Icon size={23} strokeWidth={1.6} aria-hidden="true" /></span><ArrowUpRight className="wb-arrow" size={16} aria-hidden="true" />
              <strong>{label}</strong><span className="wb-detail">{detail}</span>
            </Link>
          ))}</nav>
        </section>)}
      </main>
      <footer className="wb-wrap wb-footer"><span>Bestall <span aria-hidden="true">/</span> AI内容</span><span lang="en">REPLICA STUDIO</span></footer>
    </div>
  )
}
