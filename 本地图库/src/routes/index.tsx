import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Boxes, Radio, TrendingUp } from 'lucide-react'
import '@/workbench/workbench.css'

export const Route = createFileRoute('/')({ staticData: { title: '总控台', layout: 'workbench' }, component: ControlCenter })

function ControlCenter() {
  return <div className="wb" lang="zh-CN">
    <main className="wb-wrap wb-main wb-home" aria-label="总控台">
      <section aria-labelledby="projects-title"><div className="wb-section-heading"><h1 id="projects-title">我的项目</h1><span>PROJECTS / 03</span><i/></div>
        <div className="wb-feature mb-4"><div className="wb-copy"><div className="wb-module"><TrendingUp size={15}/>热点雷达 <i/> TREND RADAR</div>
          <h2>热点雷达</h2><p>追踪抖音热点榜，按关键词查找小红书笔记。</p>
          <Link className="wb-action" to="/radar">进入热点雷达 <ArrowRight size={17}/></Link>
        </div><div className="wb-board"><div className="wb-board-label"><span>PROJECT MAP</span><span>01 / 03</span></div>
          <div className="cc-map"><strong>热点雷达</strong><div><span>抖音热点 · 小红书笔记</span><small>话题排名 · 笔记搜索</small></div></div>
        </div></div>
        <div className="wb-feature mb-4"><div className="wb-copy"><div className="wb-module"><Radio size={15}/>获客线索 <i/> ACQUISITION</div>
          <h2>获客线索</h2><p>查询广告投流报表，向已配置的媒体渠道发布内容。</p>
          <Link className="wb-action" to="/leads">进入获客线索 <ArrowRight size={17}/></Link>
        </div><div className="wb-board"><div className="wb-board-label"><span>PROJECT MAP</span><span>02 / 03</span></div>
          <div className="cc-map"><strong>获客线索</strong><div><span>SEO · GEO</span><small>投流报表 · 内容发布 · 渠道配置</small></div></div>
        </div></div>
        <div className="wb-feature"><div className="wb-copy"><div className="wb-module"><Boxes size={15}/>AI内容 <i/> REPLICA STUDIO</div>
          <h2>爆款复刻</h2><p>从角色参考到创作配方，集中管理姿势、穿搭与人像素材。</p>
          <Link className="wb-action" to="/gallery">进入爆款复刻 <ArrowRight size={17}/></Link>
        </div><div className="wb-board"><div className="wb-board-label"><span>PROJECT MAP</span><span>03 / 03</span></div>
          <div className="cc-map"><strong>AI内容</strong><div><span>爆款复刻</span><small>角色素材库 · 角色合成台</small></div></div>
        </div></div></section>
    </main><footer className="wb-wrap wb-footer"><span>Bestall / 总控台</span><span lang="en">CONTROL CENTER</span></footer>
  </div>
}
