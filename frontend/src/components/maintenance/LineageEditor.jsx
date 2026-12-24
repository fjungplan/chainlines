import React, { useState } from 'react';
import { Minus } from 'lucide-react';
import { editsApi } from '../../api/edits';
import Button from '../common/Button';
import Modal from '../common/Modal';
import '../../pages/maintenance/LineageMaintenancePage.css';

const EVENT_TYPES = {
    MERGE: 'MERGE',
    SPLIT: 'SPLIT'
};

const LineageEditor = ({ open, onClose, onSuccess }) => {
    const [eventType, setEventType] = useState(EVENT_TYPES.MERGE);
    const [year, setYear] = useState(new Date().getFullYear());
    const [reason, setReason] = useState('');
    const [error, setError] = useState(null);
    const [message, setMessage] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    // Merge State
    const [sourceIds, setSourceIds] = useState(['', '']); // Start with 2 slots
    const [newTeamName, setNewTeamName] = useState('');
    const [newTeamTier, setNewTeamTier] = useState(1);

    // Split State
    const [splitSourceId, setSplitSourceId] = useState('');
    const [splitNewTeams, setSplitNewTeams] = useState([
        { name: '', tier: 1 },
        { name: '', tier: 1 }
    ]);

    if (!open) return null;

    const isValid = () => {
        if (!reason || reason.length < 10) return false;
        if (eventType === EVENT_TYPES.MERGE) {
            if (sourceIds.some(id => !id)) return false;
            if (!newTeamName) return false;
        }
        if (eventType === EVENT_TYPES.SPLIT) {
            if (!splitSourceId) return false;
            if (splitNewTeams.some(t => !t.name)) return false;
        }
        return true;
    };

    const handleSourceIdChange = (index, value) => {
        const newIds = [...sourceIds];
        newIds[index] = value;
        setSourceIds(newIds);
    };

    const addSourceId = () => {
        if (sourceIds.length < 5) setSourceIds([...sourceIds, '']);
    };

    const removeSourceId = (index) => {
        if (sourceIds.length > 2) {
            setSourceIds(sourceIds.filter((_, i) => i !== index));
        }
    };

    const handleSplitTeamChange = (index, field, value) => {
        const newTeams = [...splitNewTeams];
        newTeams[index] = { ...newTeams[index], [field]: value };
        setSplitNewTeams(newTeams);
    };

    const addSplitTeam = () => {
        if (splitNewTeams.length < 5) {
            setSplitNewTeams([...splitNewTeams, { name: '', tier: 1 }]);
        }
    };

    const removeSplitTeam = (index) => {
        if (splitNewTeams.length > 2) {
            setSplitNewTeams(splitNewTeams.filter((_, i) => i !== index));
        }
    };

    const handleSubmit = async () => {
        setError(null);
        setSubmitting(true);
        try {
            let res;
            if (eventType === EVENT_TYPES.MERGE) {
                res = await editsApi.createMerge({
                    source_node_ids: sourceIds,
                    merge_year: parseInt(year),
                    new_team_name: newTeamName,
                    new_team_tier: parseInt(newTeamTier),
                    reason
                });
            } else {
                res = await editsApi.createSplit({
                    source_node_id: splitSourceId,
                    split_year: parseInt(year),
                    new_teams: splitNewTeams.map(t => ({ ...t, tier: parseInt(t.tier) })),
                    reason
                });
            }

            setMessage(res.message);
            setTimeout(() => {
                onClose();
                if (onSuccess) onSuccess();
            }, 1000);
        } catch (err) {
            console.error(err);
            setError(err.response?.data?.detail || "Failed to submit edit");
            setSubmitting(false);
        }
    };

    return (
        <Modal
            open={open}
            title="Create Lineage Event"
            size="md"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancel</Button>
                    <Button
                        variant="primary"
                        onClick={handleSubmit}
                        disabled={!isValid() || submitting}
                    >
                        {submitting ? 'Submitting...' : 'Submit Request'}
                    </Button>
                </>
            }
        >
            <div>
                {error && <div className="error-banner">{error}</div>}
                {message && (
                    <div style={{
                        padding: '0.75rem',
                        marginBottom: '1rem',
                        background: 'var(--color-status-approved-bg)',
                        border: '1px solid var(--color-status-approved-border)',
                        color: 'var(--color-status-approved-text)',
                    }}>
                        {message}
                    </div>
                )}

                <div className="form-group">
                    <label>Event Type</label>
                    <select
                        value={eventType}
                        onChange={(e) => setEventType(e.target.value)}
                    >
                        <option value={EVENT_TYPES.MERGE}>Merge (Combine Teams)</option>
                        <option value={EVENT_TYPES.SPLIT}>Split (Divide Team)</option>
                    </select>
                </div>

                <div className="form-group">
                    <label>Event Year</label>
                    <input
                        type="number"
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                    />
                </div>

                {eventType === EVENT_TYPES.MERGE && (
                    <div className="lineage-form-section">
                        <h3>Source Teams (to be merged)</h3>
                        {sourceIds.map((id, index) => (
                            <div className="input-row" key={index}>
                                <input
                                    type="text"
                                    placeholder={`Source Team ID #${index + 1} (UUID)`}
                                    value={id}
                                    onChange={(e) => handleSourceIdChange(index, e.target.value)}
                                    style={{ flex: 1 }}
                                />
                                {sourceIds.length > 2 && (
                                    <Button variant="danger" size="sm" onClick={() => removeSourceId(index)} aria-label="Remove source team">
                                        <Minus size={14} aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                        ))}
                        {sourceIds.length < 5 && (
                            <Button variant="secondary" size="sm" onClick={addSourceId}>
                                + Add Source Team
                            </Button>
                        )}

                        <h3 style={{ marginTop: '1.5rem', marginBottom: '1rem' }}>Resulting Team</h3>
                        <div className="form-group">
                            <label>New Team Name</label>
                            <input
                                type="text"
                                value={newTeamName}
                                onChange={(e) => setNewTeamName(e.target.value)}
                            />
                        </div>
                        <div className="form-group">
                            <label>New Team Tier</label>
                            <select
                                value={newTeamTier}
                                onChange={(e) => setNewTeamTier(e.target.value)}
                            >
                                <option value={1}>WorldTour</option>
                                <option value={2}>ProTeam</option>
                                <option value={3}>Continental</option>
                            </select>
                        </div>
                    </div>
                )}

                {eventType === EVENT_TYPES.SPLIT && (
                    <div className="lineage-form-section">
                        <h3>Source Team (to be split)</h3>
                        <div className="form-group">
                            <label>Source Team ID</label>
                            <input
                                type="text"
                                placeholder="Source Team UUID"
                                value={splitSourceId}
                                onChange={(e) => setSplitSourceId(e.target.value)}
                            />
                        </div>

                        <h3 style={{ marginTop: '1.5rem' }}>Resulting Teams</h3>
                        {splitNewTeams.map((team, index) => (
                            <div className="input-row" key={index}>
                                <input
                                    type="text"
                                    placeholder={`Team #${index + 1} Name`}
                                    value={team.name}
                                    onChange={(e) => handleSplitTeamChange(index, 'name', e.target.value)}
                                    style={{ flex: 2 }}
                                />
                                <select
                                    value={team.tier}
                                    onChange={(e) => handleSplitTeamChange(index, 'tier', e.target.value)}
                                    style={{ flex: 1 }}
                                >
                                    <option value={1}>WT</option>
                                    <option value={2}>Pro</option>
                                    <option value={3}>Conti</option>
                                </select>
                                {splitNewTeams.length > 2 && (
                                    <Button variant="danger" size="sm" onClick={() => removeSplitTeam(index)} aria-label="Remove result team">
                                        <Minus size={14} aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                        ))}
                        {splitNewTeams.length < 5 && (
                            <Button variant="secondary" size="sm" onClick={addSplitTeam}>
                                + Add Result Team
                            </Button>
                        )}
                    </div>
                )}

                <div className="form-group">
                    <label>Reason for Change *</label>
                    <textarea
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Please explain why this event is needed and provide sources if possible."
                        rows={3}
                        style={{ borderColor: (!reason || reason.length < 10) ? 'var(--color-status-pending-border)' : undefined }}
                    />
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>
                        Required (min 10 chars)
                    </div>
                </div>
            </div>
        </Modal>
    );
};

export default LineageEditor;
