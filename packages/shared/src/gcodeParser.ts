export type GCodePositioningMode = 'G90' | 'G91';
export type GCodeMotionMode = 'G00' | 'G01' | 'G02' | 'G03';
export type GCodeSegmentKind = 'rapid' | 'cut';
export type GCodeUnits = 'mm' | 'in';

export interface GCodePoint3D {
  x: number;
  y: number;
  z: number;
}

export interface GCodePoint2D {
  x: number;
  y: number;
}

export interface GCodeLinearSegment {
  mode: 'G00' | 'G01';
  kind: GCodeSegmentKind;
  lineNumber: number;
  rawLine: string;
  positioningMode: GCodePositioningMode;
  from: GCodePoint3D;
  to: GCodePoint3D;
  length: number;
}

export interface GCodeArcSegment {
  mode: 'G02' | 'G03';
  kind: 'cut';
  lineNumber: number;
  rawLine: string;
  positioningMode: GCodePositioningMode;
  from: GCodePoint3D;
  to: GCodePoint3D;
  center: GCodePoint2D;
  radius: number;
  startAngle: number;
  endAngle: number;
  sweepAngle: number;
  clockwise: boolean;
  length: number;
}

export type GCodeSegment = GCodeLinearSegment | GCodeArcSegment;

export interface GCodeBoundingBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface GCodeParseWarning {
  lineNumber: number;
  message: string;
}

export interface GCodeParseResult {
  segments: GCodeSegment[];
  totalPathLength: number;
  rapidPathLength: number;
  cutPathLength: number;
  rapidMoveCount: number;
  cutMoveCount: number;
  boundingBox: GCodeBoundingBox;
  units: GCodeUnits;
  lineCount: number;
  warnings: GCodeParseWarning[];
}

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-9;

interface ParsedLineWords {
  gCodes: number[];
  x?: number;
  y?: number;
  z?: number;
  i?: number;
  j?: number;
  r?: number;
}

function stripComments(line: string): string {
  const withoutParens = line.replace(/\([^)]*\)/g, ' ');
  const semicolonIdx = withoutParens.indexOf(';');
  const noSemicolon =
    semicolonIdx >= 0 ? withoutParens.slice(0, semicolonIdx) : withoutParens;
  return noSemicolon.replace(/^\s*\//, '').trim();
}

function parseWords(cleanedUpper: string): ParsedLineWords {
  const result: ParsedLineWords = { gCodes: [] };
  const wordRegex = /([A-Z])([+-]?(?:\d+\.?\d*|\.\d+))/g;
  let match: RegExpExecArray | null = wordRegex.exec(cleanedUpper);

  while (match !== null) {
    const letter = match[1];
    const value = Number(match[2]);
    if (Number.isFinite(value)) {
      switch (letter) {
        case 'G':
          result.gCodes.push(Math.round(value));
          break;
        case 'X':
          result.x = value;
          break;
        case 'Y':
          result.y = value;
          break;
        case 'Z':
          result.z = value;
          break;
        case 'I':
          result.i = value;
          break;
        case 'J':
          result.j = value;
          break;
        case 'R':
          result.r = value;
          break;
        default:
          break;
      }
    }
    match = wordRegex.exec(cleanedUpper);
  }

  return result;
}

function normalizeAngle(angle: number): number {
  return ((angle % TWO_PI) + TWO_PI) % TWO_PI;
}

function computeArcBounds(
  from: GCodePoint2D,
  to: GCodePoint2D,
  center: GCodePoint2D,
  radius: number,
  startAngle: number,
  sweepAngle: number,
): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Math.min(from.x, to.x);
  let maxX = Math.max(from.x, to.x);
  let minY = Math.min(from.y, to.y);
  let maxY = Math.max(from.y, to.y);

  const startNorm = normalizeAngle(startAngle);
  const absSweep = Math.abs(sweepAngle);
  const isCcw = sweepAngle > 0;

  const cardinals: ReadonlyArray<{ angle: number; x: number; y: number }> = [
    { angle: 0, x: center.x + radius, y: center.y },
    { angle: Math.PI / 2, x: center.x, y: center.y + radius },
    { angle: Math.PI, x: center.x - radius, y: center.y },
    { angle: (3 * Math.PI) / 2, x: center.x, y: center.y - radius },
  ];

  for (const cardinal of cardinals) {
    const angularDistance = isCcw
      ? normalizeAngle(cardinal.angle - startNorm)
      : normalizeAngle(startNorm - cardinal.angle);
    if (angularDistance <= absSweep + 1e-7) {
      minX = Math.min(minX, cardinal.x);
      maxX = Math.max(maxX, cardinal.x);
      minY = Math.min(minY, cardinal.y);
      maxY = Math.max(maxY, cardinal.y);
    }
  }

  return { minX, maxX, minY, maxY };
}

function cleanZero(value: number): number {
  return Math.abs(value) < 1e-10 ? 0 : value;
}

/**
 * Pure TypeScript 2D CNC G-Code parser supporting G90/G91 and G00/G01/G02/G03
 * with X, Y, Z, I, J, R parameters, line-number tracking, exact arc bounding box,
 * rapid vs cut counts, and path lengths.
 */
export function parseGCode(source: string): GCodeParseResult {
  const lines = source.split(/\r?\n/);
  const segments: GCodeSegment[] = [];
  const warnings: GCodeParseWarning[] = [];

  let positioningMode: GCodePositioningMode = 'G90';
  let motionMode: GCodeMotionMode = 'G00';
  let units: GCodeUnits = 'mm';

  let curX = 0;
  let curY = 0;
  let curZ = 0;

  let rapidPathLength = 0;
  let cutPathLength = 0;
  let rapidMoveCount = 0;
  let cutMoveCount = 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const expandBounds = (xMin: number, xMax: number, yMin: number, yMax: number): void => {
    minX = Math.min(minX, xMin);
    maxX = Math.max(maxX, xMax);
    minY = Math.min(minY, yMin);
    maxY = Math.max(maxY, yMax);
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const rawLine = lines[idx].trim();
    const cleaned = stripComments(lines[idx]);
    if (!cleaned || cleaned === '%') {
      continue;
    }

    const upper = cleaned.toUpperCase();
    // Skip O-program header lines without motion words (e.g. O1001)
    if (/^O\d+$/.test(upper)) {
      continue;
    }

    const words = parseWords(upper);

    for (const gCode of words.gCodes) {
      if (gCode === 20) {
        units = 'in';
      } else if (gCode === 21) {
        units = 'mm';
      } else if (gCode === 90) {
        positioningMode = 'G90';
      } else if (gCode === 91) {
        positioningMode = 'G91';
      } else if (gCode === 0) {
        motionMode = 'G00';
      } else if (gCode === 1) {
        motionMode = 'G01';
      } else if (gCode === 2) {
        motionMode = 'G02';
      } else if (gCode === 3) {
        motionMode = 'G03';
      }
    }

    const hasMotionParams =
      words.x !== undefined ||
      words.y !== undefined ||
      words.z !== undefined ||
      words.i !== undefined ||
      words.j !== undefined ||
      words.r !== undefined;

    if (!hasMotionParams) {
      continue;
    }

    const targetX =
      words.x !== undefined
        ? positioningMode === 'G90'
          ? words.x
          : curX + words.x
        : curX;
    const targetY =
      words.y !== undefined
        ? positioningMode === 'G90'
          ? words.y
          : curY + words.y
        : curY;
    const targetZ =
      words.z !== undefined
        ? positioningMode === 'G90'
          ? words.z
          : curZ + words.z
        : curZ;

    const from: GCodePoint3D = { x: curX, y: curY, z: curZ };
    const to: GCodePoint3D = { x: targetX, y: targetY, z: targetZ };

    if (motionMode === 'G00' || motionMode === 'G01') {
      const length = Math.hypot(targetX - curX, targetY - curY);
      if (length > EPSILON) {
        const kind: GCodeSegmentKind = motionMode === 'G00' ? 'rapid' : 'cut';
        segments.push({
          mode: motionMode,
          kind,
          lineNumber,
          rawLine,
          positioningMode,
          from,
          to,
          length,
        });
        expandBounds(
          Math.min(curX, targetX),
          Math.max(curX, targetX),
          Math.min(curY, targetY),
          Math.max(curY, targetY),
        );
        if (kind === 'rapid') {
          rapidPathLength += length;
          rapidMoveCount += 1;
        } else {
          cutPathLength += length;
          cutMoveCount += 1;
        }
      }
      curX = targetX;
      curY = targetY;
      curZ = targetZ;
      continue;
    }

    // Arc move: G02 (CW) or G03 (CCW)
    const dx = targetX - curX;
    const dy = targetY - curY;
    const chord = Math.hypot(dx, dy);

    let centerX = 0;
    let centerY = 0;
    let radius = 0;
    let validArc = false;

    if (words.i !== undefined || words.j !== undefined) {
      centerX = curX + (words.i ?? 0);
      centerY = curY + (words.j ?? 0);
      radius = Math.hypot(curX - centerX, curY - centerY);
      validArc = radius > EPSILON;
      if (!validArc) {
        warnings.push({
          lineNumber,
          message: 'Arc I/J offset produced zero radius; skipped.',
        });
      }
    } else if (words.r !== undefined) {
      if (chord <= EPSILON) {
        warnings.push({
          lineNumber,
          message: 'R-mode arc has zero chord distance; skipped.',
        });
      } else {
        let absR = Math.abs(words.r);
        if (2 * absR < chord) {
          if (chord - 2 * absR <= 1e-3) {
            absR = chord / 2;
          } else {
            warnings.push({
              lineNumber,
              message: `Arc radius R (${words.r}) is smaller than half chord (${(chord / 2).toFixed(4)}); falling back to linear cut.`,
            });
            absR = -1;
          }
        }

        if (absR > 0) {
          const midX = (curX + targetX) / 2;
          const midY = (curY + targetY) / 2;
          const h = Math.sqrt(Math.max(0, absR * absR - (chord / 2) * (chord / 2)));
          const ccwSign = motionMode === 'G03' ? 1 : -1;
          const rSign = words.r >= 0 ? 1 : -1;
          const side = ccwSign * rSign;
          const nx = -dy / chord;
          const ny = dx / chord;
          centerX = midX + side * h * nx;
          centerY = midY + side * h * ny;
          radius = absR;
          validArc = true;
        }
      }
    } else {
      warnings.push({
        lineNumber,
        message: 'Arc command missing I/J or R parameters; falling back to linear cut.',
      });
    }

    if (!validArc) {
      if (chord > EPSILON) {
        segments.push({
          mode: 'G01',
          kind: 'cut',
          lineNumber,
          rawLine,
          positioningMode,
          from,
          to,
          length: chord,
        });
        expandBounds(
          Math.min(curX, targetX),
          Math.max(curX, targetX),
          Math.min(curY, targetY),
          Math.max(curY, targetY),
        );
        cutPathLength += chord;
        cutMoveCount += 1;
      }
      curX = targetX;
      curY = targetY;
      curZ = targetZ;
      continue;
    }

    const startAngle = Math.atan2(curY - centerY, curX - centerX);
    const endAngle = Math.atan2(targetY - centerY, targetX - centerX);
    const isFullCircle = chord <= 1e-6 && (words.i !== undefined || words.j !== undefined);

    let sweepAngle: number;
    if (isFullCircle) {
      sweepAngle = motionMode === 'G03' ? TWO_PI : -TWO_PI;
    } else if (motionMode === 'G03') {
      let delta = normalizeAngle(endAngle - startAngle);
      if (delta <= 1e-9) {
        delta = TWO_PI;
      }
      sweepAngle = delta;
    } else {
      let delta = normalizeAngle(startAngle - endAngle);
      if (delta <= 1e-9) {
        delta = TWO_PI;
      }
      sweepAngle = -delta;
    }

    const length = radius * Math.abs(sweepAngle);
    const arcBounds = computeArcBounds(
      { x: curX, y: curY },
      { x: targetX, y: targetY },
      { x: centerX, y: centerY },
      radius,
      startAngle,
      sweepAngle,
    );

    segments.push({
      mode: motionMode,
      kind: 'cut',
      lineNumber,
      rawLine,
      positioningMode,
      from,
      to,
      center: { x: centerX, y: centerY },
      radius,
      startAngle,
      endAngle,
      sweepAngle,
      clockwise: motionMode === 'G02',
      length,
    });

    expandBounds(arcBounds.minX, arcBounds.maxX, arcBounds.minY, arcBounds.maxY);
    cutPathLength += length;
    cutMoveCount += 1;

    curX = targetX;
    curY = targetY;
    curZ = targetZ;
  }

  const boundingBox: GCodeBoundingBox =
    segments.length === 0
      ? { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 }
      : {
          minX: cleanZero(minX),
          maxX: cleanZero(maxX),
          minY: cleanZero(minY),
          maxY: cleanZero(maxY),
          width: cleanZero(maxX - minX),
          height: cleanZero(maxY - minY),
        };

  return {
    segments,
    totalPathLength: rapidPathLength + cutPathLength,
    rapidPathLength,
    cutPathLength,
    rapidMoveCount,
    cutMoveCount,
    boundingBox,
    units,
    lineCount: lines.length,
    warnings,
  };
}
