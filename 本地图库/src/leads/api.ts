export async function leadsRequest<T>(action: string, body?: Record<string, unknown>): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/leads/${action}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { 'X-Bestall-Leads': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  } catch { throw new Error('无法连接本机服务。如果刚提交发布，请先到平台后台核实。') }
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('当前站点没有获客接口，请使用本地工作台或新版桌面端。')
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '请求失败，请重试。')
  return result
}
export const errorText = (error: unknown) => error instanceof Error ? error.message : '请求失败，请重试。'
