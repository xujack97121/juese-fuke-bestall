import type { Generation, Provider } from './providers';

const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async (text: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, text: string) {
  const secret = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', secret, encoder.encode(text));
}
export async function hunyuan(provider: Provider, job: Generation, images: string[], signal: AbortSignal): Promise<string> {
  const origin = new URL(provider.base_url).origin;
  if (!['https://aiart.tencentcloudapi.com', 'https://hunyuan.tencentcloudapi.com'].includes(origin)) throw new Error('混元签名仅限腾讯云官方服务地址');
  const host = new URL(origin).hostname, service = host.split('.')[0], aiart = service === 'aiart';
  const [id, key] = provider.api_key.trim().split(':'); if (!id || !key) throw new Error('请填写 SecretId:SecretKey');
  if (images.length > 1) throw new Error('混元编辑仅支持一张参考图');
  async function call(action: string, payload: object) {
    const body = JSON.stringify(payload), timestamp = Math.floor(Date.now()/1000), date = new Date(timestamp*1000).toISOString().slice(0,10);
    const scope = `${date}/${service}/tc3_request`, signed = 'content-type;host', type = 'application/json; charset=utf-8';
    const canonical = `POST\n/\n\ncontent-type:${type}\nhost:${host}\n\n${signed}\n${await digest(body)}`;
    const secret = await hmac(await hmac(await hmac(encoder.encode(`TC3${key}`), date), service), 'tc3_request');
    const sig = hex(await hmac(secret, `TC3-HMAC-SHA256\n${timestamp}\n${scope}\n${await digest(canonical)}`));
    const response = await fetch('/api/proxy', { method: 'POST', body, signal, headers: {
      'Content-Type': type, 'x-target-url': origin+'/', 'x-tc-action': action, 'x-tc-timestamp': String(timestamp), 'x-tc-region': 'ap-guangzhou', 'x-tc-version': aiart ? '2022-12-29' : '2023-09-01',
      Authorization: `TC3-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${signed}, Signature=${sig}`,
    }});
    const result = (await response.json()).Response;
    if (!response.ok || !result || result.Error) throw new Error(`腾讯云 ${action}：${result?.Error?.Code || '请求失败'}（HTTP ${response.status}）`);
    return result;
  }
  const lite = job.model.endsWith('-lite') && !images.length, rapid = job.model.endsWith('-2.0');
  const [width,height] = (job.size || '').split('x').map(Number), ratio = width/height;
  const resolution = width === height ? '1024:1024' : ratio < .65 ? (lite ? '1080:1920' : '720:1280') : ratio > 1.55 ? (lite ? '1920:1080' : '1280:720') : ratio < 1 ? '768:1024' : '1024:768';
  const common = { Prompt: job.prompt, LogoAdd: 0, ...(job.size && !(images.length && (ratio < .65 || ratio > 1.55)) && {Resolution: resolution}) };
  const image = images[0]?.split(',')[1];
  let result;
  if (lite || rapid) result = await call(lite || !aiart ? 'TextToImageLite' : 'TextToImageRapid', {...common, RspImgType: 'url', ...(image && {Image:{Base64:image}})});
  else {
    const task = await call(aiart ? 'SubmitTextToImageJob' : 'SubmitHunyuanImageJob', {...common, Num:1, Revise:1, ...(image && (aiart ? {Images:[image]} : {ContentImage:{ImageBase64:image}}))});
    if (!task.JobId) throw new Error('腾讯云没有返回任务编号');
    do {
      signal.throwIfAborted(); await new Promise(resolve => setTimeout(resolve, 3000));
      result = await call(aiart ? 'QueryTextToImageJob' : 'QueryHunyuanImageJob', {JobId:task.JobId});
      if (String(result.JobStatusCode) === '4') throw new Error('腾讯云生成任务失败');
    } while (String(result.JobStatusCode) !== '5');
  }
  const item = Array.isArray(result.ResultImage) ? result.ResultImage[0] : result.ResultImage;
  const value = typeof item === 'string' ? item : item?.Url || item?.URL || item?.Base64 || item?.ImageBase64;
  if (!value) throw new Error('腾讯云没有返回图片');
  return value;
}
