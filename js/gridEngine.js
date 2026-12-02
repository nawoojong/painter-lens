export const PAPER_PRESETS = [
  { id: 'original', label: '원본 비율 (크롭 없음)', widthMm: 297, heightMm: 210 },
  { id: 'a4', label: 'A4 (210×297mm)', widthMm: 210, heightMm: 297 },
  { id: 'a3', label: 'A3 (297×420mm)', widthMm: 297, heightMm: 420 },
  { id: 'f4', label: 'F4호 (334×242mm)', widthMm: 334, heightMm: 242 },
  { id: 'f6', label: 'F6호 (410×318mm)', widthMm: 410, heightMm: 318 },
  { id: 'f8', label: 'F8호 (455×379mm)', widthMm: 455, heightMm: 379 },
  { id: 'f10', label: 'F10호 (530×455mm)', widthMm: 530, heightMm: 455 },
  { id: '4:3', label: '4:3 표준', widthMm: 280, heightMm: 210 },
  { id: '3:2', label: '3:2 사진', widthMm: 300, heightMm: 200 },
  { id: '1:1', label: '1:1 정방형', widthMm: 250, heightMm: 250 },
  { id: 'custom', label: '사용자 지정 (mm)', widthMm: 300, heightMm: 200 },
];

/**
 * 열 인덱스를 엑셀식 알파벳 라벨(A..Z, AA..AD)로 변환한다.
 * @param {number} index 0-based index
 * @returns {string}
 */
export function getColumnLabel(index) {
  let n = index;
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * 용지 프리셋과 방향(portrait/landscape)에 따른 실제 물리 크기(mm)를 반환한다.
 * @param {{ presetId: string, orientation: 'portrait' | 'landscape', customWidthMm: number, customHeightMm: number }} paper
 * @param {{ width: number, height: number } | null} [imageSize=null]
 * @returns {{ widthMm: number, heightMm: number }}
 */
export function resolvePaperSize(paper, imageSize = null) {
  if (paper.presetId === 'original' && imageSize && imageSize.width > 0 && imageSize.height > 0) {
    const longestMm = 297;
    const scale = longestMm / Math.max(imageSize.width, imageSize.height);
    return {
      widthMm: imageSize.width * scale,
      heightMm: imageSize.height * scale,
    };
  }

  let baseW = paper.customWidthMm;
  let baseH = paper.customHeightMm;

  if (paper.presetId !== 'custom') {
    const preset = PAPER_PRESETS.find((p) => p.id === paper.presetId) || PAPER_PRESETS[1];
    baseW = preset.widthMm;
    baseH = preset.heightMm;
  }

  const safeW = Math.max(10, Number(baseW) || 210);
  const safeH = Math.max(10, Number(baseH) || 297);
  const shortSide = Math.min(safeW, safeH);
  const longSide = Math.max(safeW, safeH);

  if (paper.orientation === 'landscape') {
    return { widthMm: longSide, heightMm: shortSide };
  }
  return { widthMm: shortSide, heightMm: longSide };
}

/**
 * 도화지 크기(W, H)와 가로 칸 수(Nx)로 한 칸 크기(S mm) 및 세로 칸 수(Ny)를 계산한다.
 * @param {number} widthMm
 * @param {number} heightMm
 * @param {number} nx
 * @returns {{ cellMm: number, ny: number, fullRows: number, remainderRatio: number }}
 */
export function computeGridMetrics(widthMm, heightMm, nx) {
  const safeNx = Math.min(30, Math.max(2, Math.round(nx)));
  const cellMm = widthMm / safeNx;
  const ny = heightMm / cellMm;
  const fullRows = Math.floor(ny + 1e-9);
  const remainderRatio = Math.max(0, ny - fullRows);

  return {
    cellMm,
    ny,
    fullRows,
    remainderRatio,
  };
}

/**
 * 뷰포트 크기와 도화지 비율에 맞는 크롭 프레임 사각형을 계산한다.
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} aspectRatio width / height
 * @param {number} [padding=28]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function computeCropFrameRect(viewportW, viewportH, aspectRatio, padding = 28) {
  const availW = Math.max(40, viewportW - padding * 2);
  const availH = Math.max(40, viewportH - padding * 2);

  let width = availW;
  let height = width / aspectRatio;

  if (height > availH) {
    height = availH;
    width = height * aspectRatio;
  }

  return {
    x: (viewportW - width) / 2,
    y: (viewportH - height) / 2,
    width,
    height,
  };
}

/**
 * 맞춤 모드('cover' | 'contain')에 따라 최소 배율 및 이동 범위를 제한한다.
 * @param {{ scale: number, offsetX: number, offsetY: number }} transform
 * @param {{ width: number, height: number }} imageSize
 * @param {{ width: number, height: number }} frameSize
 * @param {'cover' | 'contain'} [fitMode='cover']
 * @param {number} [maxScaleFactor=6]
 * @returns {{ scale: number, offsetX: number, offsetY: number }}
 */
export function clampCropTransform(
  transform,
  imageSize,
  frameSize,
  fitMode = 'cover',
  maxScaleFactor = 6
) {
  const coverScale = Math.max(
    frameSize.width / imageSize.width,
    frameSize.height / imageSize.height
  );
  const containScale = Math.min(
    frameSize.width / imageSize.width,
    frameSize.height / imageSize.height
  );

  const minScale = fitMode === 'contain' ? containScale : coverScale;
  const maxScale = coverScale * maxScaleFactor;
  const scale = Math.min(maxScale, Math.max(minScale, transform.scale));

  const drawnW = imageSize.width * scale;
  const drawnH = imageSize.height * scale;

  const maxOffsetX = Math.abs(drawnW - frameSize.width) / 2;
  const maxOffsetY = Math.abs(drawnH - frameSize.height) / 2;

  return {
    scale,
    offsetX: Math.min(maxOffsetX, Math.max(-maxOffsetX, transform.offsetX)),
    offsetY: Math.min(maxOffsetY, Math.max(-maxOffsetY, transform.offsetY)),
  };
}

/**
 * 크롭 프레임 위에 정사각형 그리드(Δx = Δy), 45° 대각선 보조선, 좌표 라벨을 렌더링한다.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number, width: number, height: number }} frame
 * @param {{ nx: number, ny: number, showDiagonals: boolean, showLabels: boolean, contrastMode: 'dual' | 'difference' }} options
 */
export function drawSquareGrid(ctx, frame, options) {
  const { nx, ny, showDiagonals, showLabels, contrastMode } = options;
  const cellPx = frame.width / nx;
  const totalRows = Math.ceil(ny - 1e-9);

  ctx.save();
  ctx.beginPath();
  ctx.rect(frame.x, frame.y, frame.width, frame.height);
  ctx.clip();

  if (contrastMode === 'difference') {
    ctx.globalCompositeOperation = 'difference';
  }

  // 1. 45° 대각선 보조선 (자투리 행도 정사각형 높이 cellPx 기준으로 그려 45° 기울기 유지)
  if (showDiagonals) {
    const drawDiagonalPass = (strokeStyle, lineWidth) => {
      ctx.beginPath();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;

      for (let row = 0; row < totalRows; row += 1) {
        const y0 = frame.y + row * cellPx;
        const y1 = y0 + cellPx;
        for (let col = 0; col < nx; col += 1) {
          const x0 = frame.x + col * cellPx;
          const x1 = x0 + cellPx;
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.moveTo(x1, y0);
          ctx.lineTo(x0, y1);
        }
      }
      ctx.stroke();
    };

    if (contrastMode === 'difference') {
      drawDiagonalPass('rgba(255, 255, 255, 0.35)', 1);
    } else {
      drawDiagonalPass('rgba(0, 0, 0, 0.35)', 2);
      drawDiagonalPass('rgba(255, 255, 255, 0.38)', 0.9);
    }
  }

  // 2. 정사각형 격자선 (Δx = Δy = cellPx)
  const drawGridLinesPass = (strokeStyle, lineWidth) => {
    ctx.beginPath();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;

    for (let col = 1; col < nx; col += 1) {
      const x = Math.round(frame.x + col * cellPx) + 0.5;
      ctx.moveTo(x, frame.y);
      ctx.lineTo(x, frame.y + frame.height);
    }

    const fullRows = Math.floor(ny + 1e-9);
    for (let row = 1; row <= fullRows; row += 1) {
      const yPos = frame.y + row * cellPx;
      if (yPos < frame.y + frame.height - 0.5) {
        const y = Math.round(yPos) + 0.5;
        ctx.moveTo(frame.x, y);
        ctx.lineTo(frame.x + frame.width, y);
      }
    }

    ctx.stroke();
  };

  if (contrastMode === 'difference') {
    drawGridLinesPass('rgba(255, 255, 255, 0.85)', 1.2);
  } else {
    drawGridLinesPass('rgba(0, 0, 0, 0.55)', 2.4);
    drawGridLinesPass('rgba(255, 255, 255, 0.92)', 1);
  }

  ctx.restore();

  // 3. 크롭 프레임 외곽선
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(
    Math.round(frame.x) + 0.5,
    Math.round(frame.y) + 0.5,
    Math.round(frame.width),
    Math.round(frame.height)
  );
  ctx.restore();

  // 4. 좌표 인덱스 라벨 (상단 A, B, C... / 좌측 1, 2, 3...)
  if (showLabels) {
    ctx.save();
    const fontSize = Math.max(9, Math.min(12, Math.floor(cellPx * 0.36)));
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawLabel = (text, x, y) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, x, y);
    };

    for (let col = 0; col < nx; col += 1) {
      const cx = frame.x + (col + 0.5) * cellPx;
      drawLabel(getColumnLabel(col), cx, frame.y - 10);
    }

    for (let row = 0; row < totalRows; row += 1) {
      const rowHeight = Math.min(cellPx, frame.height - row * cellPx);
      if (rowHeight < 10) continue;
      const cy = frame.y + row * cellPx + rowHeight / 2;
      drawLabel(String(row + 1), frame.x - 11, cy);
    }

    ctx.restore();
  }
}
