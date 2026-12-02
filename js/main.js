import { loadOptimizedImage } from './imagePipeline.js';
import {
  PAPER_PRESETS,
  resolvePaperSize,
  computeGridMetrics,
  computeCropFrameRect,
  clampCropTransform,
  drawSquareGrid,
} from './gridEngine.js';
import { attachGestureHandlers } from './gestures.js';
import { buildFilteredCanvas } from './filters.js';
import { renderExportBlob, saveExportedBlob } from './exporter.js';

const SETTINGS_STORAGE_KEY = 'gridSketchSettings.v1';

const elements = {
  topBar: document.querySelector('.top-bar'),
  bottomBar: document.querySelector('.bottom-bar'),
  viewport: document.getElementById('viewport'),
  mainCanvas: document.getElementById('mainCanvas'),
  emptyState: document.getElementById('emptyState'),
  loadingOverlay: document.getElementById('loadingOverlay'),
  errorBanner: document.getElementById('errorBanner'),
  resolutionBadge: document.getElementById('resolutionBadge'),
  zoomResetBtn: document.getElementById('zoomResetBtn'),
  modeToggleBtn: document.getElementById('modeToggleBtn'),
  hideUiBtn: document.getElementById('hideUiBtn'),
  showUiBtn: document.getElementById('showUiBtn'),
  resetBtn: document.getElementById('resetBtn'),
  initialInputGroup: document.getElementById('initialInputGroup'),
  controlsPanel: document.getElementById('controlsPanel'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
  cameraInputCompact: document.getElementById('cameraInputCompact'),
  galleryInputCompact: document.getElementById('galleryInputCompact'),
  paperPresetSelect: document.getElementById('paperPresetSelect'),
  orientationBtn: document.getElementById('orientationBtn'),
  fitModeBtn: document.getElementById('fitModeBtn'),
  customSizeGroup: document.getElementById('customSizeGroup'),
  customWidthInput: document.getElementById('customWidthInput'),
  customHeightInput: document.getElementById('customHeightInput'),
  nxDecBtn: document.getElementById('nxDecBtn'),
  nxSlider: document.getElementById('nxSlider'),
  nxIncBtn: document.getElementById('nxIncBtn'),
  gridReadout: document.getElementById('gridReadout'),
  diagonalToggleBtn: document.getElementById('diagonalToggleBtn'),
  labelToggleBtn: document.getElementById('labelToggleBtn'),
  contrastToggleBtn: document.getElementById('contrastToggleBtn'),
  grayscaleBtn: document.getElementById('grayscaleBtn'),
  posterizeBtn: document.getElementById('posterizeBtn'),
  wakeLockBtn: document.getElementById('wakeLockBtn'),
  exportBtn: document.getElementById('exportBtn'),
};

const state = {
  /** @type {{ canvas: HTMLCanvasElement, width: number, height: number, originalWidth: number, originalHeight: number } | null} */
  workingImage: null,
  /** @type {HTMLCanvasElement | null} */
  filteredCanvas: null,
  /** 'crop' (구도 편집) | 'view' (그리드 잠금/보기) */
  mode: 'crop',
  uiHidden: false,
  wakeLockEnabled: true,
  /** @type {WakeLockSentinel | null} */
  wakeLockSentinel: null,
  paper: {
    presetId: 'a4',
    orientation: 'portrait',
    fitMode: 'contain',
    customWidthMm: 300,
    customHeightMm: 200,
  },
  grid: {
    nx: 4,
    showDiagonals: false,
    showLabels: true,
    contrastMode: 'difference',
  },
  filter: {
    mode: 'none', // 'none' | 'grayscale' | 'posterize'
    levels: 4,    // 3 | 4 | 5
  },
  cropTransform: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  viewTransform: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  viewportSize: { width: 0, height: 0 },
};

function loadSavedSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);

    if (saved.paper && typeof saved.paper === 'object') {
      if (PAPER_PRESETS.some((p) => p.id === saved.paper.presetId)) {
        state.paper.presetId = saved.paper.presetId;
      }
      if (saved.paper.orientation === 'portrait' || saved.paper.orientation === 'landscape') {
        state.paper.orientation = saved.paper.orientation;
      }
      if (saved.paper.fitMode === 'contain' || saved.paper.fitMode === 'cover') {
        state.paper.fitMode = saved.paper.fitMode;
      }
      if (Number.isFinite(Number(saved.paper.customWidthMm))) {
        state.paper.customWidthMm = Math.max(10, Number(saved.paper.customWidthMm));
      }
      if (Number.isFinite(Number(saved.paper.customHeightMm))) {
        state.paper.customHeightMm = Math.max(10, Number(saved.paper.customHeightMm));
      }
    }

    if (saved.grid && typeof saved.grid === 'object') {
      if (Number.isFinite(Number(saved.grid.nx))) {
        state.grid.nx = Math.min(20, Math.max(2, Math.round(Number(saved.grid.nx))));
      }
      if (typeof saved.grid.showDiagonals === 'boolean') {
        state.grid.showDiagonals = saved.grid.showDiagonals;
      }
      if (typeof saved.grid.showLabels === 'boolean') {
        state.grid.showLabels = saved.grid.showLabels;
      }
      if (saved.grid.contrastMode === 'dual' || saved.grid.contrastMode === 'difference') {
        state.grid.contrastMode = saved.grid.contrastMode;
      }
    }

    if (saved.filter && typeof saved.filter === 'object') {
      if (['none', 'grayscale', 'posterize'].includes(saved.filter.mode)) {
        state.filter.mode = saved.filter.mode;
      }
      if ([3, 4, 5].includes(Number(saved.filter.levels))) {
        state.filter.levels = Number(saved.filter.levels);
      }
    }
  } catch {
    // 시크릿 모드 등 localStorage 접근 제한 환경 무시
  }
}

function saveSettings() {
  try {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        paper: state.paper,
        grid: state.grid,
        filter: state.filter,
      })
    );
  } catch {
    // 저장 실패 시 무시
  }
}

function rebuildFilteredBuffer() {
  if (!state.workingImage) {
    state.filteredCanvas = null;
    return;
  }
  state.filteredCanvas = buildFilteredCanvas(state.workingImage.canvas, {
    mode: state.filter.mode,
    levels: state.filter.levels,
    autoContrast: true,
  });
}

function clampViewTransform(transform, frame) {
  const scale = Math.min(5, Math.max(1, transform.scale));
  if (scale <= 1.001) {
    return { scale: 1, offsetX: 0, offsetY: 0 };
  }
  const maxOffsetX = (frame.width * (scale - 1)) / 2 + 40;
  const maxOffsetY = (frame.height * (scale - 1)) / 2 + 40;
  return {
    scale,
    offsetX: Math.min(maxOffsetX, Math.max(-maxOffsetX, transform.offsetX)),
    offsetY: Math.min(maxOffsetY, Math.max(-maxOffsetY, transform.offsetY)),
  };
}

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

function getCurrentFrame() {
  const { width, height } = state.viewportSize;
  if (width <= 0 || height <= 0) return null;
  const { widthMm, heightMm } = resolvePaperSize(state.paper, state.workingImage);
  return computeCropFrameRect(width, height, widthMm / heightMm, 26);
}

function syncCropBounds(resetToFit = false) {
  if (!state.workingImage) return;
  const frame = getCurrentFrame();
  if (!frame) return;

  const activeFitMode = state.paper.presetId === 'original' ? 'contain' : state.paper.fitMode;

  if (resetToFit) {
    const targetScale =
      activeFitMode === 'contain'
        ? Math.min(frame.width / state.workingImage.width, frame.height / state.workingImage.height)
        : Math.max(frame.width / state.workingImage.width, frame.height / state.workingImage.height);
    state.cropTransform = { scale: targetScale, offsetX: 0, offsetY: 0 };
  } else {
    state.cropTransform = clampCropTransform(
      state.cropTransform,
      state.workingImage,
      frame,
      activeFitMode
    );
  }
}

function updateUI() {
  const hasImage = Boolean(state.workingImage);
  const hideBars = hasImage && state.uiHidden;
  elements.topBar.classList.toggle('hidden', hideBars);
  elements.bottomBar.classList.toggle('hidden', hideBars);
  elements.showUiBtn.classList.toggle('hidden', !hideBars);

  elements.emptyState.classList.toggle('hidden', hasImage);
  elements.initialInputGroup.classList.toggle('hidden', hasImage);
  elements.controlsPanel.classList.toggle('hidden', !hasImage);
  elements.modeToggleBtn.classList.toggle('hidden', !hasImage);
  elements.hideUiBtn.classList.toggle('hidden', !hasImage);
  elements.resetBtn.disabled = !hasImage;

  const isCropMode = state.mode === 'crop';
  elements.modeToggleBtn.textContent = isCropMode ? '구도 편집 중' : '구도 잠금됨';
  elements.modeToggleBtn.classList.toggle('locked', !isCropMode);
  elements.zoomResetBtn.classList.toggle(
    'hidden',
    !hasImage || isCropMode || state.viewTransform.scale <= 1.01
  );
  elements.zoomResetBtn.textContent = `${state.viewTransform.scale.toFixed(1)}x`;

  if (!hasImage) {
    elements.resolutionBadge.textContent = '사진 없음';
  } else {
    const { width, height } = state.workingImage;
    elements.resolutionBadge.textContent = `${width}×${height}`;
  }

  const { widthMm, heightMm } = resolvePaperSize(state.paper, state.workingImage);
  const metrics = computeGridMetrics(widthMm, heightMm, state.grid.nx);
  const isOriginal = state.paper.presetId === 'original';

  elements.paperPresetSelect.value = state.paper.presetId;
  elements.orientationBtn.textContent = state.paper.orientation === 'portrait' ? '세로' : '가로';
  elements.orientationBtn.disabled = isOriginal;

  elements.fitModeBtn.textContent = state.paper.fitMode === 'contain' ? '전체 맞춤' : '채우기';
  elements.fitModeBtn.disabled = isOriginal;

  elements.customSizeGroup.classList.toggle('hidden', state.paper.presetId !== 'custom');
  elements.customWidthInput.value = String(state.paper.customWidthMm);
  elements.customHeightInput.value = String(state.paper.customHeightMm);

  elements.nxSlider.value = String(state.grid.nx);
  elements.gridReadout.textContent = `${state.grid.nx}×${metrics.ny.toFixed(2)} · ${metrics.cellMm.toFixed(1)}mm`;

  elements.diagonalToggleBtn.classList.toggle('active', state.grid.showDiagonals);
  elements.labelToggleBtn.classList.toggle('active', state.grid.showLabels);
  elements.contrastToggleBtn.textContent = state.grid.contrastMode === 'dual' ? '이중선' : '반전선';
  elements.contrastToggleBtn.classList.toggle('active', state.grid.contrastMode === 'difference');

  elements.grayscaleBtn.classList.toggle('active', state.filter.mode === 'grayscale');
  const isPosterize = state.filter.mode === 'posterize';
  elements.posterizeBtn.classList.toggle('active', isPosterize);
  elements.posterizeBtn.textContent = isPosterize ? `명도 ${state.filter.levels}단` : '명도';

  const wakeLockSupported = 'wakeLock' in navigator;
  elements.wakeLockBtn.disabled = !wakeLockSupported;
  elements.wakeLockBtn.classList.toggle('active', wakeLockSupported && state.wakeLockEnabled);
  if (!wakeLockSupported) {
    elements.wakeLockBtn.textContent = '화면 유지 미지원';
  }
}

function renderCanvas() {
  const { viewport, mainCanvas } = elements;
  const rect = viewport.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  state.viewportSize = { width: rect.width, height: rect.height };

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

  syncCropBounds(false);
  const frame = getCurrentFrame();
  if (!frame) return;

  const buffer = state.filteredCanvas || state.workingImage.canvas;
  const { width: imgW, height: imgH } = state.workingImage;
  const { scale, offsetX, offsetY } = state.cropTransform;
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const centerX = frame.x + frame.width / 2 + offsetX;
  const centerY = frame.y + frame.height / 2 + offsetY;
  const drawX = centerX - drawW / 2;
  const drawY = centerY - drawH / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let activeGridFrame = frame;

  if (state.mode === 'crop') {
    // 구도 편집 모드: 여백 구분용 프레임 배경 + 전체 이미지 + 프레임 바깥 어두운 마스킹
    ctx.fillStyle = '#18181f';
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
    ctx.drawImage(buffer, drawX, drawY, drawW, drawH);

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.rect(0, 0, rect.width, rect.height);
    ctx.rect(frame.x, frame.y, frame.width, frame.height);
    ctx.fill('evenodd');
    ctx.restore();
  } else {
    // 구도 잠금(보기) 모드: 1x~5x 독립 줌/패닝 적용
    const vs = state.viewTransform.scale;
    const vx = state.viewTransform.offsetX;
    const vy = state.viewTransform.offsetY;
    const zoomedFrame = {
      x: frame.x + (frame.width * (1 - vs)) / 2 + vx,
      y: frame.y + (frame.height * (1 - vs)) / 2 + vy,
      width: frame.width * vs,
      height: frame.height * vs,
    };
    activeGridFrame = zoomedFrame;

    const zDrawW = drawW * vs;
    const zDrawH = drawH * vs;
    const zCenterX = zoomedFrame.x + zoomedFrame.width / 2 + offsetX * vs;
    const zCenterY = zoomedFrame.y + zoomedFrame.height / 2 + offsetY * vs;

    ctx.save();
    ctx.beginPath();
    ctx.rect(zoomedFrame.x, zoomedFrame.y, zoomedFrame.width, zoomedFrame.height);
    ctx.clip();
    ctx.fillStyle = '#18181f';
    ctx.fillRect(zoomedFrame.x, zoomedFrame.y, zoomedFrame.width, zoomedFrame.height);
    ctx.drawImage(buffer, zCenterX - zDrawW / 2, zCenterY - zDrawH / 2, zDrawW, zDrawH);
    ctx.restore();
  }

  const { widthMm, heightMm } = resolvePaperSize(state.paper, state.workingImage);
  const metrics = computeGridMetrics(widthMm, heightMm, state.grid.nx);

  drawSquareGrid(ctx, activeGridFrame, {
    nx: state.grid.nx,
    ny: metrics.ny,
    showDiagonals: state.grid.showDiagonals,
    showLabels: state.grid.showLabels,
    contrastMode: state.grid.contrastMode,
  });
}

async function syncWakeLock() {
  if (!('wakeLock' in navigator)) return;

  const shouldHold = Boolean(state.workingImage) && state.wakeLockEnabled && document.visibilityState === 'visible';

  if (!shouldHold) {
    if (state.wakeLockSentinel) {
      try {
        await state.wakeLockSentinel.release();
      } catch {
        // 이미 해제된 경우 무시
      }
      state.wakeLockSentinel = null;
    }
    return;
  }

  if (state.wakeLockSentinel) return;

  try {
    state.wakeLockSentinel = await navigator.wakeLock.request('screen');
    state.wakeLockSentinel.addEventListener('release', () => {
      state.wakeLockSentinel = null;
    });
  } catch {
    // 저전력 모드 또는 브라우저 정책으로 거절된 경우 앱 동작 유지
  }
}

async function handleExport() {
  if (!state.workingImage) return;
  const frame = getCurrentFrame();
  if (!frame) return;

  clearError();
  setLoading(true);

  try {
    const { widthMm, heightMm } = resolvePaperSize(state.paper, state.workingImage);
    const metrics = computeGridMetrics(widthMm, heightMm, state.grid.nx);
    const blob = await renderExportBlob({
      workingImage: {
        canvas: state.filteredCanvas || state.workingImage.canvas,
        width: state.workingImage.width,
        height: state.workingImage.height,
      },
      cropTransform: state.cropTransform,
      viewportFrame: frame,
      gridOptions: {
        nx: state.grid.nx,
        ny: metrics.ny,
        showDiagonals: state.grid.showDiagonals,
        showLabels: state.grid.showLabels,
        contrastMode: state.grid.contrastMode,
      },
    });
    await saveExportedBlob(blob);
  } catch (err) {
    showError(err instanceof Error ? err.message : '이미지 저장 중 오류가 발생했습니다.');
  } finally {
    setLoading(false);
  }
}

async function handleFileSelect(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = '';

  if (!file) return;

  clearError();
  setLoading(true);

  try {
    state.workingImage = await loadOptimizedImage(file);
    state.mode = 'crop';
    state.viewTransform = { scale: 1, offsetX: 0, offsetY: 0 };
    rebuildFilteredBuffer();
    syncCropBounds(true);
    updateUI();
    renderCanvas();
    syncWakeLock();
  } catch (err) {
    showError(err instanceof Error ? err.message : '이미지를 처리하는 중 오류가 발생했습니다.');
  } finally {
    setLoading(false);
  }
}

function handleReset() {
  state.workingImage = null;
  state.filteredCanvas = null;
  state.mode = 'crop';
  state.uiHidden = false;
  state.viewTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  clearError();
  syncWakeLock();
  updateUI();
  renderCanvas();
}

function populatePaperPresets() {
  elements.paperPresetSelect.innerHTML = '';
  for (const preset of PAPER_PRESETS) {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = preset.label;
    elements.paperPresetSelect.appendChild(option);
  }
}

function setNx(nextNx) {
  state.grid.nx = Math.min(20, Math.max(2, nextNx));
  saveSettings();
  updateUI();
  renderCanvas();
}

function init() {
  populatePaperPresets();
  loadSavedSettings();

  elements.cameraInput.addEventListener('change', handleFileSelect);
  elements.galleryInput.addEventListener('change', handleFileSelect);
  elements.cameraInputCompact.addEventListener('change', handleFileSelect);
  elements.galleryInputCompact.addEventListener('change', handleFileSelect);
  elements.resetBtn.addEventListener('click', handleReset);

  elements.hideUiBtn.addEventListener('click', () => {
    state.uiHidden = true;
    updateUI();
  });

  elements.showUiBtn.addEventListener('click', () => {
    state.uiHidden = false;
    updateUI();
  });

  elements.modeToggleBtn.addEventListener('click', () => {
    state.mode = state.mode === 'crop' ? 'view' : 'crop';
    if (state.mode === 'crop') {
      state.viewTransform = { scale: 1, offsetX: 0, offsetY: 0 };
    }
    updateUI();
    renderCanvas();
  });

  elements.zoomResetBtn.addEventListener('click', () => {
    state.viewTransform = { scale: 1, offsetX: 0, offsetY: 0 };
    updateUI();
    renderCanvas();
  });

  elements.paperPresetSelect.addEventListener('change', (e) => {
    state.paper.presetId = e.target.value;
    syncCropBounds(true);
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.orientationBtn.addEventListener('click', () => {
    state.paper.orientation = state.paper.orientation === 'portrait' ? 'landscape' : 'portrait';
    syncCropBounds(true);
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.fitModeBtn.addEventListener('click', () => {
    state.paper.fitMode = state.paper.fitMode === 'contain' ? 'cover' : 'contain';
    syncCropBounds(true);
    saveSettings();
    updateUI();
    renderCanvas();
  });

  const handleCustomSizeChange = () => {
    state.paper.customWidthMm = Math.max(10, Number(elements.customWidthInput.value) || 300);
    state.paper.customHeightMm = Math.max(10, Number(elements.customHeightInput.value) || 200);
    syncCropBounds(false);
    saveSettings();
    updateUI();
    renderCanvas();
  };
  elements.customWidthInput.addEventListener('change', handleCustomSizeChange);
  elements.customHeightInput.addEventListener('change', handleCustomSizeChange);

  elements.nxDecBtn.addEventListener('click', () => setNx(state.grid.nx - 1));
  elements.nxIncBtn.addEventListener('click', () => setNx(state.grid.nx + 1));
  elements.nxSlider.addEventListener('input', (e) => setNx(Number(e.target.value)));

  elements.diagonalToggleBtn.addEventListener('click', () => {
    state.grid.showDiagonals = !state.grid.showDiagonals;
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.labelToggleBtn.addEventListener('click', () => {
    state.grid.showLabels = !state.grid.showLabels;
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.contrastToggleBtn.addEventListener('click', () => {
    state.grid.contrastMode = state.grid.contrastMode === 'dual' ? 'difference' : 'dual';
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.grayscaleBtn.addEventListener('click', () => {
    state.filter.mode = state.filter.mode === 'grayscale' ? 'none' : 'grayscale';
    rebuildFilteredBuffer();
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.posterizeBtn.addEventListener('click', () => {
    if (state.filter.mode !== 'posterize') {
      state.filter.mode = 'posterize';
      state.filter.levels = 3;
    } else if (state.filter.levels < 5) {
      state.filter.levels += 1;
    } else {
      state.filter.mode = 'none';
    }
    rebuildFilteredBuffer();
    saveSettings();
    updateUI();
    renderCanvas();
  });

  elements.wakeLockBtn.addEventListener('click', () => {
    state.wakeLockEnabled = !state.wakeLockEnabled;
    updateUI();
    syncWakeLock();
  });

  elements.exportBtn.addEventListener('click', handleExport);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncWakeLock();
    }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // 로컬 file:// 등 미지원 환경 무시
      });
    });
  }

  attachGestureHandlers(elements.viewport, {
    isEnabled: () => Boolean(state.workingImage),
    onPan: (dx, dy) => {
      const frame = getCurrentFrame();
      if (!frame || !state.workingImage) return;

      if (state.mode === 'view') {
        state.viewTransform = clampViewTransform(
          {
            ...state.viewTransform,
            offsetX: state.viewTransform.offsetX + dx,
            offsetY: state.viewTransform.offsetY + dy,
          },
          frame
        );
        renderCanvas();
        return;
      }

      const activeFitMode = state.paper.presetId === 'original' ? 'contain' : state.paper.fitMode;
      state.cropTransform = clampCropTransform(
        {
          ...state.cropTransform,
          offsetX: state.cropTransform.offsetX + dx,
          offsetY: state.cropTransform.offsetY + dy,
        },
        state.workingImage,
        frame,
        activeFitMode
      );
      renderCanvas();
    },
    onZoom: (factor, clientX, clientY, panDx = 0, panDy = 0) => {
      const frame = getCurrentFrame();
      if (!frame || !state.workingImage) return;

      const rect = elements.viewport.getBoundingClientRect();
      const pointerX = clientX - rect.left;
      const pointerY = clientY - rect.top;
      const frameCenterX = frame.x + frame.width / 2;
      const frameCenterY = frame.y + frame.height / 2;

      if (state.mode === 'view') {
        const prevScale = state.viewTransform.scale;
        const nextScale = Math.min(5, Math.max(1, prevScale * factor));
        const actualFactor = nextScale / prevScale;

        const relX = pointerX - (frameCenterX + state.viewTransform.offsetX);
        const relY = pointerY - (frameCenterY + state.viewTransform.offsetY);

        state.viewTransform = clampViewTransform(
          {
            scale: nextScale,
            offsetX: state.viewTransform.offsetX - relX * (actualFactor - 1) + panDx,
            offsetY: state.viewTransform.offsetY - relY * (actualFactor - 1) + panDy,
          },
          frame
        );
        updateUI();
        renderCanvas();
        return;
      }

      const activeFitMode = state.paper.presetId === 'original' ? 'contain' : state.paper.fitMode;

      const prevScale = state.cropTransform.scale;
      const clampedNext = clampCropTransform(
        { ...state.cropTransform, scale: prevScale * factor },
        state.workingImage,
        frame,
        activeFitMode
      );
      const actualFactor = clampedNext.scale / prevScale;

      const relX = pointerX - (frameCenterX + state.cropTransform.offsetX);
      const relY = pointerY - (frameCenterY + state.cropTransform.offsetY);

      state.cropTransform = clampCropTransform(
        {
          scale: clampedNext.scale,
          offsetX: state.cropTransform.offsetX - relX * (actualFactor - 1) + panDx,
          offsetY: state.cropTransform.offsetY - relY * (actualFactor - 1) + panDy,
        },
        state.workingImage,
        frame,
        activeFitMode
      );
      renderCanvas();
    },
  });

  const resizeObserver = new ResizeObserver(() => {
    const rect = elements.viewport.getBoundingClientRect();
    state.viewportSize = { width: rect.width, height: rect.height };
    renderCanvas();
  });
  resizeObserver.observe(elements.viewport);

  updateUI();
  renderCanvas();
}

init();
