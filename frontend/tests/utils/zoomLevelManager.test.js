import { describe, it, expect, vi } from 'vitest';
import {
  ZoomLevelManager,
  ZOOM_LEVELS,
  LOD_PIXEL_THRESHOLDS,
  calculateThresholds,
} from '../../src/utils/zoomLevelManager';

describe('ZoomLevelManager', () => {
  describe('initialization', () => {
    it('should start at OVERVIEW level', () => {
      const manager = new ZoomLevelManager(() => { });
      expect(manager.currentLevel).toBe('OVERVIEW');
      expect(manager.currentScale).toBe(1);
    });
  });

  describe('updateScale', () => {
    it('should stay at OVERVIEW for scales below detail threshold', () => {
      const callback = vi.fn();
      const manager = new ZoomLevelManager(callback);

      manager.updateScale(0.7);

      expect(manager.currentLevel).toBe('OVERVIEW');
      expect(manager.currentScale).toBe(0.7);
      expect(callback).not.toHaveBeenCalled(); // No level change
    });

    it('should transition to DETAIL at threshold', () => {
      const callback = vi.fn();
      const manager = new ZoomLevelManager(callback);

      manager.updateScale(0.8);

      expect(manager.currentLevel).toBe('DETAIL');
      expect(manager.currentScale).toBe(0.8);
      expect(callback).toHaveBeenCalledWith('DETAIL', 0.8);
    });

    it('should transition back to OVERVIEW', () => {
      const callback = vi.fn();
      const manager = new ZoomLevelManager(callback);

      // Go to detail
      manager.updateScale(0.8);
      callback.mockClear();

      // Go back to overview
      manager.updateScale(0.7);

      expect(manager.currentLevel).toBe('OVERVIEW');
      expect(callback).toHaveBeenCalledWith('OVERVIEW', 0.7);
    });

    it('should not trigger callback if level stays the same', () => {
      const callback = vi.fn();
      const manager = new ZoomLevelManager(callback);

      manager.updateScale(0.7);
      callback.mockClear();
      manager.updateScale(0.6);

      expect(callback).not.toHaveBeenCalled();
    });

    it('should handle exactly at threshold', () => {
      const callback = vi.fn();
      const manager = new ZoomLevelManager(callback);

      manager.updateScale(ZOOM_LEVELS.DETAIL.min);

      expect(manager.currentLevel).toBe('DETAIL');
      expect(callback).toHaveBeenCalledWith('DETAIL', ZOOM_LEVELS.DETAIL.min);
    });
  });

  describe('determineLevel', () => {
    it('should return OVERVIEW for low scales', () => {
      const manager = new ZoomLevelManager(() => { });
      expect(manager.determineLevel(0.5)).toBe('OVERVIEW');
      expect(manager.determineLevel(0.79)).toBe('OVERVIEW');
    });

    it('should return DETAIL for high scales', () => {
      const manager = new ZoomLevelManager(() => { });
      expect(manager.determineLevel(0.8)).toBe('DETAIL');
      expect(manager.determineLevel(1.2)).toBe('DETAIL');
      expect(manager.determineLevel(2.0)).toBe('DETAIL');
      expect(manager.determineLevel(5.0)).toBe('DETAIL');
    });
  });

  describe('shouldShowDetail', () => {
    it('should return false at overview level', () => {
      const manager = new ZoomLevelManager(() => { });
      expect(manager.shouldShowDetail()).toBe(false);
    });

    it('should return true at detail level', () => {
      const manager = new ZoomLevelManager(() => { });
      manager.updateScale(1.5);
      expect(manager.shouldShowDetail()).toBe(true);
    });
  });

  describe('calculateThresholds (physical screen pixels)', () => {
    it('keeps identical physical pixel transitions regardless of viewport zoom bounds or team count', () => {
      const basePpy = 120;
      const baseNodeHeight = 80;

      // Narrow pane / huge men's DB
      const smallViewport = calculateThresholds(0.05, 2.0, basePpy, baseNodeHeight);
      // Wide monitor / small women's DB
      const largeViewport = calculateThresholds(0.3, 8.0, basePpy, baseNodeHeight);

      expect(smallViewport.DETAIL_VISIBLE).toBeCloseTo(largeViewport.DETAIL_VISIBLE, 6);
      expect(smallViewport.ANNUAL_GRID).toBeCloseTo(largeViewport.ANNUAL_GRID, 6);
      expect(smallViewport.HIGH_DETAIL).toBeCloseTo(largeViewport.HIGH_DETAIL, 6);
      expect(smallViewport.GRID_DENSITY).toBeCloseTo(largeViewport.GRID_DENSITY, 6);
      expect(smallViewport.RULER_DETAIL).toBeCloseTo(largeViewport.RULER_DETAIL, 6);

      // Verify actual rendered screen pixels at HIGH_DETAIL meet minimum readability
      expect(smallViewport.HIGH_DETAIL * baseNodeHeight).toBeGreaterThanOrEqual(
        LOD_PIXEL_THRESHOLDS.SPONSOR_BANDS_BAR_HEIGHT_PX - 0.001
      );
      expect(smallViewport.HIGH_DETAIL * basePpy).toBeGreaterThanOrEqual(
        LOD_PIXEL_THRESHOLDS.SPONSOR_BANDS_PX_PER_YEAR - 0.001
      );
      expect(smallViewport.DETAIL_VISIBLE * basePpy).toBeCloseTo(
        LOD_PIXEL_THRESHOLDS.ERA_COLORS_PX_PER_YEAR,
        3
      );
      expect(smallViewport.RULER_DETAIL * basePpy).toBeCloseTo(
        LOD_PIXEL_THRESHOLDS.RULER_LABELS_PX_PER_YEAR,
        3
      );
    });

    it('uses node height when bars are shorter than pixelsPerYear so slices stay readable', () => {
      const thresholds = calculateThresholds(0.1, 4.0, 120, 48);
      // 48px / 48 = 1.0x scale required (stricter than 48px / 120 = 0.4x)
      expect(thresholds.HIGH_DETAIL).toBeCloseTo(1.0, 4);
    });
  });
});
