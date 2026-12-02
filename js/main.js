import { loadOptimizedImage } from './imagePipeline.js';

const elements = {
  viewport: document.getElementById('viewport'),
  mainCanvas: document.getElementById('mainCanvas'),
  emptyState: document.getElementById('emptyState'),
  loadingOverlay: document.getElementById('loadingOverlay'),
  errorBanner: document.getElementById('errorBanner'),
  resolutionBadge: document.getElementById('resolutionBadge'),
  resetBtn: document.getElementById('resetBtn'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
};

const state = {
  /** @type {{ canvas: HTMLCanvasElement, width: number, height: number, originalWidth: number, originalHeight: number } | null} */
  workingImage: null,
};

function setLoading(isLoading) {
  elements.loadingOverlay.classList.toggle('hidden', !isLoading);
}

function showError(message) {
  elements.errorBanner.textContent = message;
  elements.errorBanner.classList.remove('hidden');
}

function clearError() {
  elements.errorBanner.textContent = '';
  elements.errorBanner.classList.add('hidden');
}

function updateUI() {
  const hasImage = Boolean(state.workingImage);
  elements.emptyState.classList.toggle('hidden', hasImage);
  elements.resetBtn.disabled = !hasImage;

  if (!hasImage) {
    elements.resolutionBadge.textContent = '사진 없음';
    return;
  }

  const { width, height, originalWidth, originalHeight } = state.workingImage;
  const wasResized = width !== originalWidth || height !== originalHeight;
  elements.resolutionBadge.textContent = wasResized
    ? `${width} × ${height} (원본 ${originalWidth} × ${originalHeight})`
    : `${width} × ${height}`;
}

function renderCanvas() {
  const { viewport, mainCanvas } = elements;
  const rect = viewport.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const pixelWidth = Math.round(rect.width * dpr);
  const pixelHeight = Math.round(rect.height * dpr);

  if (mainCanvas.width !== pixelWidth || mainCanvas.height !== pixelHeight) {
    mainCanvas.width = pixelWidth;
    mainCanvas.height = pixelHeight;
  }

  const ctx = mainCanvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  if (!state.workingImage) return;

  const { canvas: buffer, width: imgW, height: imgH } = state.workingImage;
  const padding = 16;
  const availW = Math.max(1, rect.width - padding * 2);
  const availH = Math.max(1, rect.height - padding * 2);

  const scale = Math.min(availW / imgW, availH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const drawX = (rect.width - drawW) / 2;
  const drawY = (rect.height - drawH) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(buffer, drawX, drawY, drawW, drawH);
}

async function handleFileSelect(event) {
  const input = event.target;
  const file = input.files?.[0];
  // 동일 파일 재선택이 가능하도록 즉시 초기화
  input.value = '';

  if (!file) return;

  clearError();
  setLoading(true);

  try {
    state.workingImage = await loadOptimizedImage(file);
    updateUI();
    renderCanvas();
  } catch (err) {
    showError(err instanceof Error ? err.message : '이미지를 처리하는 중 오류가 발생했습니다.');
  } finally {
    setLoading(false);
  }
}

function handleReset() {
  state.workingImage = null;
  clearError();
  updateUI();
  renderCanvas();
}

function init() {
  elements.cameraInput.addEventListener('change', handleFileSelect);
  elements.galleryInput.addEventListener('change', handleFileSelect);
  elements.resetBtn.addEventListener('click', handleReset);

  const resizeObserver = new ResizeObserver(() => {
    renderCanvas();
  });
  resizeObserver.observe(elements.viewport);

  updateUI();
  renderCanvas();
}

init();
