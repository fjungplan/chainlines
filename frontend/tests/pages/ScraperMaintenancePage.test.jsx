import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ScraperMaintenancePage from '../../src/pages/maintenance/ScraperMaintenancePage';
import { scraperApi } from '../../src/api/scraper';

vi.mock('../../src/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { role: 'ADMIN' },
    isAdmin: () => true,
  }),
}));

vi.mock('../../src/api/scraper', () => ({
  scraperApi: {
    getRuns: vi.fn(),
    startRollover: vi.fn(),
    startRolloverUpload: vi.fn(),
    pauseScraper: vi.fn(),
    resumeScraper: vi.fn(),
    abortScraper: vi.fn(),
    getRunLogs: vi.fn(),
  },
}));

describe('ScraperMaintenancePage (Season Rollover)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scraperApi.getRuns.mockResolvedValue({ items: [], total: 0 });
    scraperApi.startRollover.mockResolvedValue({ task_id: 'abc-123', message: 'Started' });
    scraperApi.startRolloverUpload.mockResolvedValue({ task_id: 'zip-123', message: 'Started' });
  });

  it('renders safe Season Rollover controls with Dry Run enabled and opt-in update check disabled by default', async () => {
    render(
      <MemoryRouter>
        <ScraperMaintenancePage />
      </MemoryRouter>
    );

    expect(await screen.findByText('No runs recorded')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /season rollover/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/dry run/i)).toBeChecked();
    expect(screen.getByLabelText(/check target year for updates/i)).not.toBeChecked();

    // Destructive legacy controls must be gone
    expect(screen.queryByText(/all phases/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/all tiers/i)).not.toBeInTheDocument();

    // Must not expose external scraping source brand names
    expect(document.body.textContent.toLowerCase()).not.toContain('cyclingflash');
    expect(document.body.textContent.toLowerCase()).not.toContain('cyclingnews');
  });

  it('submits target_year, dry_run, and check_existing_updates to startRollover', async () => {
    render(
      <MemoryRouter>
        <ScraperMaintenancePage />
      </MemoryRouter>
    );

    expect(await screen.findByText('No runs recorded')).toBeInTheDocument();
    const yearInput = screen.getByLabelText(/^target year$/i);
    fireEvent.change(yearInput, { target: { value: '2027' } });
    fireEvent.click(screen.getByLabelText(/check target year for updates/i));
    fireEvent.click(screen.getByRole('button', { name: /start/i }));

    await waitFor(() => {
      expect(scraperApi.startRollover).toHaveBeenCalledWith({
        target_year: 2027,
        dry_run: true,
        check_existing_updates: true,
      });
    });
  });

  it('displays rollover run history entries clearly', async () => {
    scraperApi.getRuns.mockResolvedValue({
      items: [
        {
          run_id: 'run-1',
          phase: 4,
          tier: 'rollover-updates',
          start_year: 2027,
          end_year: 2027,
          dry_run: true,
          status: 'COMPLETED',
          started_at: '2026-12-25T16:00:00Z',
        },
      ],
      total: 1,
    });

    render(
      <MemoryRouter>
        <ScraperMaintenancePage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Rollover')).toBeInTheDocument();
    expect(screen.getByText('Updates: On')).toBeInTheDocument();
    expect(screen.getByText('2027')).toBeInTheDocument();
  });

  it('uploads a saved pages zip via startRolloverUpload when a file is selected', async () => {
    render(
      <MemoryRouter>
        <ScraperMaintenancePage />
      </MemoryRouter>
    );

    expect(await screen.findByText('No runs recorded')).toBeInTheDocument();
    const file = new File(['zipdata'], 'season2027.zip', { type: 'application/zip' });
    const fileInput = screen.getByLabelText(/saved pages archive/i);
    fireEvent.change(fileInput, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: /start/i }));

    await waitFor(() => {
      expect(scraperApi.startRolloverUpload).toHaveBeenCalledWith({
        file,
        target_year: expect.any(Number),
        dry_run: true,
        check_existing_updates: false,
      });
    });
  });
});
