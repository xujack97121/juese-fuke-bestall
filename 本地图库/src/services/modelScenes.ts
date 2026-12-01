import { modelRequest, readConnection, type ModelKind } from './modelConnections'

export const sceneLabels = {
  llm: 'LLM 模型', image: 'AI 图片生成模型', voice: '声音克隆模型', video: '视频生成模型',
} as const
export type ModelScene = keyof typeof sceneLabels

export function settingsSearch(search: Record<string, unknown>): { scene?: ModelScene } {
  if (search.scene === 'draw' || search.scene === 'studio') return { scene: 'image' }
  return typeof search.scene === 'string' && Object.hasOwn(sceneLabels, search.scene) ? { scene: search.scene as ModelScene } : {}
}

export function callModelScene(scene: ModelKind, payload: string | Record<string, unknown> | FormData, signal?: AbortSignal, expectedUrl?: string) {
  const connection = readConnection(scene)
  if (!connection) throw new Error(`请先在全局设置中配置${sceneLabels[scene]}。`)
  const request = modelRequest(scene, connection, payload, signal)
  if (expectedUrl && request.url !== expectedUrl) throw new Error('配置已更改，请刷新确认服务地址后重试。')
  return fetch(request)
}
