import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactDOM from 'react-dom/client';
import { Bot as RobotOutlined, Image as PictureOutlined, QrCode as QrcodeOutlined, Settings as SettingOutlined, Square as StopOutlined } from 'lucide-react';
import { invoke, convertFileSrc, importFiles, downloadImage, stopAll } from './runtime';
import { IMAGE_CONFIG_KEY } from '../store/studioConfig';
import { PROVIDER_META } from '../services/aiGenerator';
import { drawRestriction, imageConnection } from '../services/sharedImageConfig';
import { readImageConfig } from './runtime';
import { useAppTheme } from '../components/theme/useAppTheme';
import appLogo from './assets/logo.png';
import './styles.css';

type ImageAssetResult = {
  id: string;
  file_path: string;
  display_path?: string | null;
  source_type?: string;
  created_at?: string;
};

type GenerateImageOutput = {
  task: {
    id: string;
    prompt: string;
    created_at: string;
    workspace: string;
    status: string;
  };
  asset: ImageAssetResult;
};

type SessionImage = {
  id: string;
  task_id?: string;
  file_path: string;
  display_path?: string | null;
  prompt: string;
  created_at: string;
  workspace?: WorkspacePage;
};

type GeneratedImageRecord = {
  id: string;
  task_id: string;
  file_path: string;
  display_path?: string | null;
  prompt: string;
  model: string;
  size?: string | null;
  quality?: string | null;
  source_type: string;
  created_at: string;
  workspace: string;
};

type ImageDateGroup = {
  key: string;
  label: string;
  images: SessionImage[];
};

type GenerationStep = {
  label: string;
  status: 'pending' | 'active' | 'done' | 'error';
};

type WorkspacePage = 'generate' | 'poster';

type QrPositionValue =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

function formatError(error: unknown) {
  const message =
    typeof error === 'string' ? error : error instanceof Error ? error.message : JSON.stringify(error);
  if (message.includes('生成已强制停止')) {
    return '生成已强制停止';
  }
  if (
    message.includes('rate_limit_exceeded') ||
    message.includes('Rate limit reached') ||
    message.includes('input-images per min')
  ) {
    return 'OpenAI 图像接口触发限流。通常是当前组织/中转分组的分钟额度刚好用满；请稍等几秒再试，或减少同时生成数量/参考图数量。';
  }
  if (message.includes('502 Bad Gateway') || message.includes('upstream_error')) {
    return '上游模型服务返回 502。通常是中转站或模型供应商临时失败，不是本地程序错误；可以换模型、降低分辨率，或稍后/换供应商重试。';
  }
  if (message.includes('503') || message.includes('504')) {
    return '上游模型服务暂时不可用或超时。可以稍后重试，或切换模型/供应商。';
  }
  return message;
}

function isErrorStatus(message: string) {
  return message.includes('失败') || message.includes('为空') || message.startsWith('请先');
}

function imageDisplayPath(image: Pick<SessionImage, 'file_path' | 'display_path'>) {
  return image.display_path || image.file_path;
}

function normalizeWorkspace(value?: string | null): WorkspacePage {
  return value === 'poster' ? 'poster' : 'generate';
}

function imageDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function imageDateKey(value: string) {
  const date = imageDate(value);
  if (!date) return 'unknown';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function imageDateLabel(key: string) {
  if (key === 'unknown') return '未知日期';
  const [yearValue, monthValue, dayValue] = key.split('-').map(Number);
  const date = new Date(yearValue, monthValue - 1, dayValue);
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dateStart = date.getTime();
  const dayDiff = Math.round((todayStart - dateStart) / 86_400_000);
  const suffix = `${monthValue}月${dayValue}日`;
  if (dayDiff === 0) return `今天 · ${suffix}`;
  if (dayDiff === 1) return `昨天 · ${suffix}`;
  return yearValue === today.getFullYear() ? suffix : `${yearValue}年${suffix}`;
}

function formatImageTime(value: string) {
  const date = imageDate(value);
  if (!date) return value;
  return date.toLocaleString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    day: '2-digit',
  });
}

function groupImagesByDate(images: SessionImage[]): ImageDateGroup[] {
  const groups = new Map<string, ImageDateGroup>();
  for (const image of images) {
    const key = imageDateKey(image.created_at);
    const existing = groups.get(key);
    if (existing) {
      existing.images.push(image);
    } else {
      groups.set(key, {
        key,
        label: imageDateLabel(key),
        images: [image],
      });
    }
  }
  return Array.from(groups.values());
}

const initialGenerationSteps: GenerationStep[] = [
  { label: '检查配置', status: 'pending' },
  { label: '提交任务', status: 'pending' },
  { label: '等待模型返回', status: 'pending' },
  { label: '保存到本机图库', status: 'pending' },
  { label: '更新结果列表', status: 'pending' },
];

const imageCountOptions = [1, 2, 3, 4, 5];
const qrPositionOptions: Array<{ value: QrPositionValue; label: string }> = [
  { value: 'top-left', label: '左上' },
  { value: 'top-center', label: '上中' },
  { value: 'top-right', label: '右上' },
  { value: 'middle-left', label: '中左' },
  { value: 'middle-center', label: '居中' },
  { value: 'middle-right', label: '中右' },
  { value: 'bottom-left', label: '左下' },
  { value: 'bottom-center', label: '下中' },
  { value: 'bottom-right', label: '右下' },
];
const imageSizeOptions = [
  { value: 'auto', label: 'auto', aspectRatio: 'auto', shape: 'auto' },
  { value: '1024x1024', label: '1024x1024', aspectRatio: '1:1', shape: 'square' },
  { value: '1536x1024', label: '1536x1024', aspectRatio: '3:2', shape: 'landscape' },
  { value: '1024x1536', label: '1024x1536', aspectRatio: '2:3', shape: 'portrait' },
  { value: '2048x2048', label: '2048x2048', aspectRatio: '1:1', shape: 'square' },
  { value: '2048x1152', label: '2048x1152', aspectRatio: '16:9', shape: 'wide' },
  { value: '3840x2160', label: '3840x2160', aspectRatio: '16:9', shape: 'wide' },
  { value: '2160x3840', label: '2160x3840', aspectRatio: '9:16', shape: 'tall' },
];


function getAspectRatioForSize(value: string) {
  return imageSizeOptions.find((option) => option.value === value)?.aspectRatio ?? 'auto';
}

function normalizeImageSize(value: string) {
  return imageSizeOptions.some((option) => option.value === value) ? value : imageSizeOptions[0].value;
}

const referenceMentionPattern = /@参考图\s*([1-9]\d*)/g;

type ReferenceMentionRange = {
  end: number;
  index: number;
  start: number;
  text: string;
};

type PromptHighlightPart = {
  isReferenceMention: boolean;
  text: string;
};

type ReferenceMentionPopoverPosition = {
  left: number;
  maxHeight: number;
  top: number;
  width: number;
};

function referenceMentionIndexes(value: string) {
  return Array.from(value.matchAll(referenceMentionPattern), (match) => Number(match[1]));
}

function referenceMentionRanges(value: string): ReferenceMentionRange[] {
  return Array.from(value.matchAll(referenceMentionPattern), (match) => {
    const start = match.index ?? 0;
    return {
      end: start + match[0].length,
      index: Number(match[1]),
      start,
      text: match[0],
    };
  });
}

function referenceMentionCounts(value: string) {
  const counts = new Map<number, number>();
  referenceMentionIndexes(value).forEach((index) => {
    counts.set(index, (counts.get(index) ?? 0) + 1);
  });
  return counts;
}

function removedReferenceMentionIndexes(previousValue: string, nextValue: string) {
  const previousCounts = referenceMentionCounts(previousValue);
  const nextCounts = referenceMentionCounts(nextValue);
  return Array.from(previousCounts.keys())
    .filter((index) => (nextCounts.get(index) ?? 0) === 0)
    .sort((a, b) => a - b);
}

function rewriteReferenceMentionsAfterRemovedIndexes(value: string, removedIndexes: number[]) {
  if (removedIndexes.length === 0) return value;

  const sortedRemovedIndexes = Array.from(new Set(removedIndexes)).sort((a, b) => a - b);
  const removedIndexSet = new Set(sortedRemovedIndexes);
  return value.replace(referenceMentionPattern, (_match, index) => {
    const originalIndex = Number(index);
    if (removedIndexSet.has(originalIndex)) return '';

    const shift = sortedRemovedIndexes.filter((removedIndex) => removedIndex < originalIndex).length;
    return `@参考图${originalIndex - shift}`;
  });
}

function promptHighlightParts(value: string, referenceCount: number): PromptHighlightPart[] {
  const ranges = referenceMentionRanges(value);
  const parts: PromptHighlightPart[] = [];
  let cursor = 0;

  ranges.forEach((range) => {
    if (range.start > cursor) {
      parts.push({ isReferenceMention: false, text: value.slice(cursor, range.start) });
    }
    parts.push({ isReferenceMention: range.index <= referenceCount, text: range.text });
    cursor = range.end;
  });

  if (cursor < value.length) {
    parts.push({ isReferenceMention: false, text: value.slice(cursor) });
  }

  return parts.length > 0 ? parts : [{ isReferenceMention: false, text: ' ' }];
}

function linkedReferenceDeletionRange(
  value: string,
  start: number,
  end: number,
  key: string,
) {
  const ranges = referenceMentionRanges(value);
  if (start === end) {
    return ranges.find((range) =>
      key === 'Backspace'
        ? range.start < start && start <= range.end
        : range.start <= start && start < range.end,
    ) ?? null;
  }

  let nextStart = start;
  let nextEnd = end;
  let changed = true;
  while (changed) {
    changed = false;
    ranges.forEach((range) => {
      const overlaps = range.start < nextEnd && range.end > nextStart;
      if (!overlaps) return;
      if (range.start < nextStart) {
        nextStart = range.start;
        changed = true;
      }
      if (range.end > nextEnd) {
        nextEnd = range.end;
        changed = true;
      }
    });
  }

  return nextStart !== start || nextEnd !== end
    ? { end: nextEnd, index: 0, start: nextStart, text: value.slice(nextStart, nextEnd) }
    : null;
}

function invalidReferenceMentionIndex(value: string, referenceCount: number) {
  return referenceMentionIndexes(value).find((index) => index > referenceCount);
}

function buildPromptForReferenceImages(value: string, referenceCount: number) {
  if (referenceCount === 0 || referenceMentionIndexes(value).length === 0) {
    return value;
  }

  const normalizedPrompt = value.replace(referenceMentionPattern, (_match, index) => `Image ${Number(index)}`);
  const referenceLines = Array.from(
    { length: referenceCount },
    (_item, index) => `Image ${index + 1}: attached reference image ${index + 1}.`,
  );

  return [
    'Reference images are attached in this exact order:',
    ...referenceLines,
    'When the user instruction mentions Image N, use the Nth attached reference image.',
    '',
    'User instruction:',
    normalizedPrompt,
  ].join('\n');
}

function activeReferenceMention(value: string, cursor: number) {
  const beforeCursor = value.slice(0, cursor);
  const start = beforeCursor.lastIndexOf('@');
  if (start === -1) return null;

  const query = beforeCursor.slice(start + 1);
  if (query.includes('@') || /\s/.test(query)) return null;
  if (query && !'参考图'.startsWith(query) && !/^参考图[1-9]\d*$/.test(query)) return null;

  return { start, end: cursor, query };
}

function createRequestId() {
  return window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const materialImageExtensions = new Set(['png', 'jpg', 'jpeg', 'webp']);

function isMaterialImagePath(path: string) {
  const cleanPath = path.split(/[?#]/)[0] ?? path;
  const extension = cleanPath.split('.').pop()?.toLowerCase();
  return extension ? materialImageExtensions.has(extension) : false;
}

function qrPositionLabel(value: QrPositionValue) {
  return qrPositionOptions.find((option) => option.value === value)?.label ?? '右下';
}

function readImageDimensions(path: string) {
  return new Promise<{ height: number; width: number } | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ height: image.naturalHeight, width: image.naturalWidth });
    image.onerror = () => resolve(null);
    image.src = convertFileSrc(path);
  });
}

async function qrCodeAspectWarning(path: string) {
  const dimensions = await readImageDimensions(path);
  if (!dimensions || dimensions.width === 0 || dimensions.height === 0) {
    return '建议使用 1:1 图片';
  }
  const ratio = dimensions.width / dimensions.height;
  return ratio >= 0.95 && ratio <= 1.05
    ? ''
    : `当前 ${dimensions.width}x${dimensions.height}，建议使用 1:1 图片`;
}

function App() {
  const [activeWorkspacePage, setActiveWorkspacePage] = useState<WorkspacePage>('generate');
  const [config, setConfig] = useState(readImageConfig);
  const provider = imageConnection(config);
  const selectedImageModel = provider.image_model || '';
  const [prompt, setPrompt] = useState('');
  const [imageSize, setImageSize] = useState('auto');
  const [imageCount, setImageCount] = useState(1);
  const [status, setStatus] = useState('准备就绪');
  useAppTheme();
  const [isBusy, setIsBusy] = useState(false);
  const [activeGenerationRequestIds, setActiveGenerationRequestIds] = useState<string[]>([]);
  const [isCountPickerOpen, setIsCountPickerOpen] = useState(false);
  const [isSizePickerOpen, setIsSizePickerOpen] = useState(false);
  const [isClearHistoryOpen, setIsClearHistoryOpen] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);
  const isGenerationRunningRef = useRef(false);
  const paramsRef = useRef<HTMLDivElement | null>(null);
  const materialDragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const materialCardRefs = useRef(new Map<string, HTMLElement>());
  const materialDropZoneRef = useRef<HTMLDivElement | null>(null);
  const materialDropHoverRef = useRef(false);
  const promptInputWrapRef = useRef<HTMLDivElement | null>(null);
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [previewImage, setPreviewImage] = useState<SessionImage | null>(null);
  const [sessionImages, setSessionImages] = useState<SessionImage[]>([]);
  const [materialPaths, setMaterialPaths] = useState<string[]>([]);
  const [draggedMaterialPath, setDraggedMaterialPath] = useState<string | null>(null);
  const [dragOverMaterialPath, setDragOverMaterialPath] = useState<string | null>(null);
  const [materialDragOffset, setMaterialDragOffset] = useState({ x: 0, y: 0 });
  const [isMaterialDropActive, setIsMaterialDropActive] = useState(false);
  const [promptScrollTop, setPromptScrollTop] = useState(0);
  const [referenceMentionRange, setReferenceMentionRange] = useState<ReturnType<typeof activeReferenceMention>>(null);
  const [referenceMentionPopoverPosition, setReferenceMentionPopoverPosition] =
    useState<ReferenceMentionPopoverPosition | null>(null);
  const [activeReferenceMentionOptionIndex, setActiveReferenceMentionOptionIndex] = useState(0);
  const [generationSteps, setGenerationSteps] = useState<GenerationStep[]>(initialGenerationSteps);
  const [qrCodePath, setQrCodePath] = useState<string | null>(null);
  const [qrCodeWarning, setQrCodeWarning] = useState('');
  const [qrPosition, setQrPosition] = useState<QrPositionValue>('bottom-right');
  const imageAspectRatio = getAspectRatioForSize(imageSize);
  const selectedSizeOption =
    imageSizeOptions.find((option) => option.value === imageSize) ?? imageSizeOptions[0];
  const activeProviderName = PROVIDER_META[config.activeProvider].name;
  const activeMode = materialPaths.length > 0 ? '图像编辑' : '文生图';
  const isPosterPage = activeWorkspacePage === 'poster';
  const workspaceTitle = isPosterPage ? '海报工作台' : '文生图工作台';
  const composeTitle = isPosterPage ? '海报' : activeMode;
  const visibleSessionImages = sessionImages.filter((image) =>
    (image.workspace ?? 'generate') === activeWorkspacePage,
  );
  const visibleImageGroups = groupImagesByDate(visibleSessionImages);
  const resultNoun = isPosterPage ? '海报' : '生成';
  const isQrPlacementEnabled = Boolean(qrCodePath);
  const quickMeta = isPosterPage && isQrPlacementEnabled
    ? `${imageAspectRatio} / ${imageSize} / ${imageCount} 张 / 二维码${qrPositionLabel(qrPosition)}`
    : `${imageAspectRatio} / ${imageSize} / ${imageCount} 张`;
  const referenceMentionOptions = materialPaths
    .map((path, index) => ({ path, index: index + 1 }))
    .filter(({ index }) => {
      const query = referenceMentionRange?.query ?? '';
      return query === '' || `参考图${index}`.startsWith(query);
    });
  const activeReferenceMentionOption =
    referenceMentionOptions[activeReferenceMentionOptionIndex] ?? referenceMentionOptions[0];

  function setStep(index: number, status: GenerationStep['status']) {
    setGenerationSteps((steps) =>
      steps.map((step, stepIndex) => (stepIndex === index ? { ...step, status } : step)),
    );
  }

  function startStep(index: number) {
    setGenerationSteps((steps) =>
      steps.map((step, stepIndex) => {
        if (stepIndex < index) return { ...step, status: 'done' };
        if (stepIndex === index) return { ...step, status: 'active' };
        return { ...step, status: 'pending' };
      }),
    );
  }

  function closeParamPickers() {
    setIsCountPickerOpen(false);
    setIsSizePickerOpen(false);
  }

  function switchWorkspacePage(page: WorkspacePage) {
    setActiveWorkspacePage(page);
    closeParamPickers();
  }

  function clearPrompt() {
    if (isBusy) return;
    const hasReferenceMention = referenceMentionIndexes(prompt).length > 0;
    if (hasReferenceMention && materialPaths.length > 0) {
      cleanupMaterialImages(materialPaths);
      setMaterialPaths([]);
    }
    setPrompt('');
    setReferenceMentionRange(null);
    setActiveReferenceMentionOptionIndex(0);
    setPromptScrollTop(0);
    setStatus('已清除提示词');
    window.requestAnimationFrame(() => {
      if (!promptTextareaRef.current) return;
      promptTextareaRef.current.scrollTop = 0;
      promptTextareaRef.current.focus();
    });
  }

  function updatePrompt(value: string, cursor: number) {
    let nextPrompt = value;
    const promptMentionCount = referenceMentionIndexes(prompt).length;
    const nextMentionCount = referenceMentionIndexes(value).length;
    const removedIndexes =
      nextMentionCount < promptMentionCount
        ? removedReferenceMentionIndexes(prompt, value).filter((index) => index <= materialPaths.length)
        : [];

    if (removedIndexes.length > 0) {
      const removedIndexSet = new Set(removedIndexes);
      const removedPaths = materialPaths.filter((_path, index) => removedIndexSet.has(index + 1));
      setMaterialPaths((current) => current.filter((_path, index) => !removedIndexSet.has(index + 1)));
      cleanupMaterialImages(removedPaths);
      nextPrompt = rewriteReferenceMentionsAfterRemovedIndexes(value, removedIndexes);
    }

    const nextCursor = Math.min(cursor, nextPrompt.length);
    setPrompt(nextPrompt);
    setReferenceMentionRange(activeReferenceMention(nextPrompt, nextCursor));
    if (nextPrompt !== value) {
      window.requestAnimationFrame(() => {
        promptTextareaRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    }
  }

  function handleReferenceMentionKeyboard(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!referenceMentionRange || referenceMentionOptions.length === 0) return false;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveReferenceMentionOptionIndex((current) => (current + 1) % referenceMentionOptions.length);
      return true;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveReferenceMentionOptionIndex((current) =>
        (current - 1 + referenceMentionOptions.length) % referenceMentionOptions.length,
      );
      return true;
    }

    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      if (activeReferenceMentionOption) {
        chooseReferenceMention(activeReferenceMentionOption.index);
      }
      return true;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      setReferenceMentionRange(null);
      return true;
    }

    return false;
  }

  function deleteLinkedReferenceMention(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Backspace' && event.key !== 'Delete') return;

    const textarea = event.currentTarget;
    const deletionRange = linkedReferenceDeletionRange(
      prompt,
      textarea.selectionStart,
      textarea.selectionEnd,
      event.key,
    );
    if (!deletionRange) return;

    event.preventDefault();
    const nextPrompt = `${prompt.slice(0, deletionRange.start)}${prompt.slice(deletionRange.end)}`;
    updatePrompt(nextPrompt, deletionRange.start);
    window.requestAnimationFrame(() => {
      promptTextareaRef.current?.setSelectionRange(deletionRange.start, deletionRange.start);
    });
  }

  function handlePromptKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (handleReferenceMentionKeyboard(event)) return;
    deleteLinkedReferenceMention(event);
  }

  function refreshReferenceMention() {
    const textarea = promptTextareaRef.current;
    if (!textarea) return;
    setReferenceMentionRange(activeReferenceMention(textarea.value, textarea.selectionStart));
  }

  function chooseReferenceMention(index: number) {
    const mention = `@参考图${index}`;
    const textarea = promptTextareaRef.current;
    const start = referenceMentionRange?.start ?? textarea?.selectionStart ?? prompt.length;
    const end = referenceMentionRange?.end ?? textarea?.selectionEnd ?? start;
    const nextPrompt = `${prompt.slice(0, start)}${mention}${prompt.slice(end)}`;
    const nextCursor = start + mention.length;
    setPrompt(nextPrompt);
    setReferenceMentionRange(null);
    window.requestAnimationFrame(() => {
      promptTextareaRef.current?.focus();
      promptTextareaRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  }

  function updateImageSize(value: string) {
    setImageSize(normalizeImageSize(value));
  }

  function chooseImageSize(value: string) {
    updateImageSize(value);
    closeParamPickers();
  }

  function chooseImageCount(count: number) {
    setImageCount(count);
    closeParamPickers();
  }

  function toggleCountPicker() {
    setIsCountPickerOpen((open) => !open);
    setIsSizePickerOpen(false);
  }

  function toggleSizePicker() {
    setIsSizePickerOpen((open) => !open);
    setIsCountPickerOpen(false);
  }

  async function refreshGeneratedImages() {
    const images = await invoke<GeneratedImageRecord[]>('list_generated_images', { limit: 800 });
    setSessionImages(
      images.map((image) => ({
        id: image.id,
        task_id: image.task_id,
        file_path: image.file_path,
        display_path: image.display_path ?? null,
        prompt: image.prompt,
        created_at: image.created_at,
        workspace: normalizeWorkspace(image.workspace),
      })),
    );
  }

  async function generateImage() {
    if (!prompt.trim()) { setStatus('请先输入提示词'); return; }
    if (isGenerationRunningRef.current || isBusy) {
      return;
    }
    const restriction = drawRestriction(config.activeProvider);
    if (restriction) { setStatus(restriction); return; }
    if (!selectedImageModel || !provider.api_key) { setStatus('请先在全局设置中配置 AI 图片生成模型'); return; }
    const generationMaterialPaths = materialPaths;
    const invalidReferenceIndex = invalidReferenceMentionIndex(prompt, generationMaterialPaths.length);
    if (invalidReferenceIndex) {
      setStatus(`提示词引用了 @参考图${invalidReferenceIndex}，但当前只有 ${generationMaterialPaths.length} 张参考图`);
      return;
    }
    const generationWorkspacePage = activeWorkspacePage;
    const generationIsPoster = generationWorkspacePage === 'poster';
    isGenerationRunningRef.current = true;
    setIsBusy(true);
    try {
      closeParamPickers();
      const totalCount = imageCount;
      const providerId = provider.id;
      const generationResultNoun = generationIsPoster ? '海报' : '图片';
      const generationQrPosition = qrPosition;
      const generationQrCodePath = generationIsPoster ? qrCodePath : null;
      const generationShouldPlaceQrCode = Boolean(generationQrCodePath);
      const displayPrompt = generationIsPoster && generationShouldPlaceQrCode
        ? `${prompt}（二维码：${qrPositionLabel(generationQrPosition)}）`
        : prompt;
      const generationPrompt = buildPromptForReferenceImages(prompt, generationMaterialPaths.length);
      const generationModel = selectedImageModel;
      const generationSize = imageSize;
      const requestIds = Array.from({ length: totalCount }, () => createRequestId());
      setActiveGenerationRequestIds(requestIds);
      setGenerationSteps(initialGenerationSteps);
      setStatus(`正在生成 ${totalCount} 张${generationResultNoun}...`);
      startStep(0);
      await new Promise((resolve) => window.setTimeout(resolve, 80));
      startStep(1);
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      startStep(2);

      let saveStepStarted = false;
      let completedCount = 0;
      let successCount = 0;
      let failedCount = 0;
      const failedMessages: string[] = [];
      const completedPaths: string[] = [];
      const progressStatus = () => {
        const failedText = failedCount > 0 ? `，失败 ${failedCount} 张` : '';
        return `正在生成 ${totalCount} 张${generationResultNoun}，已完成 ${completedCount}/${totalCount}${failedText}`;
      };

      await Promise.all(
        requestIds.map(async (requestId) => {
          try {
            const result = await invoke<GenerateImageOutput>('generate_image', {
              input: {
                provider_id: providerId,
                request_id: requestId,
                prompt: generationPrompt,
                display_prompt: displayPrompt,
                model: generationModel,
                size: generationSize === 'auto' ? null : generationSize,
                image_paths: generationMaterialPaths,
                poster_qr_overlay: generationQrCodePath
                  ? {
                      image_path: generationQrCodePath,
                      position: generationQrPosition,
                      size_ratio: 0.18,
                      margin_ratio: 0.05,
                    }
                  : null,
                workspace: generationWorkspacePage,
              },
            });

            if (!saveStepStarted) {
              saveStepStarted = true;
              startStep(3);
            }
            completedCount += 1;
            successCount += 1;
            completedPaths.push(result.asset.file_path);
            setSessionImages((images) => [
              {
                id: result.asset.id,
                task_id: result.task.id,
                file_path: result.asset.file_path,
                display_path: result.asset.display_path ?? null,
                prompt: result.task.prompt || displayPrompt,
                created_at: result.asset.created_at || result.task.created_at || new Date().toISOString(),
                workspace: normalizeWorkspace(result.task.workspace || generationWorkspacePage),
              },
              ...images,
            ]);
            setStatus(progressStatus());
          } catch (error) {
            completedCount += 1;
            failedCount += 1;
            failedMessages.push(formatError(error));
            setStatus(progressStatus());
          } finally {
            setActiveGenerationRequestIds((ids) => ids.filter((id) => id !== requestId));
          }
        }),
      );

      if (successCount > 0) {
        startStep(4);
        setStep(4, 'done');
      } else {
        setGenerationSteps((steps) =>
          steps.map((step) => (step.status === 'active' ? { ...step, status: 'error' } : step)),
        );
      }

      if (failedCount === 0) {
        const doneText = generationIsPoster ? '制作完成' : '生成完成';
        setStatus(
          successCount === 1
            ? `${doneText}：${completedPaths[0]}`
            : `${doneText}：${successCount}/${totalCount} 张`,
        );
      } else if (successCount > 0) {
        const doneText = generationIsPoster ? '制作完成' : '生成完成';
        setStatus(`${doneText} ${successCount}/${totalCount} 张，失败 ${failedCount} 张：${failedMessages[0]}`);
      } else {
        const message = failedMessages[0] ?? '未知错误';
        const failText = generationIsPoster ? '制作失败' : '生成失败';
        setStatus(message.includes('生成已强制停止') ? '已强制停止生成' : `${failText}：${message}`);
      }
    } catch (error) {
      setGenerationSteps((steps) =>
        steps.map((step) => (step.status === 'active' ? { ...step, status: 'error' } : step)),
      );
      const message = formatError(error);
      const failText = generationIsPoster ? '制作失败' : '生成失败';
      setStatus(message.includes('生成已强制停止') ? '已强制停止生成' : `${failText}：${message}`);
    } finally {
      isGenerationRunningRef.current = false;
      setIsBusy(false);
      setActiveGenerationRequestIds([]);
    }
  }

  async function stopGeneration() {
    if (activeGenerationRequestIds.length === 0) return;
    setStatus('正在强制停止生成...');
    try {
      await Promise.all(
        activeGenerationRequestIds.map((requestId) => invoke('cancel_generation', { requestId })),
      );
    } catch (error) {
      setStatus(`停止失败：${formatError(error)}`);
    }
  }

  async function pickMaterialImages() {
    setStatus('正在打开素材选择器...');
    try {
      const paths = await invoke<string[]>('pick_material_images');
      if (paths.length === 0) {
        setStatus('未选择素材');
        return;
      }
      await addMaterialImages(paths);
    } catch (error) {
      setStatus(`打开素材选择器失败：${formatError(error)}`);
    }
  }

  async function pickQrCodeImage() {
    setStatus('正在打开二维码图片选择器...');
    try {
      const paths = await invoke<string[]>('pick_material_images');
      const imagePath = paths.find(isMaterialImagePath);
      if (!imagePath) {
        setStatus(paths.length === 0 ? '未选择二维码图片' : '请上传 PNG/JPG/WEBP 二维码图片');
        return;
      }

      const importedPaths = await invoke<string[]>('import_material_images', { paths: [imagePath] });
      const importedPath = importedPaths[0];
      if (!importedPath) {
        setStatus('二维码图片导入失败');
        return;
      }

      if (qrCodePath && qrCodePath !== importedPath) {
        cleanupMaterialImages([qrCodePath]);
      }

      setQrCodePath(importedPath);
      const warning = await qrCodeAspectWarning(importedPath);
      setQrCodeWarning(warning);
      setStatus(warning ? `已上传二维码图片，${warning}` : '已上传二维码图片');
    } catch (error) {
      setStatus(`上传二维码图片失败：${formatError(error)}`);
    }
  }

  function removeQrCodeImage() {
    if (qrCodePath) {
      cleanupMaterialImages([qrCodePath]);
    }
    setQrCodePath(null);
    setQrCodeWarning('');
    setStatus('已移除二维码图片');
  }

  async function addMaterialImages(paths: string[]) {
    const imagePaths = Array.from(new Set(paths.filter(isMaterialImagePath)));
    if (imagePaths.length === 0) {
      setStatus('请导入 PNG/JPG/WEBP 图片');
      return;
    }

    setStatus('正在导入参考图...');
    let importedPaths: string[];
    try {
      importedPaths = await invoke<string[]>('import_material_images', { paths: imagePaths });
    } catch (error) {
      setStatus(`导入参考图失败：${formatError(error)}`);
      return;
    }

    const existingPaths = new Set(materialPaths);
    const nextPaths = importedPaths.filter((path) => !existingPaths.has(path));
    if (nextPaths.length === 0) {
      setStatus('这些参考图已导入');
      return;
    }

    setMaterialPaths((current) => Array.from(new Set([...current, ...nextPaths])));
    setStatus(`已导入 ${nextPaths.length} 张参考图`);
  }

  function applyHistoryPrompt(image: SessionImage) {
    const missingReferenceIndexes = referenceMentionIndexes(image.prompt).filter(
      (index) => index > materialPaths.length,
    );
    const nextPrompt = rewriteReferenceMentionsAfterRemovedIndexes(image.prompt, missingReferenceIndexes);

    setPrompt(nextPrompt);
    setReferenceMentionRange(null);
    setStatus(missingReferenceIndexes.length > 0 ? '已应用历史提示词，缺失的参考图标记已移除' : '已应用历史提示词');
    window.requestAnimationFrame(() => {
      promptTextareaRef.current?.focus();
      promptTextareaRef.current?.setSelectionRange(nextPrompt.length, nextPrompt.length);
    });
  }

  async function importHistoryImage(image: SessionImage) {
    await addMaterialImages([image.file_path]);
  }

  function placeHistoryPromptPopover(event: React.MouseEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) {
    const wrap = event.currentTarget;
    const popover = wrap.querySelector<HTMLElement>('.image-prompt-popover');
    if (!popover) return;

    const wrapRect = wrap.getBoundingClientRect();
    const scrollContainer = wrap.closest<HTMLElement>('.image-date-groups');
    const containerRect = scrollContainer?.getBoundingClientRect();
    const topBoundary = Math.max(0, containerRect?.top ?? 0);
    const bottomBoundary = Math.min(window.innerHeight, containerRect?.bottom ?? window.innerHeight);
    const gap = 7;
    const desiredHeight = Math.min(popover.scrollHeight, 180);
    const availableBelow = bottomBoundary - wrapRect.bottom - gap;
    const availableAbove = wrapRect.top - topBoundary - gap;
    const placement = availableBelow >= desiredHeight || availableBelow >= availableAbove ? 'bottom' : 'top';
    const available = Math.max(0, placement === 'top' ? availableAbove : availableBelow);
    const maxHeight = Math.max(48, Math.min(180, available));

    wrap.dataset.placement = placement;
    wrap.style.setProperty('--image-prompt-popover-max-height', `${maxHeight}px`);
  }

  function containHistoryPromptPopoverScroll(event: React.WheelEvent<HTMLDivElement>) {
    const popover = event.currentTarget;
    const canScroll = popover.scrollHeight > popover.clientHeight;
    if (!canScroll) return;

    const atTop = popover.scrollTop <= 0;
    const atBottom = Math.ceil(popover.scrollTop + popover.clientHeight) >= popover.scrollHeight;
    const scrollingPastTop = event.deltaY < 0 && atTop;
    const scrollingPastBottom = event.deltaY > 0 && atBottom;

    event.stopPropagation();
    if (scrollingPastTop || scrollingPastBottom) {
      event.preventDefault();
    }
  }

  async function deleteHistoryImage(image: SessionImage) {
    setStatus('正在删除历史记录...');
    try {
      const didDelete = await invoke<boolean>('delete_generated_image_history', { assetId: image.id });
      if (!didDelete) {
        setStatus('这条历史记录已经不存在');
        setSessionImages((images) => images.filter((item) => item.id !== image.id));
        return;
      }
      setSessionImages((images) => images.filter((item) => item.id !== image.id));
      if (previewImage?.id === image.id) {
        setPreviewImage(null);
      }
      setStatus('已删除历史记录和本地图片文件');
    } catch (error) {
      setStatus(`删除历史失败：${formatError(error)}`);
    }
  }

  function cleanupMaterialImages(paths: string[]) {
    if (paths.length === 0 || isBusy) return;
    invoke('remove_material_images', { paths }).catch(() => undefined);
  }

  function handleMaterialDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (isBusy) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    materialDropHoverRef.current = true;
    setIsMaterialDropActive(true);
  }

  function handleMaterialDragEnter(event: React.DragEvent<HTMLDivElement>) {
    if (isBusy) return;
    event.preventDefault();
    materialDropHoverRef.current = true;
    setIsMaterialDropActive(true);
  }

  function handleMaterialDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (
      event.relatedTarget instanceof Node
      && event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }
    materialDropHoverRef.current = false;
    setIsMaterialDropActive(false);
  }

  function handleMaterialDrop(event: React.DragEvent<HTMLDivElement>) {
    if (isBusy) return;
    event.preventDefault();
    materialDropHoverRef.current = false;
    setIsMaterialDropActive(false);
    const paths = importFiles(Array.from(event.dataTransfer.files));
    if (paths.length === 0) {
      return;
    }
    void addMaterialImages(paths);
  }

  function removeMaterialImage(path: string) {
    const removedIndex = materialPaths.indexOf(path) + 1;
    setMaterialPaths((current) => current.filter((item) => item !== path));
    cleanupMaterialImages([path]);
    if (removedIndex > 0) {
      setPrompt((current) => rewriteReferenceMentionsAfterRemovedIndexes(current, [removedIndex]));
      setReferenceMentionRange(null);
    }
  }

  function clearMaterialImages() {
    const removedIndexes = materialPaths.map((_path, index) => index + 1);
    cleanupMaterialImages(materialPaths);
    setMaterialPaths([]);
    setPrompt((current) => rewriteReferenceMentionsAfterRemovedIndexes(current, removedIndexes));
    setReferenceMentionRange(null);
  }

  function moveMaterialImage(sourcePath: string, targetPath: string) {
    setMaterialPaths((current) => {
      const sourceIndex = current.indexOf(sourcePath);
      const targetIndex = current.indexOf(targetPath);
      if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) return current;
      const next = [...current];
      const [movedPath] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, movedPath);
      return next;
    });
  }

  function setMaterialCardRef(path: string, element: HTMLElement | null) {
    if (element) {
      materialCardRefs.current.set(path, element);
    } else {
      materialCardRefs.current.delete(path);
    }
  }

  function startMaterialDrag(event: React.PointerEvent<HTMLElement>, path: string) {
    if (isBusy || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    event.preventDefault();
    materialDragOriginRef.current = { x: event.clientX, y: event.clientY };
    setDraggedMaterialPath(path);
    setDragOverMaterialPath(null);
    setMaterialDragOffset({ x: 0, y: 0 });
  }

  function endMaterialDrag() {
    materialDragOriginRef.current = null;
    setDraggedMaterialPath(null);
    setDragOverMaterialPath(null);
    setMaterialDragOffset({ x: 0, y: 0 });
  }

  async function revealImage(path: string) {
    try {
      await downloadImage(path);
    } catch (error) {
      setStatus(`下载图片失败：${formatError(error)}`);
    }
  }

  function openClearHistoryDialog() {
    setIsClearHistoryOpen(true);
  }

  async function confirmClearGeneratedHistory() {
    setIsClearingHistory(true);
    setStatus('正在清空历史信息和本地图片...');
    try {
      const count = await invoke<number>('clear_generated_image_history');
      setSessionImages([]);
      setPreviewImage(null);
      setIsClearHistoryOpen(false);
      setStatus(`已清空 ${count} 条历史信息或本地图片`);
    } catch (error) {
      setStatus(`清空历史失败：${formatError(error)}`);
    } finally {
      setIsClearingHistory(false);
    }
  }

  useEffect(() => {
    refreshGeneratedImages().catch(() => setStatus('读取本机图片历史失败'));
    const sync = (event: StorageEvent) => { if (event.key === IMAGE_CONFIG_KEY || event.key === null) setConfig(readImageConfig()); };
    window.addEventListener('storage', sync);
    window.addEventListener('pagehide', stopAll);
    closeParamPickers();
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('pagehide', stopAll); };
  }, []);

  useEffect(() => {
    setActiveReferenceMentionOptionIndex(0);
  }, [referenceMentionRange?.query, referenceMentionRange?.start]);

  useEffect(() => {
    setActiveReferenceMentionOptionIndex((current) =>
      Math.min(current, Math.max(referenceMentionOptions.length - 1, 0)),
    );
  }, [referenceMentionOptions.length]);

  useLayoutEffect(() => {
    if (!referenceMentionRange) {
      setReferenceMentionPopoverPosition(null);
      return undefined;
    }

    function updateReferenceMentionPopoverPosition() {
      const inputWrap = promptInputWrapRef.current;
      if (!inputWrap) return;

      const rect = inputWrap.getBoundingClientRect();
      const viewportPadding = 12;
      const availableWidth = Math.max(120, window.innerWidth - viewportPadding * 2);
      const preferredWidth = Math.min(260, Math.max(180, rect.width - 24));
      const width = Math.min(preferredWidth, availableWidth);
      const maxLeft = Math.max(viewportPadding, window.innerWidth - width - viewportPadding);
      const left = Math.min(Math.max(viewportPadding, rect.left + 12), maxLeft);
      const preferredTop = rect.top + 38;
      const availableBelow = window.innerHeight - preferredTop - viewportPadding;
      const maxHeight = Math.min(236, Math.max(96, availableBelow));
      const top = availableBelow >= 96
        ? preferredTop
        : Math.max(viewportPadding, window.innerHeight - maxHeight - viewportPadding);
      setReferenceMentionPopoverPosition({ left, maxHeight, top, width });
    }

    updateReferenceMentionPopoverPosition();
    window.addEventListener('resize', updateReferenceMentionPopoverPosition);
    window.addEventListener('scroll', updateReferenceMentionPopoverPosition, true);
    return () => {
      window.removeEventListener('resize', updateReferenceMentionPopoverPosition);
      window.removeEventListener('scroll', updateReferenceMentionPopoverPosition, true);
    };
  }, [referenceMentionRange, materialPaths.length]);

  useEffect(() => {
    if (!isCountPickerOpen && !isSizePickerOpen) return undefined;

    function closeParamPopovers(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Element
        && paramsRef.current?.contains(target)
        && (
          target.closest('.model-popover-host')
          || target.closest('.count-popover-host')
          || target.closest('.size-popover-host')
        )
      ) {
        return;
      }
      setIsCountPickerOpen(false);
      setIsSizePickerOpen(false);
    }

    window.addEventListener('pointerdown', closeParamPopovers);
    return () => window.removeEventListener('pointerdown', closeParamPopovers);
  }, [isCountPickerOpen, isSizePickerOpen]);


  useEffect(() => {
    if (!draggedMaterialPath) return undefined;
    const activeDraggedMaterialPath = draggedMaterialPath;

    function moveMaterialDrag(event: PointerEvent) {
      const origin = materialDragOriginRef.current;
      if (!origin) return;

      setMaterialDragOffset({
        x: event.clientX - origin.x,
        y: event.clientY - origin.y,
      });

      const sourcePath = activeDraggedMaterialPath;
      const sourceIndex = materialPaths.indexOf(sourcePath);
      if (sourceIndex === -1) return;

      let nextTargetPath: string | null = null;
      for (const targetPath of materialPaths) {
        if (targetPath === sourcePath) continue;

        const targetElement = materialCardRefs.current.get(targetPath);
        if (!targetElement) continue;

        const targetRect = targetElement.getBoundingClientRect();
        const isInsideTarget =
          event.clientX >= targetRect.left
          && event.clientX <= targetRect.right
          && event.clientY >= targetRect.top
          && event.clientY <= targetRect.bottom;
        if (!isInsideTarget) continue;

        const targetIndex = materialPaths.indexOf(targetPath);
        const targetMiddleX = targetRect.left + targetRect.width / 2;
        const targetMiddleY = targetRect.top + targetRect.height / 2;
        const sourceRow = Math.floor(sourceIndex / 3);
        const targetRow = Math.floor(targetIndex / 3);
        const crossedMiddle =
          sourceRow === targetRow
            ? sourceIndex < targetIndex
              ? event.clientX > targetMiddleX
              : event.clientX < targetMiddleX
            : sourceIndex < targetIndex
              ? event.clientY > targetMiddleY
              : event.clientY < targetMiddleY;

        nextTargetPath = targetPath;
        if (crossedMiddle) {
          moveMaterialImage(sourcePath, targetPath);
          materialDragOriginRef.current = { x: event.clientX, y: event.clientY };
          setMaterialDragOffset({ x: 0, y: 0 });
        }
        break;
      }

      setDragOverMaterialPath(nextTargetPath);
    }

    window.addEventListener('pointermove', moveMaterialDrag);
    window.addEventListener('pointerup', endMaterialDrag);
    window.addEventListener('pointercancel', endMaterialDrag);
    return () => {
      window.removeEventListener('pointermove', moveMaterialDrag);
      window.removeEventListener('pointerup', endMaterialDrag);
      window.removeEventListener('pointercancel', endMaterialDrag);
    };
  }, [draggedMaterialPath, materialPaths]);

  const referenceMentionPopover = referenceMentionRange && referenceMentionPopoverPosition
    ? createPortal(
        <div
          className="reference-mention-popover"
          role="listbox"
          style={{
            left: referenceMentionPopoverPosition.left,
            maxHeight: referenceMentionPopoverPosition.maxHeight,
            top: referenceMentionPopoverPosition.top,
            width: referenceMentionPopoverPosition.width,
          }}
        >
          {materialPaths.length === 0 ? (
            <div className="reference-mention-empty">先上传参考图</div>
          ) : referenceMentionOptions.length === 0 ? (
            <div className="reference-mention-empty">没有匹配的参考图</div>
          ) : (
            referenceMentionOptions.map((item, optionIndex) => (
              <button
                aria-selected={optionIndex === activeReferenceMentionOptionIndex}
                className={`reference-mention-item ${optionIndex === activeReferenceMentionOptionIndex ? 'active' : ''}`}
                key={item.path}
                onMouseEnter={() => setActiveReferenceMentionOptionIndex(optionIndex)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseReferenceMention(item.index)}
                role="option"
                type="button"
              >
                <img src={convertFileSrc(item.path)} alt="" />
                <span>参考图{item.index}</span>
              </button>
            ))
          )}
        </div>,
        document.body,
      )
    : null;

  return (
    <main className="app-shell">
      {referenceMentionPopover}
      <aside className="side-rail">
        <div className="rail-logo">
          <img src={appLogo} alt="Image Draw AI" />
        </div>
        <nav className="rail-nav" aria-label="主导航">
          <button
            className={`rail-button ${activeWorkspacePage === 'generate' ? 'active' : ''}`}
            title="文生图"
            onClick={() => switchWorkspacePage('generate')}
          >
            <span className="rail-icon"><RobotOutlined /></span>
            <strong>文生图</strong>
          </button>
          <button
            className={`rail-button ${activeWorkspacePage === 'poster' ? 'active' : ''}`}
            title="海报"
            onClick={() => switchWorkspacePage('poster')}
          >
            <span className="rail-icon"><QrcodeOutlined /></span>
            <strong>海报</strong>
          </button>
        </nav>
      </aside>

      <section className="app-stage">
        <header className="topbar">
          <div className="brand">
            <div>
              <p>Image Draw AI</p>
              <h1>{workspaceTitle}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="current-provider">
              <span>供应商</span>
              <strong>{activeProviderName}</strong>
            </div>
          </div>
        </header>

        <section className={`workspace ${isPosterPage ? 'poster-workspace' : ''}`}>
          <aside className={`compose-card ${isPosterPage ? 'poster-compose' : ''}`}>
            <div className="section-heading">
              <div>
                <span>创作区</span>
                <strong>{composeTitle}</strong>
              </div>
              <small>{quickMeta}</small>
            </div>

            <div className="field prompt-field">
              <div className="prompt-toolbar">
                <span>提示词</span>
                <button
                  className="ghost mini"
                  disabled={isBusy || prompt.length === 0}
                  onClick={clearPrompt}
                  type="button"
                >
                  清除提示词
                </button>
              </div>
              <div className="prompt-input-wrap" ref={promptInputWrapRef}>
                <div
                  aria-hidden="true"
                  className="prompt-highlight"
                  style={{ transform: `translateY(-${promptScrollTop}px)` }}
                >
                  {promptHighlightParts(prompt, materialPaths.length).map((part, index) => (
                    <span
                      className={part.isReferenceMention ? 'prompt-linked-reference' : undefined}
                      key={`${index}-${part.text}`}
                    >
                      {part.text}
                    </span>
                  ))}
                </div>
                <textarea
                  ref={promptTextareaRef}
                  disabled={isBusy}
                  value={prompt}
                  onBlur={() => window.setTimeout(() => setReferenceMentionRange(null), 120)}
                  onChange={(event) => updatePrompt(event.target.value, event.target.selectionStart)}
                  onClick={refreshReferenceMention}
                  onKeyDown={handlePromptKeyDown}
                  onKeyUp={refreshReferenceMention}
                  onScroll={(event) => setPromptScrollTop(event.currentTarget.scrollTop)}
                />
              </div>
            </div>

            <div className="material-panel">
              <div className="material-header">
                <div>
                  <strong>参考图</strong>
                  <span>{materialPaths.length > 0 ? `${materialPaths.length} 张素材` : '未导入'}</span>
                </div>
                <div className="material-actions">
                  <button className="ghost mini" onClick={pickMaterialImages} disabled={isBusy}>上传</button>
                  <button
                    className="ghost mini"
                    onClick={clearMaterialImages}
                    disabled={isBusy || materialPaths.length === 0}
                    type="button"
                  >
                    清空参考图
                  </button>
                </div>
              </div>

              <div
                className={`reference-grid ${materialPaths.length === 0 ? 'empty' : ''} ${isMaterialDropActive ? 'drag-active' : ''}`}
                onDragEnter={handleMaterialDragEnter}
                onDragLeave={handleMaterialDragLeave}
                onDragOver={handleMaterialDragOver}
                onDrop={handleMaterialDrop}
                ref={materialDropZoneRef}
              >
                {materialPaths.length === 0 && (
                  <div className="reference-empty">
                    {isMaterialDropActive ? '松开导入参考图' : '未导入参考图'}
                  </div>
                )}
                {materialPaths.map((path, index) => (
                  <article
                    className={`reference-card ${isBusy ? 'disabled' : ''} ${draggedMaterialPath === path ? 'dragging' : ''} ${dragOverMaterialPath === path ? 'drag-over' : ''}`}
                    key={path}
                    onPointerDown={(event) => startMaterialDrag(event, path)}
                    onPointerUp={endMaterialDrag}
                    ref={(element) => setMaterialCardRef(path, element)}
                    style={
                      draggedMaterialPath === path
                        ? ({
                            '--drag-x': `${materialDragOffset.x}px`,
                            '--drag-y': `${materialDragOffset.y}px`,
                          } as React.CSSProperties)
                        : undefined
                    }
                    title={isBusy ? undefined : '拖动调整顺序'}
                  >
                    <img src={convertFileSrc(path)} alt="素材图片" />
                    <span>{index + 1}</span>
                    <div className="reference-card-actions">
                      <button
                        aria-label="移除参考图"
                        className="reference-card-action reference-card-remove"
                        disabled={isBusy}
                        onClick={() => removeMaterialImage(path)}
                        title="移除"
                        type="button"
                      >
                        ×
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            {isPosterPage && (
              <div className={`poster-options-panel ${isQrPlacementEnabled ? 'has-qr-position' : ''}`}>
                <div className="poster-options-header">
                  <div>
                    <strong>二维码</strong>
                    <span>
                      {qrCodePath
                        ? `${qrPositionLabel(qrPosition)} · ${qrCodeWarning || '1:1'}`
                        : '请先上传 1:1 图片'}
                    </span>
                  </div>
                  {qrCodePath && (
                    <div className="qr-preview">
                      <img src={convertFileSrc(qrCodePath)} alt="二维码图片" />
                      <span>{qrCodeWarning || '比例合适'}</span>
                    </div>
                  )}
                  <div className="qr-actions">
                    <button
                      className={`qr-toggle ${qrCodePath ? 'active' : ''}`}
                      disabled={isBusy}
                      onClick={pickQrCodeImage}
                      type="button"
                    >
                      <QrcodeOutlined />
                      <span>{qrCodePath ? '更换' : '上传二维码'}</span>
                    </button>
                    {qrCodePath && (
                      <button
                        className="qr-remove-button"
                        disabled={isBusy}
                        onClick={removeQrCodeImage}
                        type="button"
                      >
                        移除
                      </button>
                    )}
                  </div>
                </div>

                {isQrPlacementEnabled && (
                  <div className="qr-position-grid" role="group" aria-label="二维码位置">
                    {qrPositionOptions.map((option) => (
                      <button
                        aria-pressed={qrPosition === option.value}
                        className={`qr-position-option ${qrPosition === option.value ? 'active' : ''}`}
                        disabled={isBusy}
                        key={option.value}
                        onClick={() => setQrPosition(option.value)}
                        type="button"
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="params-card" ref={paramsRef}>
              <div className="param-toolbar">
                <div className="param-popover-host model-popover-host">
                  <span className="param-trigger icon-only" title={selectedImageModel || '请在右上角设置中配置图像模型'}>
                    <RobotOutlined />
                    <span>{selectedImageModel || '模型'}</span>
                  </span>
                </div>

                <div className="param-popover-host count-popover-host">
                  <button
                    aria-expanded={isCountPickerOpen}
                    className={`param-trigger count-trigger ${isCountPickerOpen ? 'active' : ''}`}
                    disabled={isBusy}
                    onClick={toggleCountPicker}
                    title={`图片数量：${imageCount}`}
                    type="button"
                  >
                    <PictureOutlined />
                    <span>{imageCount} 张</span>
                  </button>
                  {isCountPickerOpen && (
                    <div className="param-popover count-picker-popover">
                      <div className="param-popover-title">
                        <span>配置</span>
                        <strong>图片数量</strong>
                      </div>
                      <div className="choice-options count-options" role="group" aria-label="图片数量">
                        {imageCountOptions.map((count) => (
                          <button
                            aria-pressed={imageCount === count}
                            className={`choice-option ${imageCount === count ? 'active' : ''}`}
                            key={count}
                            onClick={() => chooseImageCount(count)}
                            type="button"
                          >
                            {count}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="param-popover-host size-popover-host">
                  <button
                    aria-expanded={isSizePickerOpen}
                    className={`param-trigger ${isSizePickerOpen ? 'active' : ''}`}
                    disabled={isBusy}
                    onClick={toggleSizePicker}
                    title={`尺寸：${selectedSizeOption.label}`}
                    type="button"
                  >
                    <SettingOutlined />
                    <span>{selectedSizeOption.label}</span>
                  </button>
                  {isSizePickerOpen && (
                    <div className="param-popover size-picker-popover">
                      <div className="param-popover-title">
                        <span>配置</span>
                        <strong>尺寸</strong>
                      </div>
                      <div className="size-options" role="group" aria-label="尺寸">
                        {imageSizeOptions.map((size) => (
                          <button
                            aria-pressed={imageSize === size.value}
                            className={`size-option ${imageSize === size.value ? 'active' : ''}`}
                            key={size.value}
                            onClick={() => chooseImageSize(size.value)}
                            type="button"
                          >
                            <span className={`size-option-icon ${size.shape}`} aria-hidden="true" />
                            <span>{size.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="generation-actions">
              <button className="generate-button" onClick={generateImage} disabled={isBusy} type="button">
                {isBusy ? `正在${isPosterPage ? '制作' : '生成'}...` : `开始${isPosterPage ? '制作' : '生成'}`}
              </button>
              <button
                aria-label="强制停止生成"
                className="stop-button"
                onClick={stopGeneration}
                disabled={!isBusy || activeGenerationRequestIds.length === 0}
                title="强制停止"
              >
                <StopOutlined />
              </button>
            </div>

            {status !== '准备就绪' && (
              <p className={`status ${isErrorStatus(status) ? 'error' : ''}`}>{status}</p>
            )}
          </aside>

          <section className="result-card">
            <div className="section-heading result-heading">
              <div>
                <span>结果区</span>
                <strong>{resultNoun}历史 {visibleSessionImages.length} 张</strong>
              </div>
              <div className="heading-actions">
                <button
                  className="danger mini"
                  onClick={openClearHistoryDialog}
                  disabled={isClearingHistory}
                  type="button"
                >
                  清空历史
                </button>
              </div>
            </div>


            {visibleSessionImages.length === 0 ? (
              <div className="empty-state">
                <img src={appLogo} alt="" />
                <div>暂无{isPosterPage ? '海报' : '作品'}历史</div>
                <p>{selectedImageModel || '未获取模型'} / {imageSize} / {imageCount} 张</p>
              </div>
            ) : (
              <div className="image-date-groups">
                {visibleImageGroups.map((group) => (
                  <section className="image-date-group" key={group.key}>
                    <div className="image-date-heading">
                      <strong>{group.label}</strong>
                      <span>{group.images.length} 张</span>
                    </div>
                    <div className="image-grid">
                      {group.images.map((image) => (
                        <article className="image-card" key={image.id}>
                          <button className="image-preview-button" onClick={() => setPreviewImage(image)}>
                            <img src={convertFileSrc(imageDisplayPath(image))} alt={image.prompt} />
                          </button>
                          <div>
                            <strong>{formatImageTime(image.created_at)}</strong>
                            <div
                              className="image-prompt-wrap"
                              onFocus={placeHistoryPromptPopover}
                              onMouseEnter={placeHistoryPromptPopover}
                              tabIndex={0}
                            >
                              <p>{image.prompt}</p>
                              <div
                                className="image-prompt-popover"
                                onWheel={containHistoryPromptPopoverScroll}
                                role="tooltip"
                              >
                                {image.prompt}
                              </div>
                            </div>
                            <div className="image-card-actions">
                              <button
                                className="ghost mini history-action history-action-main"
                                onClick={() => applyHistoryPrompt(image)}
                                title="应用提示词到输入框"
                                type="button"
                              >
                                应用提示词
                              </button>
                              <button
                                className="ghost mini history-action history-action-main"
                                onClick={() => importHistoryImage(image)}
                                title="导入为参考图"
                                type="button"
                              >
                                导入参考图
                              </button>
                              <button
                                className="danger mini history-action history-action-delete"
                                onClick={() => deleteHistoryImage(image)}
                                title="删除历史记录"
                                type="button"
                              >
                                删除
                              </button>
                            </div>
                            <button className="ghost mini" onClick={() => revealImage(image.file_path)} type="button">
                              下载图片
                            </button>
                            <span>{image.file_path}</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            <div className={`progress-card result-progress ${isBusy ? 'is-loading' : ''}`}>
              <div className="spinner" aria-hidden="true" />
              <div className="progress-content">
                <strong>{isBusy ? (isPosterPage ? '制作中' : '生成中') : (isPosterPage ? '制作流程' : '生成流程')}</strong>
                <ol className="step-list">
                  {generationSteps.map((step) => (
                    <li className={`step ${step.status}`} key={step.label}>
                      <span />
                      {step.label}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </section>
        </section>
      </section>

      {isClearHistoryOpen && (
        <div className="preview-layer">
          <button
            aria-label="关闭清空历史确认"
            className="drawer-mask"
            onClick={() => !isClearingHistory && setIsClearHistoryOpen(false)}
          />
          <section className="confirm-modal">
            <div className="preview-header">
              <div>
                <span>危险操作</span>
                <h2>清空历史信息</h2>
              </div>
              <button
                className="ghost"
                onClick={() => setIsClearHistoryOpen(false)}
                disabled={isClearingHistory}
                type="button"
              >
                关闭
              </button>
            </div>
            <div className="confirm-modal-body">
              <p>
                这会清空所有生成历史，包括历史提示词记录和已经保存到本地的生成图片。此操作不可撤销。
              </p>
              <p>请先下载需要保留的图片。已下载的文件不会被删除。</p>
              <div className="confirm-actions">
                <button
                  className="ghost"
                  onClick={() => setIsClearHistoryOpen(false)}
                  disabled={isClearingHistory}
                  type="button"
                >
                  取消
                </button>
                <button
                  className="danger"
                  onClick={confirmClearGeneratedHistory}
                  disabled={isClearingHistory}
                  type="button"
                >
                  {isClearingHistory ? '清空中...' : '确认清空'}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {previewImage && (
        <div className="preview-layer">
          <button className="drawer-mask" onClick={() => setPreviewImage(null)} aria-label="关闭预览" />
          <section className="preview-modal">
            <div className="preview-header">
              <div>
                <span>图片预览</span>
                <h2>{formatImageTime(previewImage.created_at)}</h2>
              </div>
              <button className="ghost" onClick={() => setPreviewImage(null)}>关闭</button>
            </div>
            <div className="preview-image-frame">
              <img src={convertFileSrc(imageDisplayPath(previewImage))} alt={previewImage.prompt} />
            </div>
            <div className="preview-info">
              <p>{previewImage.prompt}</p>
              <button className="ghost" onClick={() => revealImage(previewImage.file_path)}>下载图片</button>
              <span>{previewImage.file_path}</span>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<App />);
