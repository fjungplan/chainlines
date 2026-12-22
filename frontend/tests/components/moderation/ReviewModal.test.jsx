import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import ReviewModal from '../../../src/components/moderation/ReviewModal';

vi.mock('../../../src/components/common/Button', () => ({
    default: ({ children, ...props }) => <button {...props}>{children}</button>
}));

describe('ReviewModal', () => {
    const mockOnClose = vi.fn();
    const mockOnConfirm = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    const renderModal = (props = {}) => render(
        <ReviewModal
            title="Reject Edit"
            action="Reject"
            variant="danger"
            onClose={mockOnClose}
            onConfirm={mockOnConfirm}
            {...props}
        />
    );

    describe('Rendering', () => {
        it('renders title, required label, and confirm button', () => {
            renderModal();

            expect(screen.getByText('Reject Edit')).toBeInTheDocument();
            expect(screen.getByText('Reason (Required)')).toBeInTheDocument();
            expect(screen.getByText('Confirm Reject')).toBeInTheDocument();
            expect(screen.getByText('Cancel')).toBeInTheDocument();
        });

        it('renders optional label when isReasonRequired is false', () => {
            renderModal({ title: 'Approve Edit', action: 'Approve', isReasonRequired: false });

            expect(screen.getByText('Reason (Optional)')).toBeInTheDocument();
            expect(screen.getByText('Confirm Approve')).not.toBeDisabled();
        });
    });

    describe('Validation & Confirmation', () => {
        it('disables confirm button when reason is required and empty or whitespace', () => {
            renderModal();

            const confirmButton = screen.getByText('Confirm Reject');
            const textarea = screen.getByRole('textbox');

            expect(confirmButton).toBeDisabled();

            fireEvent.change(textarea, { target: { value: '   ' } });
            expect(confirmButton).toBeDisabled();
        });

        it('enables confirm button and calls onConfirm with notes when reason is entered', async () => {
            mockOnConfirm.mockResolvedValue();
            renderModal();

            const textarea = screen.getByRole('textbox');
            fireEvent.change(textarea, { target: { value: 'Needs citation' } });

            const confirmButton = screen.getByText('Confirm Reject');
            expect(confirmButton).not.toBeDisabled();
            fireEvent.click(confirmButton);

            await waitFor(() => {
                expect(mockOnConfirm).toHaveBeenCalledWith('Needs citation');
            });
        });

        it('allows confirming without notes when reason is optional', async () => {
            mockOnConfirm.mockResolvedValue();
            renderModal({ title: 'Approve Edit', action: 'Approve', isReasonRequired: false });

            fireEvent.click(screen.getByText('Confirm Approve'));

            await waitFor(() => {
                expect(mockOnConfirm).toHaveBeenCalledWith('');
            });
        });

        it('disables buttons and shows Processing... while confirming', async () => {
            let resolveConfirm;
            mockOnConfirm.mockReturnValue(new Promise(resolve => { resolveConfirm = resolve; }));

            renderModal();

            fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Duplicate entry' } });
            fireEvent.click(screen.getByText('Confirm Reject'));

            await waitFor(() => {
                expect(screen.getByText('Processing...')).toBeDisabled();
                expect(screen.getByText('Cancel')).toBeDisabled();
            });

            resolveConfirm();
        });
    });

    describe('Modal Controls', () => {
        it('closes on Escape key', () => {
            renderModal();

            const modal = screen.getByRole('dialog');
            fireEvent.keyDown(modal, { key: 'Escape' });

            expect(mockOnClose).toHaveBeenCalled();
        });

        it('closes on overlay click', () => {
            const { container } = renderModal();

            fireEvent.click(container.querySelector('.modal-overlay'));

            expect(mockOnClose).toHaveBeenCalled();
        });

        it('does not close on modal content click', () => {
            const { container } = renderModal();

            fireEvent.click(container.querySelector('.modal-content'));

            expect(mockOnClose).not.toHaveBeenCalled();
        });

        it('calls onClose when close button clicked', () => {
            renderModal();

            fireEvent.click(screen.getByLabelText('Close'));

            expect(mockOnClose).toHaveBeenCalled();
        });

        it('focuses modal on mount', () => {
            const { container } = renderModal();

            expect(document.activeElement).toBe(container.querySelector('.modal-content'));
        });
    });
});
