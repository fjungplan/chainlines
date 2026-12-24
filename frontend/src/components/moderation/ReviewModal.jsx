import React, { useState } from 'react';
import Button from '../common/Button';
import Modal from '../common/Modal';
import './ReviewModal.css';

/**
 * Generic Modal for confirming actions with a reason/note.
 * Used for Reject, Revert, and Re-apply actions.
 */
export default function ReviewModal({
    title,
    action,
    variant = 'danger',
    onClose,
    onConfirm,
    isReasonRequired = true
}) {
    const [notes, setNotes] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleConfirm = async () => {
        if (isReasonRequired && !notes.trim()) {
            setError('Please provide a reason.');
            return;
        }

        setError('');
        setLoading(true);
        try {
            await onConfirm(notes);
        } catch {
            setLoading(false);
        }
    };

    return (
        <Modal
            open
            title={title}
            size="sm"
            onClose={onClose}
            className="review-modal"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose} disabled={loading}>
                        Cancel
                    </Button>
                    <Button
                        variant={variant}
                        onClick={handleConfirm}
                        disabled={loading || (isReasonRequired && !notes.trim())}
                    >
                        {loading ? 'Processing...' : `Confirm ${action}`}
                    </Button>
                </>
            }
        >
            <div className="review-section">
                <label className="reason-label">
                    {isReasonRequired ? 'Reason (Required)' : 'Reason (Optional)'}
                </label>
                <textarea
                    value={notes}
                    onChange={e => {
                        setNotes(e.target.value);
                        if (error) setError('');
                    }}
                    placeholder={isReasonRequired
                        ? "Please enter a reason for this action..."
                        : "Optional: Enter a reason..."}
                    rows={4}
                    className={error ? 'validation-error' : ''}
                    autoFocus
                />
                {error && <div className="error-message">{error}</div>}
            </div>
        </Modal>
    );
}
