export const MAX_WORKING_DIMENSION = 2048;

/**
 * 긴 변이 maxDim을 초과하지 않도록 원본 비율을 유지한 목표 해상도를 계산한다.
 * @param {number} width
 * @param {number} height
 * @param {number} [maxDim=MAX_WORKING_DIMENSION]
 * @returns {{ width: number, height: number }}
 */
export function computeTargetDimensions(width, height, maxDim = MAX_WORKING_DIMENSION) {
  if (width <= 0 || height <= 0) {
    throw new Error('유효하지 않은 이미지 크기입니다.');
  }

  const longest = Math.max(width, height);
  if (longest <= maxDim) {
    return { width, height };
  }

  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * 소스를 목표 크기의 메모리 캔버스(오프스크린 버퍼)에 그려 반환한다.
 * @param {CanvasImageSource} source
 * @param {number} targetWidth
 * @param {number} targetHeight
 * @returns {HTMLCanvasElement}
 */
function rasterizeToBuffer(source, targetWidth, targetHeight) {
  const buffer = document.createElement('canvas');
  buffer.width = targetWidth;
  buffer.height = targetHeight;

  const ctx = buffer.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('2D 캔버스 컨텍스트를 초기화할 수 없습니다.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  return buffer;
}

/**
 * ImageBitmap 미지원 환경을 위한 HTMLImageElement 기반 디코딩 fallback.
 * @param {File} file
 * @returns {Promise<{ canvas: HTMLCanvasElement, width: number, height: number, originalWidth: number, originalHeight: number }>}
 */
function loadViaImageElement(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    const cleanup = () => URL.revokeObjectURL(objectUrl);

    img.onload = () => {
      try {
        const originalWidth = img.naturalWidth;
        const originalHeight = img.naturalHeight;
        const { width, height } = computeTargetDimensions(originalWidth, originalHeight);
        const canvas = rasterizeToBuffer(img, width, height);
        cleanup();
        resolve({ canvas, width, height, originalWidth, originalHeight });
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('이미지를 불러올 수 없습니다. 지원되지 않는 형식(예: HEIC)이거나 손상된 파일일 수 있습니다.'));
    };

    img.src = objectUrl;
  });
}

/**
 * 업로드/촬영된 이미지 파일을 디코딩하고 긴 변 최대 2048px의 작업용 캔버스 버퍼로 변환한다.
 * @param {File} file
 * @returns {Promise<{ canvas: HTMLCanvasElement, width: number, height: number, originalWidth: number, originalHeight: number }>}
 */
export async function loadOptimizedImage(file) {
  if (!file) {
    throw new Error('선택된 파일이 없습니다.');
  }

  if (typeof createImageBitmap === 'function') {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
      const originalWidth = bitmap.width;
      const originalHeight = bitmap.height;
      const { width, height } = computeTargetDimensions(originalWidth, originalHeight);
      const canvas = rasterizeToBuffer(bitmap, width, height);
      return { canvas, width, height, originalWidth, originalHeight };
    } catch {
      // 일부 브라우저/코덱에서 createImageBitmap 실패 시 Image 요소로 fallback
      return loadViaImageElement(file);
    } finally {
      if (bitmap && typeof bitmap.close === 'function') {
        bitmap.close();
      }
    }
  }

  return loadViaImageElement(file);
}
