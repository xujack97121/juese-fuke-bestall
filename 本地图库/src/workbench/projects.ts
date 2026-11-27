import type { FileRoutesByFullPath } from '../routeTree.gen'
import { Blend, PersonStanding, ScanFace, Shirt, type LucideIcon } from 'lucide-react'
import stats from '../../local-data/stats.json'

type Destination = Exclude<keyof FileRoutesByFullPath, '/workbench'>
type Preview = { src: string; alt: string; label: string; reference: string }
type Shortcut = { label: string; detail: string; to: Destination; icon: LucideIcon }
type Project = {
  id: string; name: string; edition: string; description: string; action: string; to: Destination
  previews: Preview[]; shortcuts: Shortcut[]
}

const count = (name: keyof typeof stats.items) => stats.items[name].toLocaleString('zh-CN')

export const projects: Project[] = [{
  id: 'character-atlas', name: '角色素材库', edition: 'CHARACTER ATLAS', action: '进入素材库', to: '/gallery',
  description: '从动作、穿搭与人像开始，挑选参考素材，组合出你的角色配方。',
  previews: [
    { src: '/thumbs/full_single_P017_front.jpg', alt: '站立回眸的白模，正面视角', label: '姿势', reference: 'P017' },
    { src: '/thumbs/costume/AUT-0001.webp', alt: '酒红色女衫与棕色长裤穿搭', label: '服装', reference: 'AUT-0001' },
    { src: '/thumbs/portrait/f71f980dde3.webp', alt: '短发造型的正脸人像', label: '人像', reference: 'f71f980dde3' },
  ],
  shortcuts: [
    { label: '动作姿势', detail: `${count('动作姿势库')} 个视角`, to: '/poses', icon: PersonStanding },
    { label: '服装穿搭', detail: `${count('服装穿搭库')} 套穿搭`, to: '/costumes', icon: Shirt },
    { label: '人像颜值', detail: `${count('人像颜值库')} 张人像`, to: '/portraits', icon: ScanFace },
    { label: '角色合成台', detail: '组合参考图与导出拼图', to: '/studio', icon: Blend },
  ],
}]
