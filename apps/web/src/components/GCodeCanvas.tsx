import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import { Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { parseGCode, type GCodeSegment } from '@cnc/shared';

interface GCodeCanvasProps {
  content: string;
  resetKey: string;
  selectedLineNumber: number | null;
}

interface ViewTransform {
  scale: number;
  panX: number;
  panY: number;
}

function chooseGridStep(scale: number): number {
  const targetPx = 48;
  const rawStep = targetPx / Math.max(scale, 0.001);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  if (normalized <= 1) return magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

function getArcPointAt(seg: GCodeSegment, t: number): { x: number; y: number } {
  if (seg.mode === 'G02' || seg.mode === 'G03') {
    const angle = seg.startAngle + seg.sweepAngle * t;
    return {
      x: seg.center.x + Math.cos(angle) * seg.radius,
      y: seg.center.y + Math.sin(angle) * seg.radius,
    };
  }
  return {
    x: seg.from.x + (seg.to.x - seg.from.x) * t,
    y: seg.from.y + (seg.to.y - seg.from.y) * t,
  };
}

export function GCodeCanvas({
  content,
  resetKey,
  selectedLineNumber,
}: GCodeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
  }>({ active: false, startX: 0, startY: 0, originPanX: 0, originPanY: 0 });

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 480,
    height: 360,
  });
  const [transform, setTransform] = useState<ViewTransform>({
    scale: 2,
    panX: 0,
    panY: 0,
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [scrubIndex, setScrubIndex] = useState<number>(0);

  const parsed = useMemo(() => parseGCode(content), [content]);
  const totalMoves = parsed.segments.length;

  // Reset scrubber to full path on file change
  useEffect(() => {
    setIsPlaying(false);
    setScrubIndex(totalMoves);
  }, [resetKey, totalMoves]);

  // Measure canvas container accurately with ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = Math.max(240, Math.floor(rect.height));
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const computeFitTransform = useCallback((): ViewTransform => {
    const bb = parsed.boundingBox;
    const padding = 44;
    const availW = Math.max(80, size.width - padding * 2);
    const availH = Math.max(80, size.height - padding * 2);
    const w = Math.max(bb.width, 10);
    const h = Math.max(bb.height, 10);
    const scale = Math.min(availW / w, availH / h);
    return {
      scale: Number.isFinite(scale) && scale > 0 ? scale : 2,
      panX: 0,
      panY: 0,
    };
  }, [parsed.boundingBox, size.width, size.height]);

  // Auto-fit when switching files or initially sizing
  useEffect(() => {
    setTransform(computeFitTransform());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, size.width, size.height]);

  // Play / Pause simulation loop
  useEffect(() => {
    if (!isPlaying || totalMoves === 0) return;
    const timer = window.setInterval(() => {
      setScrubIndex((prev) => {
        if (prev >= totalMoves) {
          setIsPlaying(false);
          return totalMoves;
        }
        return prev + 1;
      });
    }, 220);
    return () => window.clearInterval(timer);
  }, [isPlaying, totalMoves]);

  // HiDPI Canvas drawing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear terminal canvas background
    ctx.fillStyle = '#151515';
    ctx.fillRect(0, 0, size.width, size.height);

    const bb = parsed.boundingBox;
    const centerX = (bb.minX + bb.maxX) / 2;
    const centerY = (bb.minY + bb.maxY) / 2;
    const { scale, panX, panY } = transform;

    // CNC coordinate mapping: +X right, +Y UP (flipped from canvas +Y down)
    const toScreenX = (wx: number): number =>
      (wx - centerX) * scale + size.width / 2 + panX;
    const toScreenY = (wy: number): number =>
      -(wy - centerY) * scale + size.height / 2 + panY;

    const toWorldX = (sx: number): number =>
      (sx - size.width / 2 - panX) / scale + centerX;
    const toWorldY = (sy: number): number =>
      -(sy - size.height / 2 - panY) / scale + centerY;

    // Background grid
    const step = chooseGridStep(scale);
    const minWX = Math.floor(toWorldX(0) / step) * step;
    const maxWX = Math.ceil(toWorldX(size.width) / step) * step;
    const minWY = Math.floor(toWorldY(size.height) / step) * step;
    const maxWY = Math.ceil(toWorldY(0) / step) * step;

    ctx.lineWidth = 1;
    ctx.strokeStyle = '#222222';
    ctx.beginPath();
    for (let x = minWX; x <= maxWX; x += step) {
      const sx = toScreenX(x);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, size.height);
    }
    for (let y = minWY; y <= maxWY; y += step) {
      const sy = toScreenY(y);
      ctx.moveTo(0, sy);
      ctx.lineTo(size.width, sy);
    }
    ctx.stroke();

    // Origin crosshair (X0, Y0)
    const originX = toScreenX(0);
    const originY = toScreenY(0);
    ctx.strokeStyle = '#444444';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(originX - 18, originY);
    ctx.lineTo(originX + 18, originY);
    ctx.moveTo(originX, originY - 18);
    ctx.lineTo(originX, originY + 18);
    ctx.stroke();

    ctx.fillStyle = '#A1A1A1';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('X0,Y0', originX + 6, originY - 6);

    const drawSegmentPath = (seg: GCodeSegment) => {
      ctx.beginPath();
      if (seg.mode === 'G02' || seg.mode === 'G03') {
        const approxPx = Math.abs(seg.sweepAngle) * seg.radius * scale;
        const steps = Math.min(180, Math.max(16, Math.ceil(approxPx / 5)));
        const start = getArcPointAt(seg, 0);
        ctx.moveTo(toScreenX(start.x), toScreenY(start.y));
        for (let i = 1; i <= steps; i += 1) {
          const pt = getArcPointAt(seg, i / steps);
          ctx.lineTo(toScreenX(pt.x), toScreenY(pt.y));
        }
      } else {
        ctx.moveTo(toScreenX(seg.from.x), toScreenY(seg.from.y));
        ctx.lineTo(toScreenX(seg.to.x), toScreenY(seg.to.y));
      }
      ctx.stroke();
    };

    const visibleCount = Math.min(scrubIndex, parsed.segments.length);

    // Draw toolpath segments up to scrubIndex
    for (let i = 0; i < visibleCount; i += 1) {
      const seg = parsed.segments[i];
      const isSelected =
        selectedLineNumber !== null && seg.lineNumber === selectedLineNumber;

      ctx.save();
      if (seg.mode === 'G00') {
        ctx.strokeStyle = '#FF6600';
        ctx.lineWidth = isSelected ? 3.5 : 1.4;
        ctx.setLineDash([6, 4]);
      } else if (seg.mode === 'G01') {
        ctx.strokeStyle = '#22D3EE';
        ctx.lineWidth = isSelected ? 4 : 2;
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = isSelected ? 4 : 2;
        ctx.setLineDash([]);
      }
      drawSegmentPath(seg);
      ctx.restore();
    }

    // Bright white glow highlight for selected editor line (even if after scrubber)
    if (selectedLineNumber !== null) {
      for (const seg of parsed.segments) {
        if (seg.lineNumber !== selectedLineNumber) continue;
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4;
        ctx.shadowColor = '#FFFFFF';
        ctx.shadowBlur = 10;
        ctx.setLineDash([]);
        drawSegmentPath(seg);
        ctx.restore();
      }
    }

    // Animated toolhead dot at scrubber head
    if (parsed.segments.length > 0 && visibleCount > 0) {
      const headSeg = parsed.segments[visibleCount - 1];
      const hx = toScreenX(headSeg.to.x);
      const hy = toScreenY(headSeg.to.y);
      ctx.save();
      ctx.fillStyle = '#FF6600';
      ctx.shadowColor = '#FF6600';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(hx, hy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }, [parsed, size, transform, scrubIndex, selectedLineNumber]);

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: transform.panX,
      originPanY: transform.panY,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = event.clientX - dragRef.current.startX;
    const dy = event.clientY - dragRef.current.startY;
    setTransform((prev) => ({
      ...prev,
      panX: dragRef.current.originPanX + dx,
      panY: dragRef.current.originPanY + dy,
    }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    setTransform((prev) => ({
      ...prev,
      scale: Math.min(200, Math.max(0.05, prev.scale * factor)),
    }));
  };

  const handlePlayToggle = () => {
    if (totalMoves === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (scrubIndex >= totalMoves) setScrubIndex(0);
      setIsPlaying(true);
    }
  };

  return (
    <div className="flex h-full flex-col border border-[#333333] bg-[#1C1C1C]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#333333] px-3 py-2">
        <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#A1A1A1]">
          2D Toolpath Preview ({parsed.units.toUpperCase()})
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() =>
              setTransform((prev) => ({
                ...prev,
                scale: Math.min(200, prev.scale * 1.25),
              }))
            }
            className="flex h-8 w-8 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() =>
              setTransform((prev) => ({
                ...prev,
                scale: Math.max(0.05, prev.scale / 1.25),
              }))
            }
            className="flex h-8 w-8 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Reset View"
            onClick={() => setTransform(computeFitTransform())}
            className="flex h-8 items-center gap-1 border border-[#333333] bg-[#292929] px-2 text-[10px] uppercase tracking-[0.12em] text-white hover:border-[#FF6600]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset View
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div
        ref={containerRef}
        className="relative min-h-[300px] flex-1 overflow-hidden bg-[#151515]"
      >
        <canvas
          ref={canvasRef}
          data-testid="gcode-toolpath-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        />

        {/* Color legend */}
        <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-2 border border-[#333333] bg-[#1C1C1C]/90 px-2 py-1 text-[9px] uppercase tracking-[0.12em]">
          <span className="text-[#FF6600]">-- G00 Rapid</span>
          <span className="text-[#22D3EE]">— G01 Linear</span>
          <span className="text-[#34D399]">— G02/G03 Arc</span>
        </div>
      </div>

      {/* Scrubber */}
      <div className="flex items-center gap-3 border-t border-[#333333] px-3 py-2">
        <button
          type="button"
          onClick={handlePlayToggle}
          disabled={totalMoves === 0}
          aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
          className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#FF6600]/40 bg-[#FF6600]/10 text-[#FF6600] hover:bg-[#FF6600]/20 disabled:opacity-40"
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={totalMoves}
          value={scrubIndex}
          onChange={(e) => {
            setIsPlaying(false);
            setScrubIndex(Number(e.target.value));
          }}
          className="flex-1 accent-[#FF6600]"
        />
        <span className="w-16 text-right text-[10px] tabular-nums text-[#A1A1A1]">
          {scrubIndex}/{totalMoves}
        </span>
      </div>

      {/* Stats Bar */}
      <div
        data-testid="gcode-toolpath-stats"
        className="grid grid-cols-3 gap-2 border-t border-[#333333] bg-[#151515] px-3 py-2 text-[10px]"
      >
        <div>
          <div className="uppercase tracking-[0.14em] text-[#A1A1A1]">
            Bounding Box
          </div>
          <div className="font-semibold tabular-nums text-white">
            {parsed.boundingBox.width.toFixed(1)} × {parsed.boundingBox.height.toFixed(1)}
          </div>
        </div>
        <div>
          <div className="uppercase tracking-[0.14em] text-[#A1A1A1]">
            Path Length
          </div>
          <div className="font-semibold tabular-nums text-[#22D3EE]">
            {parsed.totalPathLength.toFixed(1)}{' '}
            <span className="text-[9px] font-normal text-[#A1A1A1]">
              (C:{parsed.cutPathLength.toFixed(0)} R:{parsed.rapidPathLength.toFixed(0)})
            </span>
          </div>
        </div>
        <div>
          <div className="uppercase tracking-[0.14em] text-[#A1A1A1]">
            Moves
          </div>
          <div className="font-semibold tabular-nums text-[#34D399]">
            {totalMoves}{' '}
            <span className="text-[9px] font-normal text-[#A1A1A1]">
              ({parsed.cutMoveCount}C / {parsed.rapidMoveCount}R)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
