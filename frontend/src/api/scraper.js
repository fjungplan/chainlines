import apiClient from './client';

export const scraperApi = {
    // Checkpoint & Status
    getCheckpoint: async () => {
        const response = await apiClient.get('/api/v1/admin/scraper/checkpoint');
        return response.data;
    },

    // Controls
    startRollover: async (data) => {
        const response = await apiClient.post('/api/v1/admin/scraper/rollover', data);
        return response.data;
    },
    startRolloverUpload: async ({ file, target_year, dry_run, check_existing_updates }) => {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('target_year', String(target_year));
        formData.append('dry_run', String(dry_run));
        formData.append('check_existing_updates', String(check_existing_updates));
        const response = await apiClient.post('/api/v1/admin/scraper/rollover/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return response.data;
    },
    startScraper: async (data) => {
        const response = await apiClient.post('/api/v1/admin/scraper/start', data);
        return response.data;
    },
    pauseScraper: async () => {
        const response = await apiClient.post('/api/v1/admin/scraper/pause');
        return response.data;
    },
    resumeScraper: async () => {
        const response = await apiClient.post('/api/v1/admin/scraper/resume');
        return response.data;
    },
    abortScraper: async () => {
        const response = await apiClient.post('/api/v1/admin/scraper/abort');
        return response.data;
    },

    // History & Logs
    getRuns: async (skip = 0, limit = 20) => {
        const response = await apiClient.get(`/api/v1/admin/scraper/runs?skip=${skip}&limit=${limit}`);
        return response.data;
    },
    getRunLogs: async (runId) => {
        const response = await apiClient.get(`/api/v1/admin/scraper/runs/${runId}/logs`);
        return response.data;
    },
};
