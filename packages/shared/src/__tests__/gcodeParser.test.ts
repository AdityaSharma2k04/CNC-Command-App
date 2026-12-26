import { describe, expect, it } from 'vitest';
import { parseGCode } from '../gcodeParser';

describe('gcodeParser', () => {
  it('parses multi-line G90/G91 + G00/G01/G02/G03 program with exact bounding box and path lengths', () => {
    const program = [
      '%',
      'O1001 (TURBINE TEST PROFILE)',
      'G21 G90 G00 X10 Y10 Z5 ; rapid to corner',
      'G01 Z-2 F200 (plunge)',
      'G01 X50 Y10 F400',
      'G03 X60 Y20 I0 J10', // 90 deg CCW arc centered at (50, 20), R=10 -> (60, 20)
      'G91',
      'G01 X0 Y20', // moves to (60, 40)
      'G01 X-50 Y0', // moves to (10, 40)
      'G02 X20 Y0 I10 J0', // 180 deg CW upper semicircle centered at (20, 40), R=10 -> apex at Y=50, ends at (30, 40)
      'G90',
      'G01 X10 Y40',
      'G01 X10 Y10',
      'M30',
      '%',
    ].join('\n');

    const result = parseGCode(program);

    expect(result.units).toBe('mm');
    expect(result.warnings).toHaveLength(0);
    expect(result.rapidMoveCount).toBe(1);
    expect(result.cutMoveCount).toBe(7);
    expect(result.segments).toHaveLength(8);

    // Line-number tracking check
    expect(result.segments[0].lineNumber).toBe(3);
    expect(result.segments[0].mode).toBe('G00');
    expect(result.segments[1].lineNumber).toBe(5);
    expect(result.segments[1].from.z).toBe(-2);
    expect(result.segments[2].lineNumber).toBe(6);
    expect(result.segments[2].mode).toBe('G03');
    expect(result.segments[5].lineNumber).toBe(10);
    expect(result.segments[5].mode).toBe('G02');
    expect(result.segments[5].positioningMode).toBe('G91');

    // Exact bounding box:
    // G00 starts at (0,0) -> (10,10); G02 semicircle from (10,40) to (30,40) centered at (20,40) peaks at Y=50
    expect(result.boundingBox.minX).toBe(0);
    expect(result.boundingBox.maxX).toBe(60);
    expect(result.boundingBox.minY).toBe(0);
    expect(result.boundingBox.maxY).toBe(50);
    expect(result.boundingBox.width).toBe(60);
    expect(result.boundingBox.height).toBe(50);

    // Path length verification:
    // Rapid: sqrt(10^2 + 10^2) = sqrt(200)
    // Cut lines: 40 + 20 + 50 + 20 + 30 = 160
    // Cut arcs: quarter circle R=10 (5*pi) + half circle R=10 (10*pi) = 15*pi
    const expectedRapid = Math.hypot(10, 10);
    const expectedCut = 40 + 5 * Math.PI + 20 + 50 + 10 * Math.PI + 20 + 30;
    expect(result.rapidPathLength).toBeCloseTo(expectedRapid, 6);
    expect(result.cutPathLength).toBeCloseTo(expectedCut, 6);
    expect(result.totalPathLength).toBeCloseTo(expectedRapid + expectedCut, 6);
    expect(result.totalPathLength).toBeGreaterThan(0);
  });

  it('supports R-mode arcs and full 360-degree circles via I/J', () => {
    const program = [
      'G90 G00 X10 Y0',
      'G03 X0 Y10 R10', // CCW quarter circle around (0,0), length = 5*pi
      'G00 X20 Y0',
      'G02 X20 Y0 I-20 J0', // full CW circle centered at (0,0), radius 20 -> bounds [-20, 20] x [-20, 20]
    ].join('\n');

    const result = parseGCode(program);
    expect(result.warnings).toHaveLength(0);
    expect(result.rapidMoveCount).toBe(2);
    expect(result.cutMoveCount).toBe(2);
    expect(result.boundingBox).toEqual({
      minX: -20,
      maxX: 20,
      minY: -20,
      maxY: 20,
      width: 40,
      height: 40,
    });
    expect(result.cutPathLength).toBeCloseTo(5 * Math.PI + 40 * Math.PI, 6);
  });

  it('handles empty programs cleanly', () => {
    const result = parseGCode('(EMPTY FILE)\n%\n');
    expect(result.segments).toHaveLength(0);
    expect(result.totalPathLength).toBe(0);
    expect(result.boundingBox).toEqual({
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      width: 0,
      height: 0,
    });
  });
});
