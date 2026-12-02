import { drawSquareGrid } from './gridEngine.js';

const EXPORT_MAX_DIMENSION = 2048;

/**
 * 전체 크롭 영역 기준으로 이미지와 정사각형 그리드를 고해상도 PNG Blob으로 합성한다.
 * @param {{
 *   workingImage: { canvas: HTMLCanvasElement, width: number, height: number },
 *   cropTransform: { scale: number, offsetX: number, offsetY: number },
 *   viewportFrame: { x: number, y: number, width: number, height: number },
 *   gridOptions: { nx: number, ny: number, showDiagonals: boolean, showLabels: boolean, contrastMode: 'dual' | 'difference' },
 * }} params
 * @returns {Promise<Blob>}
 */
export async function renderExportBlob({
  workingImage,
  cropTransform,
  viewportFrame,
  gridOptions,
}) {
  const aspect = viewportFrame.width / viewportFrame.height;
  let frameW = EXPORT_MAX_DIMENSION;
  let frameH = frameW / aspect;
  if (frameH > EXPORT_MAX_DIMENSION) {
    frameH = EXPORT_MAX_DIMENSION;
    frameW = frameH * aspect;
  }

  frameW = Math.round(frameW);
  frameH = Math.round(frameH);

  const labelMargin = gridOptions.showLabels ? 36 : 8;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = frameW + labelMargin * 2;
  exportCanvas.height = frameH + labelMargin * 2;

  const ctx = exportCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('내보내기 캔버스를 초기화할 수 없습니다.');
  }

  ctx.fillStyle = '#0b0b0d';
  ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

  const exportFrame = {
    x: labelMargin,
    y: labelMargin,
    width: frameW,
    height: frameH,
  };

  const ratio = frameW / viewportFrame.width;
  const drawW = workingImage.width * cropTransform.scale * ratio;
  const drawH = workingImage.height * cropTransform.scale * ratio;
  const centerX = exportFrame.x + exportFrame.width / 2 + cropTransform.offsetX * ratio;
  const centerY = exportFrame.y + exportFrame.height / 2 + cropTransform.offsetY * ratio;

  ctx.save();
  ctx.beginPath();
  ctx.rect(exportFrame.x, exportFrame.y, exportFrame.width, exportFrame.height);
  ctx.clip();
  ctx.fillStyle = '#18181f';
  ctx.fillRect(exportFrame.x, exportFrame.y, exportFrame.width, exportFrame.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(workingImage.canvas, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
  ctx.restore();

  drawSquareGrid(ctx, exportFrame, gridOptions);

  return new Promise((resolve, reject) => {
    exportCanvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('이미지 인코딩에 실패했습니다.'));
        }
      },
      'image/png'
    );
  });
}

/**
 * 생성된 PNG Blob을 Web Share API 우선으로 공유/저장하고, 미지원 시 파일 다운로드를 실행한다.
 * @param {Blob} blob
 */
export async function saveExportedBlob(blob) {
  const filename = `grid-sketch-${Date.now()}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: 'Grid Sketch',
      });
      return;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      // 공유 시트 실패 시 일반 다운로드로 fallback
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
