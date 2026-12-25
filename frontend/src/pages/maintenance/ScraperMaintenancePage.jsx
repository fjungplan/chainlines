import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import { scraperApi } from '../../api/scraper';
import { useAuth } from '../../contexts/AuthContext';
import { formatDateTime } from '../../utils/dateUtils';
import './ScraperMaintenancePage.css';

const SCRAPER_STATUS_TONES = {
    completed: 'approved',
    running: 'info',
    pending: 'reverted',
    paused: 'pending',
    failed: 'rejected',
    aborted: 'rejected',
};

function getDefaultTargetYear() {
    const now = new Date();
    // From November onward, default to the upcoming season
    return now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear();
}

function formatRunPhase(phase) {
    if (phase === 4) return 'Rollover';
    if (phase === 0) return 'Legacy (All)';
    return `Legacy (${phase})`;
}

function formatRunMode(tier) {
    if (tier === 'rollover-updates') return 'Updates: On';
    if (tier === 'rollover') return 'Insert only';
    if (tier === 'rollover-upload-updates') return 'Upload · Updates: On';
    if (tier === 'rollover-upload') return 'Upload · Insert only';
    return tier || '-';
}

const ScraperMaintenancePage = () => {
    const { isAdmin } = useAuth();

    // Rollover Parameters (safe defaults: Dry Run ON, target-year update check OFF)
    const [targetYear, setTargetYear] = useState(getDefaultTargetYear);
    const [dryRun, setDryRun] = useState(true);
    const [checkExistingUpdates, setCheckExistingUpdates] = useState(false);
    const [archiveFile, setArchiveFile] = useState(null);

    // Run State
    const [activeRun, setActiveRun] = useState(null);
    const [error, setError] = useState(null);
    const [runs, setRuns] = useState([]);

    const isRunning = !!activeRun && ['RUNNING', 'PAUSED', 'PENDING'].includes(activeRun.status);

    // Modal State
    const [showLogModal, setShowLogModal] = useState(false);
    const [selectedRunId, setSelectedRunId] = useState(null);
    const [selectedRunMetadata, setSelectedRunMetadata] = useState(null);
    const [logContent, setLogContent] = useState('');
    const logContainerRef = useRef(null);

    // Live Log Polling
    useEffect(() => {
        let interval;
        const fetchLogs = async () => {
            if (!selectedRunId) return;
            try {
                const content = await scraperApi.getRunLogs(selectedRunId);
                setLogContent(content);
            } catch {
                // Log file may not exist yet for a newly queued run
            }
        };

        if (showLogModal && selectedRunId) {
            fetchLogs();
            interval = setInterval(fetchLogs, 2000);
        }
        return () => clearInterval(interval);
    }, [showLogModal, selectedRunId]);

    // Auto-scroll logs
    useEffect(() => {
        if (showLogModal && logContainerRef.current) {
            logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
        }
    }, [logContent, showLogModal]);

    // Fetch Runs
    const fetchRuns = async () => {
        try {
            const data = await scraperApi.getRuns(0, 100);
            const items = data?.items || [];
            setRuns(items);

            const current = items.find(r => ['RUNNING', 'PAUSED', 'PENDING'].includes(r.status)) || null;
            setActiveRun(current);

            if (current) {
                setTimeout(fetchRuns, 2000);
            }
        } catch (err) {
            console.error('Failed to fetch runs', err);
        }
    };

    useEffect(() => {
        fetchRuns();
    }, []);

    const handleStart = async () => {
        setError(null);
        const parsedYear = parseInt(targetYear, 10);
        if (Number.isNaN(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
            setError('Please enter a valid target year between 1900 and 2100.');
            return;
        }
        try {
            if (archiveFile) {
                await scraperApi.startRolloverUpload({
                    file: archiveFile,
                    target_year: parsedYear,
                    dry_run: dryRun,
                    check_existing_updates: checkExistingUpdates,
                });
                setArchiveFile(null);
            } else {
                await scraperApi.startRollover({
                    target_year: parsedYear,
                    dry_run: dryRun,
                    check_existing_updates: checkExistingUpdates,
                });
            }
            setTimeout(fetchRuns, 500);
        } catch (err) {
            setError(err.response?.data?.detail || 'Failed to start season rollover.');
        }
    };

    const handlePause = async () => {
        try {
            await scraperApi.pauseScraper();
            fetchRuns();
        } catch {
            setError('Failed to pause run.');
        }
    };

    const handleResume = async () => {
        try {
            await scraperApi.resumeScraper();
            fetchRuns();
        } catch {
            setError('Failed to resume run.');
        }
    };

    const handleAbort = async () => {
        if (!window.confirm('Are you sure you want to stop the active rollover run?')) return;
        try {
            await scraperApi.abortScraper();
            fetchRuns();
        } catch {
            setError('Failed to stop run.');
        }
    };

    const handleViewLogs = async (runId) => {
        const run = runs.find(r => r.run_id === runId);
        setSelectedRunId(runId);
        setSelectedRunMetadata(run);
        setLogContent('');
        setShowLogModal(true);
        try {
            const content = await scraperApi.getRunLogs(runId);
            setLogContent(content);
        } catch {
            setLogContent('Failed to load logs.');
        }
    };

    if (!isAdmin()) {
        return <div className="maintenance-page-container justify-center text-red-500 font-bold">Access Denied</div>;
    }

    return (
        <div className="maintenance-page-container">
            <div className="maintenance-content-card">
                <div className="admin-header">
                    <div className="header-left">
                        <Link to="/admin" className="back-link" title="Back to Admin Panel">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M20 11H7.83L13.42 5.41L12 4L4 12L12 20L13.41 18.59L7.83 13H20V11Z" fill="currentColor" />
                            </svg>
                        </Link>
                        <h1>Season Rollover</h1>
                    </div>
                </div>

                <div className="scraper-scroll-content">
                    {error && <div className="mb-4 p-3 bg-red-900/50 text-red-200 rounded border border-red-700">{error}</div>}

                    <div className="scraper-controls-row">
                        {/* Left Panel: Safe Rollover Parameters */}
                        <div className="execution-params-section">
                            <div className="control-group-header">
                                <h3 className="control-group-title">Rollover Parameters</h3>
                                <div className="header-controls">
                                    <label className="control-toggle">
                                        <input
                                            type="checkbox"
                                            checked={dryRun}
                                            onChange={(e) => setDryRun(e.target.checked)}
                                            disabled={isRunning}
                                        />
                                        <span>Dry Run</span>
                                    </label>
                                </div>
                            </div>

                            <div className="scraper-form-row">
                                <div className="form-group year-input">
                                    <label htmlFor="rollover-target-year">Target Year</label>
                                    <input
                                        id="rollover-target-year"
                                        type="number"
                                        min="1900"
                                        max="2100"
                                        value={targetYear}
                                        onChange={(e) => setTargetYear(e.target.value)}
                                        disabled={isRunning}
                                    />
                                </div>

                                <div className="form-group wide-select">
                                    <label className="control-toggle">
                                        <input
                                            type="checkbox"
                                            checked={checkExistingUpdates}
                                            onChange={(e) => setCheckExistingUpdates(e.target.checked)}
                                            disabled={isRunning}
                                        />
                                        <span>Check target year for updates</span>
                                    </label>
                                    <p style={{ fontSize: '0.8rem', marginTop: '0.35rem', opacity: 0.75 }}>
                                        Past seasons are never modified. When checked, existing entries in the target year are diffed and queued as pending review edits.
                                    </p>
                                </div>

                                <div className="form-group wide-select">
                                    <label htmlFor="rollover-archive-file">Saved pages archive (.zip, optional)</label>
                                    <input
                                        id="rollover-archive-file"
                                        type="file"
                                        accept=".zip,application/zip"
                                        onChange={(e) => setArchiveFile(e.target.files?.[0] || null)}
                                        disabled={isRunning}
                                    />
                                    {archiveFile && (
                                        <p style={{ fontSize: '0.8rem', marginTop: '0.35rem', opacity: 0.85 }}>
                                            Selected: {archiveFile.name}
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Right Panel: Run Status */}
                        <div className="scraper-status-section">
                            <div className="control-group-header">
                                <h3 className="control-group-title">Run Status</h3>
                            </div>

                            <div className="status-display-container">
                                <div className="status-header-row">
                                    <div className="traffic-light">
                                        <div
                                            className={`light ${error ? 'active-red' :
                                                !activeRun ? 'active-gray' :
                                                    activeRun.status === 'PAUSED' ? 'active-amber' :
                                                        activeRun.status === 'FAILED' ? 'active-red' :
                                                            activeRun.status === 'COMPLETED' ? 'active-green-static' :
                                                                ['RUNNING', 'PENDING'].includes(activeRun.status) ? 'active-green' : 'active-gray'
                                                }`}
                                            title={error || (activeRun ? activeRun.status : 'IDLE')}
                                        ></div>
                                        <div className="status-label">
                                            {activeRun ? activeRun.status : (error ? 'FAILED' : 'IDLE')}
                                        </div>
                                    </div>

                                    {activeRun && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => handleViewLogs(activeRun.run_id)}
                                        >
                                            View Logs
                                        </Button>
                                    )}
                                </div>

                                <div className="status-controls">
                                    {activeRun && activeRun.status === 'PAUSED' ? (
                                        <Button variant="success" onClick={handleResume}>
                                            Resume
                                        </Button>
                                    ) : (
                                        <Button variant="success" onClick={handleStart} disabled={isRunning}>
                                            {dryRun ? 'Start Dry Run' : 'Start Rollover'}
                                        </Button>
                                    )}

                                    <Button
                                        variant="warning"
                                        onClick={handlePause}
                                        disabled={!activeRun || activeRun.status !== 'RUNNING'}
                                    >
                                        Pause
                                    </Button>

                                    <Button
                                        variant="danger"
                                        onClick={handleAbort}
                                        disabled={!activeRun}
                                    >
                                        Stop
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* History Section */}
                    <div className="run-history-section">
                        <div className="control-group-header">
                            <h3 className="control-group-title">Run History</h3>
                        </div>
                        <div className="history-table-container">
                            <table className="history-table">
                                <thead>
                                    <tr>
                                        <th>Started</th>
                                        <th>Type</th>
                                        <th>Mode</th>
                                        <th className="text-center">Year</th>
                                        <th className="text-center">Dry Run</th>
                                        <th>Status</th>
                                        <th className="actions-col">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {runs.map(run => (
                                        <tr key={run.run_id}>
                                            <td>{formatDateTime(run.started_at)}</td>
                                            <td>{formatRunPhase(run.phase)}</td>
                                            <td>{formatRunMode(run.tier)}</td>
                                            <td className="text-center">{run.start_year || '-'}</td>
                                            <td className="text-center">{run.dry_run ? 'Yes' : 'No'}</td>
                                            <td>
                                                <Badge tone={SCRAPER_STATUS_TONES[run.status.toLowerCase()] || 'neutral'}>
                                                    {run.status}
                                                </Badge>
                                            </td>
                                            <td className="actions-col">
                                                <Button
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={() => handleViewLogs(run.run_id)}
                                                >
                                                    View
                                                </Button>
                                            </td>
                                        </tr>
                                    ))}
                                    {runs.length === 0 && (
                                        <tr>
                                            <td colSpan="7" className="p-8 text-center text-gray-500">No runs recorded</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>

            <Modal
                open={showLogModal}
                size="xl"
                flush
                title={
                    <>
                        Season Rollover Log -{' '}
                        {selectedRunMetadata
                            ? `${formatDateTime(selectedRunMetadata.started_at)} - ${selectedRunMetadata.status}`
                            : 'Loading...'}
                    </>
                }
                onClose={() => {
                    setShowLogModal(false);
                    setSelectedRunMetadata(null);
                    setSelectedRunId(null);
                }}
                footer={
                    <Button
                        variant="secondary"
                        onClick={() => {
                            setShowLogModal(false);
                            setSelectedRunMetadata(null);
                            setSelectedRunId(null);
                        }}
                    >
                        Close Viewer
                    </Button>
                }
            >
                <div className="log-modal-body">
                    <div className="log-container" ref={logContainerRef}>
                        <pre>{logContent || 'Connecting to live logs...'}</pre>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

export default ScraperMaintenancePage;
