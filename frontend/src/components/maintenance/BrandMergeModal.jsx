import { useState, useEffect } from 'react';
import { sponsorsApi } from '../../api/sponsors';
import { LoadingSpinner } from '../Loading';
import { ArrowRight, Merge } from 'lucide-react';
import Button from '../common/Button';
import Modal from '../common/Modal';
import './SponsorEditor.css';

/**
 * Modal for merging one SponsorBrand into another.
 * Destructive operation for the source brand.
 * 
 * @param {Object} props
 * @param {boolean} props.isOpen
 * @param {Object} props.sourceBrand - The brand being merged away { brand_id, brand_name, master_id, default_hex_color }
 * @param {Function} props.onClose
 * @param {Function} props.onSuccess
 */
export default function BrandMergeModal({ isOpen, sourceBrand, onClose, onSuccess }) {
    // Steps: 'search' -> 'confirm'
    const [step, setStep] = useState('search');

    // Search State
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [searchLoading, setSearchLoading] = useState(false);
    const [targetBrand, setTargetBrand] = useState(null);
    const [reason, setReason] = useState('');

    // Submission State
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState(null);

    // Reset loop
    useEffect(() => {
        if (isOpen) {
            setStep('search');
            setSearchQuery('');
            setSearchResults([]);
            setTargetBrand(null);
            setReason('');
            setError(null);
            setSubmitting(false);
        }
    }, [isOpen]);

    // Search Logic
    useEffect(() => {
        if (searchQuery.length < 2) {
            setSearchResults([]);
            return;
        }

        const timer = setTimeout(async () => {
            setSearchLoading(true);
            try {
                // Search Brands directly
                const res = await sponsorsApi.searchBrands(searchQuery, 15);
                const items = res.items || res;

                // Filter out self
                const filtered = items.filter(b => b.brand_id !== sourceBrand?.brand_id);
                setSearchResults(filtered);
            } catch (err) {
                console.error("Search failed:", err);
            } finally {
                setSearchLoading(false);
            }
        }, 300);

        return () => clearTimeout(timer);
    }, [searchQuery, sourceBrand]);

    const handleSelectTarget = (brand) => {
        setTargetBrand(brand);
        setStep('confirm');
        setReason('');
        setError(null);
    };

    const handleMerge = async () => {
        if (!sourceBrand || !targetBrand || !reason.trim()) return;

        setSubmitting(true);
        setError(null);

        try {
            const response = await sponsorsApi.mergeBrand(sourceBrand.brand_id, targetBrand.brand_id, reason.trim());

            // If it's a pending edit, we might want to show the message
            if (response?.status === 'pending') {
                alert(response.message || "Merge submitted for moderation.");
            }

            if (onSuccess) onSuccess();
            onClose();
        } catch (err) {
            console.error("Merge failed:", err);
            setError(err.response?.data?.detail || "Merge failed. Please try again.");
            setSubmitting(false);
        }
    };

    if (!isOpen || !sourceBrand) return null;

    return (
        <Modal
            open={isOpen && !!sourceBrand}
            title="Merge Brand"
            size="md"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancel</Button>
                    {step === 'confirm' && (
                        <>
                            <Button variant="secondary" onClick={() => setStep('search')} disabled={submitting}>Back</Button>
                            <Button
                                variant="danger"
                                onClick={handleMerge}
                                disabled={submitting || !reason.trim()}
                            >
                                {submitting ? 'Merging...' : 'Confirm Merge'}
                            </Button>
                        </>
                    )}
                </>
            }
        >
            <div style={{ minHeight: '260px' }}>
                {error && <div className="error-banner">{error}</div>}

                {step === 'search' && (
                    <div>
                        <p style={{ color: 'var(--color-text-secondary)', marginBottom: '1rem' }}>
                            You are merging <strong style={{ color: 'var(--color-accent)' }}>{sourceBrand.brand_name}</strong>.
                            <br />
                            All links will be moved to the target brand, and this source brand will be deleted.
                        </p>

                        <div className="form-group">
                            <label>Search Target Brand</label>
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search brands..."
                                autoFocus
                            />
                        </div>

                        {searchLoading && <LoadingSpinner />}

                        {!searchLoading && searchResults.length > 0 && (
                            <div className="brands-list">
                                {searchResults.map(brand => (
                                    <div
                                        key={brand.brand_id}
                                        className="brand-item"
                                        onClick={() => handleSelectTarget(brand)}
                                    >
                                        <div className="brand-color" style={{ backgroundColor: brand.default_hex_color }}></div>
                                        <div className="brand-info">
                                            <div className="brand-name">{brand.brand_name}</div>
                                            {brand.display_name && <div className="brand-display">{brand.display_name}</div>}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {step === 'confirm' && (
                    <div style={{ textAlign: 'center' }}>
                        <Merge size={28} strokeWidth={1.75} style={{ color: 'var(--color-accent)', marginBottom: '0.75rem' }} aria-hidden="true" />
                        <h3 style={{ margin: 0, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Confirm Merge</h3>

                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '1rem',
                            margin: '1.5rem 0',
                            padding: '1rem',
                            background: 'var(--color-bg-primary)',
                            border: '1px solid var(--color-border-strong)'
                        }}>
                            <span style={{ color: 'var(--color-status-rejected-text)' }}>{sourceBrand.brand_name}</span>
                            <ArrowRight size={16} style={{ color: 'var(--color-text-muted)' }} aria-hidden="true" />
                            <span style={{ color: 'var(--color-status-approved-text)', fontWeight: 600 }}>{targetBrand.brand_name}</span>
                        </div>

                        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
                            This action is <strong>irreversible</strong>.
                            <br />
                            Any overlapping eras will combine prominence and keep the best rank.
                        </p>

                        <div className="form-group" style={{ textAlign: 'left' }}>
                            <label htmlFor="merge-reason">Justification / Source Notes</label>
                            <textarea
                                id="merge-reason"
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="Reason for merge (e.g. 'Duplicate brand', 'Official merger 2024')"
                                rows={3}
                                style={{ width: '100%', resize: 'vertical' }}
                            />
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}
