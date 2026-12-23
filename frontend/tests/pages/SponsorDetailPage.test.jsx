import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SponsorDetailPage from '../../src/pages/SponsorDetailPage';

vi.mock('../../src/hooks/useSponsorData', () => ({
    useSponsorHistory: vi.fn()
}));

vi.mock('../../src/contexts/AuthContext', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useAuth: vi.fn(),
    };
});

import { useSponsorHistory } from '../../src/hooks/useSponsorData';
import { useAuth } from '../../src/contexts/AuthContext';

describe('SponsorDetailPage', () => {
    const multiBrandData = {
        master_id: 'master-123',
        legal_name: 'Pon Holdings B.V.',
        display_name: 'Pon Holdings',
        industry_sector: 'Mobility & Retail',
        source_url: 'https://example.com/pon',
        brands: [
            {
                brand_id: 'brand-cervelo',
                brand_name: 'Cervélo',
                display_name: null,
                default_hex_color: '#DC2626',
            },
            {
                brand_id: 'brand-focus',
                brand_name: 'Focus',
                display_name: null,
                default_hex_color: '#0055AA',
            },
        ],
        summary: {
            first_year: 2023,
            last_year: 2024,
            team_count: 2,
            era_count: 3,
            brand_count: 2,
        },
        history: [
            {
                link_id: 'link-1',
                brand_id: 'brand-focus',
                brand_name: 'Focus',
                color: '#0055AA',
                rank_order: 1,
                prominence_percent: 60,
                era_id: 'era-b-2024',
                year: 2024,
                team_node_id: 'team-b',
                team_name: 'Beta Cycling',
                team_display_name: 'Team Beta',
                tier: 2,
                uci_code: 'BET',
                country_code: 'FRA',
            },
            {
                link_id: 'link-2',
                brand_id: 'brand-cervelo',
                brand_name: 'Cervélo',
                color: '#111111',
                rank_order: 2,
                prominence_percent: 40,
                era_id: 'era-a-2024',
                year: 2024,
                team_node_id: 'team-a',
                team_name: 'Alpha Pro 2024',
                team_display_name: 'Team Alpha',
                tier: 1,
                uci_code: 'ALP',
                country_code: 'NLD',
            },
            {
                link_id: 'link-3',
                brand_id: 'brand-cervelo',
                brand_name: 'Cervélo',
                color: '#DC2626',
                rank_order: 1,
                prominence_percent: 50,
                era_id: 'era-a-2023',
                year: 2023,
                team_node_id: 'team-a',
                team_name: 'Alpha–Cervélo',
                team_display_name: 'Team Alpha',
                tier: 1,
                uci_code: 'ALP',
                country_code: 'NLD',
            },
        ],
    };

    const renderPage = () => render(
        <MemoryRouter initialEntries={['/sponsor/master-123']}>
            <Routes>
                <Route path="/sponsor/:masterId" element={<SponsorDetailPage />} />
            </Routes>
        </MemoryRouter>
    );

    beforeEach(() => {
        vi.clearAllMocks();
        useAuth.mockReturnValue({ user: null });
    });

    it('renders header metadata, year-by-year teams descending, and hides Edit link for guests', () => {
        useSponsorHistory.mockReturnValue({
            data: multiBrandData,
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        renderPage();

        expect(screen.getByText('Pon Holdings')).toBeInTheDocument();
        expect(screen.getByText(/Pon Holdings B\.V\./)).toBeInTheDocument();
        expect(screen.getByText(/Mobility & Retail/)).toBeInTheDocument();
        expect(screen.getByText(/2023\s*–\s*2024/)).toBeInTheDocument();
        expect(screen.getByText(/2 teams/i)).toBeInTheDocument();

        // Guests must not see Edit Sponsor link
        expect(screen.queryByRole('link', { name: /Edit Sponsor/i })).not.toBeInTheDocument();

        // Team entries link to /team/:nodeId
        const betaLink = screen.getByRole('link', { name: 'Beta Cycling' });
        expect(betaLink).toHaveAttribute('href', '/team/team-b');
        const alpha2023Link = screen.getByRole('link', { name: 'Alpha–Cervélo' });
        expect(alpha2023Link).toHaveAttribute('href', '/team/team-a');

        // Year headings appear descending (2024 before 2023)
        const year2024 = screen.getByText('2024');
        const year2023 = screen.getByText('2023');
        expect(year2024.compareDocumentPosition(year2023) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // Prominence and rank visible
        expect(screen.getByText('#1 · 60%')).toBeInTheDocument();
        expect(screen.getByText('#2 · 40%')).toBeInTheDocument();
    });

    it('shows Edit Sponsor link to /maintenance/sponsors?edit=:masterId for logged-in users', () => {
        useAuth.mockReturnValue({ user: { email: 'editor@example.com' } });
        useSponsorHistory.mockReturnValue({
            data: multiBrandData,
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        renderPage();

        const editLink = screen.getByRole('link', { name: /Edit Sponsor/i });
        expect(editLink).toBeInTheDocument();
        expect(editLink).toHaveAttribute('href', '/maintenance/sponsors?edit=master-123');
    });

    it('filters year-by-year rows by brand when clicking a brand chip', () => {
        useSponsorHistory.mockReturnValue({
            data: multiBrandData,
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        renderPage();

        const focusChip = screen.getByRole('button', { name: 'Focus' });
        fireEvent.click(focusChip);

        expect(screen.getByText('Beta Cycling')).toBeInTheDocument();
        expect(screen.queryByText('Alpha–Cervélo')).not.toBeInTheDocument();
        expect(screen.queryByText('2023')).not.toBeInTheDocument();

        // Reset via All Brands chip
        fireEvent.click(screen.getByRole('button', { name: /All Brands/i }));
        expect(screen.getByText('Alpha–Cervélo')).toBeInTheDocument();
    });

    it('hides brand filter chips when master has only one brand and formats single-season span', () => {
        useSponsorHistory.mockReturnValue({
            data: {
                ...multiBrandData,
                display_name: null,
                brands: [multiBrandData.brands[0]],
                summary: {
                    first_year: 2024,
                    last_year: 2024,
                    team_count: 1,
                    era_count: 1,
                    brand_count: 1,
                },
                history: [multiBrandData.history[1]],
            },
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        renderPage();

        expect(screen.queryByRole('button', { name: /All Brands/i })).not.toBeInTheDocument();
        expect(screen.getByText(/Season:\s*2024/)).toBeInTheDocument();
        expect(screen.getByText(/1 team\b/i)).toBeInTheDocument();
    });

    it('renders empty state when sponsor has no recorded team eras', () => {
        useSponsorHistory.mockReturnValue({
            data: {
                master_id: 'master-empty',
                legal_name: 'Empty Sponsor',
                display_name: null,
                industry_sector: null,
                source_url: null,
                brands: [],
                summary: {
                    first_year: null,
                    last_year: null,
                    team_count: 0,
                    era_count: 0,
                    brand_count: 0,
                },
                history: [],
            },
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        renderPage();
        expect(screen.getByText(/No sponsorships recorded yet/i)).toBeInTheDocument();
    });
});
