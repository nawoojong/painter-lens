/**
 * 휘도 기반 흑백 변환 및 3~5단계 명도 단순화(Posterize) 필터를 적용한 오프스크린 캔버스를 생성한다.
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {{ mode: 'none' | 'grayscale' | 'posterize', levels: number, autoContrast: boolean }} options
 * @returns {HTMLCanvasElement}
 */
export function buildFilteredCanvas(sourceCanvas, options) {
  if (!options || options.mode === 'none') {
    return sourceCanvas;
  }

  const width = sourceCanvas.width;
  const height = sourceCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;

  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const outCtx = outCanvas.getContext('2d');
  if (!srcCtx || !outCtx) {
    return sourceCanvas;
  }

  const imageData = srcCtx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const len = data.length;

  if (options.mode === 'grayscale') {
    for (let i = 0; i < len; i += 4) {
      const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      data[i] = y;
      data[i + 1] = y;
      data[i + 2] = y;
    }
    outCtx.putImageData(imageData, 0, 0);
    return outCanvas;
  }

  // Posterize (명도 단계화: 3~5단계)
  const levels = Math.min(5, Math.max(3, Math.round(options.levels || 4)));
  let minY = 255;
  let maxY = 0;

  if (options.autoContrast) {
    // 4픽셀 간격 샘플링으로 빠르고 안정적인 최소/최대 휘도 파악
    for (let i = 0; i < len; i += 16) {
      const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  } else {
    minY = 0;
    maxY = 255;
  }

  const range = maxY - minY > 8 ? maxY - minY : 255;
  const baseMin = maxY - minY > 8 ? minY : 0;

  for (let i = 0; i < len; i += 4) {
    const rawY = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const normalized = Math.min(1, Math.max(0, (rawY - baseMin) / range));
    const bucket = Math.min(levels - 1, Math.floor(normalized * levels));
    const quantized = Math.round((bucket / (levels - 1)) * 255);

    data[i] = quantized;
    data[i + 1] = quantized;
    data[i + 2] = quantized;
  }

  outCtx.putImageData(imageData, 0, 0);
  return outCanvas;
}
