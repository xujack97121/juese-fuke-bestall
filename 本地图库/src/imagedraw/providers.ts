import { imageModelIds, relayOrigin, RELAY_BASE } from '../services/zhenlabs';
import { hunyuan } from './hunyuan';

export type Provider = { id: string; name: string; kind: string; base_url: string; api_key: string; enabled: boolean; useProxy?: boolean; capabilities?: string; text_model?: string | null; image_model?: string | null };
export type Generation = { provider_id: string; request_id: string; model: string; prompt: string; display_prompt: string; size: string | null; image_paths: string[]; workspace: string; poster_qr_overlay?: { image_path: string; position: string; size_ratio?: number; margin_ratio?: number } | null };
const official = new Set(['https://api.openai.com', 'https://ark.cn-beijing.volces.com', 'https://dashscope.aliyuncs.com', 'https://generativelanguage.googleapis.com', new URL(RELAY_BASE).origin]);

export function validate(provider: Provider) {
  if (!provider.id.trim() || !provider.api_key.trim()) throw new Error('请填写配置 ID 和 API Key');
  if (!relayOrigin(provider.base_url)) throw new Error('Base URL 必须是 HTTPS 地址，不能包含账号、查询参数或片段');
}

async function request(provider: Provider, path: string, body?: object, signal?: AbortSignal, extra?: Record<string, string>) {
  validate(provider);
  const target = `${provider.base_url.trim().replace(/\/+$/, '')}/${path}`;
  const proxy = provider.useProxy ?? official.has(new URL(target).origin);
  const headers = new Headers(extra);
  if (provider.kind === 'google-gemini') headers.set('x-goog-api-key', provider.api_key.trim());
  else headers.set('Authorization', `Bearer ${provider.api_key.trim()}`);
  if (proxy) headers.set('x-target-url', target);
  const form = body instanceof FormData;
  if (body && !form) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(proxy ? '/api/proxy' : target, { method: body ? 'POST' : 'GET', headers, body: form ? body : body && JSON.stringify(body), signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error' });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('无法连接供应商。请检查网络、Base URL，以及自定义服务是否允许跨域请求。');
  }
  const json = await response.json().catch(() => null);
  if (!response.ok || !json || json.error || json.code && json.message) {
    const detail = String(json?.error?.message || json?.message || response.statusText || '接口未返回 JSON');
    throw new Error(`HTTP ${response.status}：${detail.replaceAll(provider.api_key.trim(), '[隐藏]').replace(/data:image\/[^\s"']+/g, '[图片]').slice(0, 250)}`);
  }
  return json;
}

export async function models(provider: Provider, signal?: AbortSignal) {
  validate(provider);
  if (!['openai', 'openai-compatible', 'google-gemini', 'dashscope', 'volcengine-ark'].includes(provider.kind)) throw new Error('此接口不支持在线查询模型列表');
  const base = provider.base_url.replace(/\/+$/, '');
  const base_url = provider.kind === 'dashscope' ? base.replace(/\/api\/v1(?:\/services\/aigc\/.*)?$/, '/compatible-mode/v1') : base.replace(/\/images\/generations$/, '');
  const ids = new Set<string>(), tokens = new Set<string>();
  const native = provider.kind === 'google-gemini';
  let path = 'models';
  while (true) {
    const result = await request({ ...provider, base_url }, path, undefined, signal);
    const rows = native ? result.models : result.data;
    if (!Array.isArray(rows)) throw new Error('接口未返回图片模型目录，请检查服务地址和调用方式。');
    for (const id of imageModelIds(native ? rows.map(row => ({ ...row, id: typeof row?.name === 'string' ? row.name.replace(/^models\//, '') : row?.id })) : rows)) ids.add(id);
    const token = native && result.nextPageToken;
    if (!token) break;
    if (typeof token !== 'string' || tokens.has(token)) throw new Error('服务返回了无效的目录分页标记。');
    tokens.add(token); path = 'models?pageToken=' + encodeURIComponent(token);
  }
  return [...ids].map(id => ({ id }));
}

function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
}
const base64Blob = (data: string, mime = 'image/png') => new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))], { type: mime });

async function resultBlob(url: unknown, signal: AbortSignal) {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new Error('接口没有返回可用的图片');
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`图片下载失败：HTTP ${response.status}`);
  return response.blob();
}

export async function generate(provider: Provider, job: Generation, references: Blob[], signal: AbortSignal): Promise<Blob> {
  const { model, prompt, size } = job;
  const refData = () => Promise.all(references.map(dataURL));
  if (!model || !prompt.trim()) throw new Error('请选择模型并输入提示词');
  if (provider.kind === 'tencent-hunyuan') {
    const result = await hunyuan(provider, job, await refData(), signal);
    return /^https?:/i.test(result) ? resultBlob(result, signal) : base64Blob(result);
  }
  if (provider.kind === 'google-gemini') {
    const ratios: Record<string, string> = { '1024x1024': '1:1', '2048x2048': '1:1', '1536x1024': '3:2', '1024x1536': '2:3', '2048x1152': '16:9', '3840x2160': '16:9', '2160x3840': '9:16' };
    const parts = (await refData()).map((url, index) => ({ inlineData: { mimeType: references[index].type, data: url.split(',')[1] } }));
    const result = await request(provider, `models/${encodeURIComponent(model)}:generateContent`, { contents: [{ role: 'user', parts: [{ text: prompt }, ...parts] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(size && { imageConfig: { aspectRatio: ratios[size] } }) } }, signal);
    const image = result.candidates?.[0]?.content?.parts?.find((part: { inlineData?: unknown }) => part.inlineData)?.inlineData;
    if (!image?.data) throw new Error('Gemini 没有返回图片，请检查模型是否支持图片输出');
    return base64Blob(image.data, image.mimeType);
  }
  if (provider.kind === 'dashscope') {
    const sync = /^(qwen-image|z-image)/.test(model);
    const content = [...(await refData()).map(image => ({ image })), { text: prompt }];
    let result = await request(provider, `services/aigc/${sync ? 'multimodal-generation' : 'image-generation'}/generation`, { model, input: { messages: [{ role: 'user', content }] }, parameters: { n: 1, watermark: false, ...(size && { size: size.replace('x', '*') }) } }, signal, sync ? undefined : { 'x-dashscope-async': 'enable' });
    if (!sync) {
      const task = result.output?.task_id;
      if (!task) throw new Error('百炼没有返回任务编号');
      do {
        signal.throwIfAborted(); await new Promise(resolve => setTimeout(resolve, 2000));
        result = await request(provider, `tasks/${encodeURIComponent(task)}`, undefined, signal);
        if (!['PENDING', 'RUNNING', 'SUCCEEDED'].includes(result.output?.task_status)) throw new Error('百炼任务未成功：' + (result.output?.code || result.output?.task_status || '未知状态'));
      } while (result.output.task_status !== 'SUCCEEDED');
    }
    const url = result.output?.choices?.[0]?.message?.content?.find((item: {image?: string}) => item.image)?.image || result.output?.results?.[0]?.url;
    return resultBlob(url, signal);
  }
  const fields = { model, prompt, ...(size && {size}) };
  let payload: object; let endpoint = 'images/generations';
  if (provider.kind === 'volcengine-ark') {
    payload = { ...fields, response_format: 'b64_json', watermark: false, ...(references.length && { image: await refData() }) };
  } else if (['openai', 'openai-compatible'].includes(provider.kind)) {
    const format = /(?:^|\/)gpt-image/i.test(model) ? {} : { response_format: 'b64_json' };
    if (references.length) {
      endpoint = 'images/edits'; const form = new FormData();
      Object.entries({...fields, ...format}).forEach(([name, value]) => { if (value) form.set(name, value); });
      references.forEach((blob, index) => form.append(references.length === 1 ? 'image' : 'image[]', blob, `reference-${index+1}.${blob.type.split('/')[1]}`)); payload = form;
    } else payload = { ...fields, ...format, n: 1 };
  } else throw new Error('此供应商尚未接入嵌入版');
  const fullEndpoint = provider.kind === 'volcengine-ark' && provider.base_url.endsWith('/images/generations');
  const result = await request(fullEndpoint ? { ...provider, base_url: provider.base_url.slice(0, -'/images/generations'.length) } : provider, endpoint, payload, signal);
  return result.data?.[0]?.b64_json ? base64Blob(result.data[0].b64_json) : resultBlob(result.data?.[0]?.url, signal);
}
