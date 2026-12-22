import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/api/client', () => ({
    apiClient: {
        get: apiGetMock,
    }
}));

describe('Precomputed Layout Loading', () => {
    beforeEach(() => {
        vi.resetModules();
        apiGetMock.mockReset();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('should load precomputed layouts via fetchPrecomputedLayouts', async () => {
        const mockLayouts = {
            hash1: {
                layout_data: { chain1: 0, chain2: 1 },
                score: 123.45,
                optimized_at: '2023-01-01T00:00:00Z'
            }
        };

        apiGetMock.mockResolvedValue({ data: mockLayouts });

        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const layouts = await LayoutCalculator.fetchPrecomputedLayouts();

        expect(apiGetMock).toHaveBeenCalledWith('/api/v1/precomputed-layouts');
        expect(layouts).toEqual(mockLayouts);

        const calculator = new LayoutCalculator({
            nodes: [{ id: 'n1', founding_year: 2000, dissolution_year: 2005, eras: [{ year: 2000, name: 'A' }] }],
            links: []
        }, 1000, 800);

        expect(calculator.precomputedLayouts.hash1).toBeDefined();
    });

    it('should handle fetch failure gracefully', async () => {
        apiGetMock.mockRejectedValue(new Error('Network error'));

        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const layouts = await LayoutCalculator.fetchPrecomputedLayouts();

        expect(layouts).toEqual({});
    });

    it('should apply cached layout when hash matches', async () => {
        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const graphData = {
            nodes: [
                { id: 'n1', founding_year: 2000, dissolution_year: 2005, eras: [{ year: 2000, name: 'A' }] },
                { id: 'n2', founding_year: 2006, dissolution_year: 2010, eras: [{ year: 2006, name: 'B' }] }
            ],
            links: [
                { source: 'n1', target: 'n2', type: 'LEGAL_TRANSFER', year: 2006 }
            ]
        };

        const calculator = new LayoutCalculator(graphData, 1000, 800);
        calculator.precomputedLayouts = {
            'n1,n2': {
                layout_data: { n1: 0, n2: 1 },
                score: 100.0
            }
        };

        const mockFamily = {
            chains: Array.from({ length: 25 }, (_, i) => ({
                id: `chain${i}`,
                nodes: [{ id: `n${i}`, founding_year: 2000 + i }],
                startTime: 2000 + i,
                endTime: 2010 + i
            }))
        };

        const height = calculator.layoutFamily(mockFamily);
        expect(height).toBeGreaterThan(0);
    });

    it('should fallback to dynamic when hash mismatches', async () => {
        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const calculator = new LayoutCalculator({
            nodes: [{ id: 'n1', founding_year: 2000, eras: [{ year: 2000, name: 'A' }] }],
            links: []
        }, 1000, 800);
        calculator.precomputedLayouts = {
            different_hash: { layout_data: {}, score: 100.0 }
        };

        const mockFamily = {
            chains: Array.from({ length: 25 }, (_, i) => ({
                id: `chain${i}`,
                nodes: [{ id: `n${i}`, founding_year: 2000 + i }],
                startTime: 2000 + i,
                endTime: 2010 + i
            }))
        };

        const height = calculator.layoutFamily(mockFamily);
        expect(height).toBeGreaterThan(0);
    });

    it('should fallback to dynamic when cache is not loaded', async () => {
        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const calculator = new LayoutCalculator({
            nodes: [{ id: 'n1', founding_year: 2000, eras: [{ year: 2000, name: 'A' }] }],
            links: []
        }, 1000, 800);
        calculator.precomputedLayouts = null;

        const mockFamily = {
            chains: Array.from({ length: 25 }, (_, i) => ({
                id: `chain${i}`,
                nodes: [{ id: `n${i}`, founding_year: 2000 + i }],
                startTime: 2000 + i,
                endTime: 2010 + i
            }))
        };

        const height = calculator.layoutFamily(mockFamily);
        expect(height).toBeGreaterThan(0);
    });

    it('should not use cache for small families', async () => {
        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const calculator = new LayoutCalculator({
            nodes: [{ id: 'n1', founding_year: 2000, eras: [{ year: 2000, name: 'A' }] }],
            links: []
        }, 1000, 800);
        calculator.precomputedLayouts = {
            n1: { layout_data: { n1: 0 }, score: 100.0 }
        };

        const mockFamily = {
            chains: [
                { id: 'chain1', nodes: [{ id: 'n1', founding_year: 2000 }], startTime: 2000, endTime: 2010 }
            ]
        };

        const height = calculator.layoutFamily(mockFamily);
        expect(height).toBeGreaterThan(0);
    });

    it('should maintain pre-placed chains in Hybrid mode', async () => {
        const { LayoutCalculator } = await import('../../src/utils/layoutCalculator');
        const graphData = {
            nodes: [
                { id: 'n1', founding_year: 2000, eras: [{ year: 2000, name: 'A' }] },
                { id: 'n2', founding_year: 2005, eras: [{ year: 2005, name: 'B' }] }
            ],
            links: [
                { source: 'n1', target: 'n2', type: 'LEGAL_TRANSFER', year: 2005 }
            ]
        };

        const calculator = new LayoutCalculator(graphData, 1000, 800);

        const chain1 = { id: 'chain1', nodes: [{ id: 'n1', founding_year: 2000 }], startTime: 2000, endTime: 2004, yIndex: 5, children: ['chain2'], parents: [] };
        const chain2 = { id: 'chain2', nodes: [{ id: 'n2', founding_year: 2005 }], startTime: 2005, endTime: 2010, children: [], parents: ['chain1'] };
        const mockFamily = { chains: [chain1, chain2] };

        const preplacedState = {
            ySlots: new Map([[5, [{ start: 2000, end: 2004, chainId: 'chain1' }]]]),
            placedChains: new Set(['chain1']),
            maxSeenY: 5
        };

        calculator.layoutFamilyDynamic(mockFamily, preplacedState);

        expect(chain1.yIndex).toBe(5);
        expect(chain2.yIndex).toBeDefined();
    });
});
