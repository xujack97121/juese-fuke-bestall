import type { Provider } from './providers'

export const drawBindingKey = 'bestall.scene.draw.provider.v1'

export function activeDrawProvider(providers: Provider[], binding: string | null) {
  if (binding !== null) return providers.find(item => item.id === binding && item.enabled)
  return providers.find(item => item.id === 'default-openai' && item.enabled) ?? providers.find(item => item.enabled)
}

export function drawModel(provider: Provider) {
  if (provider.image_model?.trim()) return provider.image_model.trim()
  try {
    const capabilities = JSON.parse(provider.capabilities || '{}')
    const selected: string[] = capabilities.selected_image_models ?? []
    const catalog: { id: string }[] = capabilities.image_models ?? []
    return catalog.slice().reverse().find(item => !selected.length || selected.includes(item.id))?.id || ''
  } catch { return '' }
}
