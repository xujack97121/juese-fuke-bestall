import { useCallback, useMemo, useState } from 'react'
import { ModelCatalogPicker } from '@/components/common/ModelCatalogPicker'
import { getWorkflowControls, isBaseModelInput, parseParameterWorkflow, workflowIdentity } from '@/lib/comfyWorkflowParameters'
import { fetchComfyObjectInfo } from '@/services/aiGenerator'
import { useStudio } from '@/store/studioStore'

export function ComfyModelCatalog() {
  const { apiConfig, updateComfyUiParams } = useStudio()
  const { baseUrl, apiKey } = apiConfig.providers.comfyui, params = apiConfig.comfyuiParams
  const { workflowJson } = params
  const workflowId = useMemo(() => workflowIdentity(workflowJson), [workflowJson])
  const loaders = useMemo(() => Object.entries(parseParameterWorkflow(workflowJson) ?? {}).flatMap(([nodeId, node]) =>
    Object.entries(node.inputs).filter(([input, value]) => isBaseModelInput(input) && typeof value === 'string' && !node._meta?.studio?.hiddenInputs?.includes(input))
      .map(([input, value]) => ({ nodeId, input, key: `${nodeId}.${input}`, value: String(value), label: `${node._meta?.title ?? node.class_type} · ${nodeId}.${input}`, json: JSON.stringify({ [nodeId]: node }) }))), [workflowJson])
  const [slot, setSlot] = useState(''), loader = loaders.find(item => item.key === slot) ?? loaders[0]
  const load = useCallback(async (signal: AbortSignal) => {
    if (!loader) return []
    const schemas = await fetchComfyObjectInfo(baseUrl, apiKey, loader.json, signal)
    return getWorkflowControls(loader.json, schemas).find(control => control.key === loader.key)?.options?.filter((item): item is string => typeof item === 'string') ?? []
  }, [baseUrl, apiKey, loader])
  if (!loader) return <p>当前工作流没有可切换的基础模型节点，请在合成台导入含模型加载器的工作流。</p>
  const values = params.parameterOverrides?.workflowId === workflowId ? params.parameterOverrides.values : {}
  const byInput = params.modelSelections?.workflowId === workflowId ? params.modelSelections.byInput : {}
  return <div className="mc-catalog">
    <label>工作流模型节点<select value={loader.key} onChange={event => setSlot(event.target.value)}>
      {loaders.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
    <ModelCatalogPicker load={load} selected={byInput[loader.key]} current={String(values[loader.nodeId]?.[loader.input] ?? loader.value)}
      disabled={!baseUrl.trim()} button="获取图片模型" empty="此节点未返回可用的本机模型。" apply={(checked, model) => updateComfyUiParams({
        parameterOverrides: { workflowId, values: { ...values, [loader.nodeId]: { ...values[loader.nodeId], [loader.input]: model } } },
        modelSelections: { workflowId, byInput: { ...byInput, [loader.key]: checked } },
      })} />
  </div>
}
