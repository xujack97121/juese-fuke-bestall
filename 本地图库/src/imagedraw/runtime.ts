import { generate, type Generation, type Provider } from './providers';
import { generateCharacterImage } from '../services/aiGenerator';
import { imageConnection, drawRestriction } from '../services/sharedImageConfig';
import { IMAGE_CONFIG_KEY, mergeStoredConfig } from '../store/studioConfig';
import { dataUrlToBlob } from '../lib/dataUrlToBlob';

type RecordImage = { id: string; task_id: string; file_path: string; created_at: string; prompt: string; workspace: string; model: string; blob: Blob };
type Store = 'providers' | 'images';
const databaseName = 'bestall-image-draw-v1';
const files = new Map<string, { blob: Blob; url: string }>();
const requests = new Map<string, AbortController>();
let database: Promise<IDBDatabase> | undefined;

function openDb() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(databaseName, 1);
    opening.onupgradeneeded = () => { for (const name of ['providers', 'images']) opening.result.createObjectStore(name, { keyPath: 'id' }); };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => { database = undefined; reject(opening.error); };
  });
}
async function inStore<T>(name: Store, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(name, mode);
    const request = operation(transaction.objectStore(name));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error || request.error || new Error('本机存储不可用'));
  });
}

function cache(path: string, blob: Blob) {
  if (!files.has(path)) files.set(path, { blob, url: URL.createObjectURL(blob) });
  return path;
}
function forget(path: string) {
  const file = files.get(path);
  if (file) URL.revokeObjectURL(file.url);
  files.delete(path);
}
function getBlob(path: string) {
  const file = files.get(path);
  if (!file) throw new Error('图片不可用，请重新导入');
  return file.blob;
}
export const convertFileSrc = (path: string) => files.get(path)?.url || '';
const extension = (blob: Blob) => ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' })[blob.type];
export const importFiles = (selected: File[]) => selected.filter(file => extension(file)).map(file => cache(`refs/${crypto.randomUUID()}.${extension(file)}`, file));

async function pickFiles() {
  return new Promise<string[]>(resolve => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp'; input.multiple = true;
    input.onchange = () => resolve(importFiles(Array.from(input.files || [])));
    input.oncancel = () => resolve([]);
    input.click();
  });
}
export function downloadImage(path: string) {
  getBlob(path);
  const link = document.createElement('a'); link.href = convertFileSrc(path); link.download = path.split('/').pop() || 'image.png'; link.click();
}
export function stopAll() { for (const controller of requests.values()) controller.abort(); }

async function overlay(image: Blob, options: NonNullable<Generation['poster_qr_overlay']>) {
  const base = await createImageBitmap(image);
  try {
    const qr = await createImageBitmap(getBlob(options.image_path));
    try {
      const width = base.width, height = base.height, unit = Math.min(width, height);
      const size = Math.round(unit * .18), margin = Math.round(unit * .05);
      const [vertical, horizontal] = options.position.split('-');
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d'); if (!context) throw new Error('当前环境无法合成海报');
      context.drawImage(base, 0, 0);
      context.imageSmoothingEnabled = false;
      context.drawImage(qr, horizontal === 'left' ? margin : horizontal === 'right' ? width-size-margin : (width-size)/2, vertical === 'top' ? margin : vertical === 'bottom' ? height-size-margin : (height-size)/2, size, size);
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('海报保存失败')), 'image/png'));
    } finally { qr.close(); }
  } finally { base.close(); }
}

async function run(job: Generation) {
  const controller = new AbortController(); requests.set(job.request_id, controller);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]);
  try {
    const config = readImageConfig(), provider = imageConnection(config);
    const restriction = drawRestriction(config.activeProvider);
    if (restriction) throw new Error(restriction);
    if (!provider.api_key || !provider.image_model) throw new Error('请先在全局设置中配置 AI 图片生成模型');
    if (provider.id !== job.provider_id || provider.image_model !== job.model) throw new Error('全局模型配置已更改，请刷新工作台后重试');
    const standardGpt = provider.id === 'gpt' && config.gptParams.endpointMode.startsWith('images_edits');
    const useStudioProtocol = provider.id === 'zhenlabs' || (provider.id === 'gpt' && (!standardGpt || (job.image_paths.length && config.gptParams.endpointMode === 'images_edits_json'))) ||
      (provider.id === 'gemini' && config.geminiParams.endpointMode === 'openai_chat') || (provider.id === 'qwen' && provider.base_url.includes('/services/aigc/'));
    let blob: Blob;
    if (useStudioProtocol) {
      const extraImages = await Promise.all(job.image_paths.map(async path => ({ name: path, id: path, url: await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('参考图读取失败')); reader.readAsDataURL(getBlob(path));
      }) })));
      const { imageUrl } = await generateCharacterImage({ config: { ...config, sendStitchedSheet: false }, prompt: job.prompt, signal, allowPromptOnly: true, imageSize: job.size ?? 'auto',
        recipe: { portrait: null, pose: null, costume: null, extraImages } });
      if (imageUrl.startsWith('data:image/')) blob = dataUrlToBlob(imageUrl);
      else {
        if (!/^https:\/\//i.test(imageUrl)) throw new Error('无效的图片地址');
        const result = await fetch(imageUrl, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!result.ok) throw new Error('图片下载失败');
        blob = await result.blob();
      }
    } else blob = await generate(provider, job, job.image_paths.map(getBlob), signal);
    if (!blob.size) throw new Error('供应商返回了空图片');
    const decoded = await createImageBitmap(blob); decoded.close();
    if (job.poster_qr_overlay) blob = await overlay(blob, job.poster_qr_overlay);
    signal.throwIfAborted();
    const id = crypto.randomUUID(); const file_path = `images/${id}.${extension(blob) || 'png'}`;
    const asset = { id, task_id: job.request_id, file_path, created_at: new Date().toISOString(), workspace: job.workspace, model: job.model, prompt: job.display_prompt || job.prompt };
    await inStore('images', 'readwrite', store => store.put({...asset, blob})); cache(file_path, blob);
    return { asset, task: { ...asset, id: job.request_id, status: 'succeeded' } };
  } catch (error) {
    if (controller.signal.aborted) throw new Error('生成已强制停止');
    if (signal.aborted) throw new Error('等待供应商超时，请先检查服务端任务状态');
    throw error;
  } finally { requests.delete(job.request_id); }
}

export function readImageConfig() {
  try { return mergeStoredConfig(JSON.parse(localStorage.getItem(IMAGE_CONFIG_KEY) || 'null')); }
  catch { return mergeStoredConfig(null); }
}
export const legacyDrawProfiles = () => inStore<Provider[]>('providers', 'readonly', store => store.getAll());

type Arguments = { input?: Generation; paths?: string[]; limit?: number; requestId?: string; assetId?: string };
async function dispatch(command: string, args: Arguments): Promise<unknown> {
  switch (command) {
    case 'generate_image': return run(args.input as Generation);
    case 'cancel_generation': return requests.get(args.requestId!)?.abort();
    case 'pick_material_images': return pickFiles();
    case 'import_material_images': return (args.paths || []).map(path => path.startsWith('refs/') ? path : cache(`refs/${crypto.randomUUID()}.${extension(getBlob(path)) || 'png'}`, getBlob(path)));
    case 'remove_material_images': return (args.paths || []).filter(path => path.startsWith('refs/')).forEach(forget);
    case 'list_generated_images': {
      const records = await inStore<RecordImage[]>('images', 'readonly', store => store.getAll());
      return records.sort((first, second) => second.created_at.localeCompare(first.created_at)).slice(0, args.limit || 800).map(({blob, ...record}) => {cache(record.file_path, blob); return record;});
    }
    case 'delete_generated_image_history': {
      const record = await inStore<RecordImage | undefined>('images', 'readonly', store => store.get(args.assetId!));
      if (!record) return false;
      await inStore('images', 'readwrite', store => store.delete(record.id)); forget(record.file_path); return true;
    }
    case 'clear_generated_image_history': {
      const count = await inStore('images', 'readonly', store => store.count());
      await inStore('images', 'readwrite', store => store.clear()); for (const path of files.keys()) if (path.startsWith('images/')) forget(path); return count;
    }
    default: throw new Error(`不支持的工作台操作：${command}`);
  }
}
export function invoke<T = void>(command: string, args: Arguments = {}): Promise<T> { return dispatch(command, args) as Promise<T>; }
