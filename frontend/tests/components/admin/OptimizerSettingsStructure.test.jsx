import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import OptimizerSettings from '../../../src/pages/OptimizerSettings';
import { optimizerConfigApi } from '../../../src/api/optimizerConfig';

vi.mock('../../../src/api/optimizerConfig', () => ({
    optimizerConfigApi: {
        getProfiles: vi.fn()
    }
}));

describe('OptimizerSettings Structure', () => {
    const mockConfig = {
        GROUPWISE: {
            MAX_RIGID_DELTA: 20,
            SA_MAX_ITER: 50,
            SA_INITIAL_TEMP: 100,
            SEARCH_RADIUS: 10
        },
        SCOREBOARD: { ENABLED: true },
        PASS_SCHEDULE: [],
        SEARCH_RADIUS: 50,
        TARGET_RADIUS: 10,
        WEIGHTS: {
            ATTRACTION: 1000,
            CUT_THROUGH: 10000,
            BLOCKER: 5000,
            Y_SHAPE: 500,
            LANE_SHARING: 1000,
            OVERLAP_BASE: 500000,
            OVERLAP_FACTOR: 10000
        },
        GENETIC_ALGORITHM: {
            POP_SIZE: 1000,
            GENERATIONS: 5000,
            MUTATION_RATE: 0.2,
            TOURNAMENT_SIZE: 10,
            TIMEOUT_SECONDS: 3600,
            PATIENCE: 500
        },
        MUTATION_STRATEGIES: {
            SWAP: 0.2,
            HEURISTIC: 0.2,
            COMPACTION: 0.3,
            EXPLORATION: 0.3
        }
    };

    const mockProfilesResponse = {
        active_profile: 'live',
        live: mockConfig,
        profiles: {
            A: mockConfig,
            B: mockConfig,
            C: mockConfig
        }
    };

    it('enforces the correct heading hierarchy', async () => {
        optimizerConfigApi.getProfiles.mockResolvedValue(mockProfilesResponse);

        render(
            <MemoryRouter>
                <OptimizerSettings />
            </MemoryRouter>
        );

        // Wait for profiles to load
        expect(await screen.findByText(/Optimizer Settings/i)).toBeInTheDocument();

        // H1
        const mainTitle = screen.getByRole('heading', { level: 1 });
        expect(mainTitle).toHaveTextContent(/Optimizer Settings/i);

        // Live Timeline tab headings
        const liveSections = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
        expect(liveSections).toContain('Live Algorithm');
        expect(liveSections).toContain('Geometric & Cost Parameters');

        const liveSubsections = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);
        expect(liveSubsections.some(t => /Groupwise Parameters/i.test(t))).toBe(true);
        expect(liveSubsections.some(t => /Pass Schedule/i.test(t))).toBe(true);
        expect(liveSubsections.some(t => /Geometric Parameters/i.test(t))).toBe(true);
        expect(liveSubsections.some(t => /Cost Weights/i.test(t))).toBe(true);

        // Switch to Profile A tab to verify GA headings
        fireEvent.click(screen.getByRole('button', { name: /Profile A/i }));

        const profileSections = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
        expect(profileSections).toContain('Genetic Algorithm');
        expect(profileSections).toContain('Geometric & Cost Parameters');

        const profileSubsections = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);
        expect(profileSubsections.some(t => /Population Parameters/i.test(t))).toBe(true);
        expect(profileSubsections.some(t => /Mutation Strategies/i.test(t))).toBe(true);
    });

    it('wraps sections and subsections in correct containers', async () => {
        optimizerConfigApi.getProfiles.mockResolvedValue(mockProfilesResponse);

        const { container } = render(
            <MemoryRouter>
                <OptimizerSettings />
            </MemoryRouter>
        );

        await screen.findByText(/Optimizer Settings/i);

        // Live Timeline tab renders 2 sections and 4 subsections
        const sections = container.querySelectorAll('.settings-section');
        expect(sections.length).toBeGreaterThanOrEqual(2);

        const subsections = container.querySelectorAll('.settings-subsection');
        expect(subsections.length).toBeGreaterThanOrEqual(4);
    });
});
