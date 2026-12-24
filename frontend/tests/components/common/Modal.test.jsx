import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Modal from '../../../src/components/common/Modal';

describe('Modal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <Modal open={false} title="Hidden" onClose={vi.fn()}>
        Body
      </Modal>
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders title, body, footer, and calls onClose from close button and Escape', () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Edit Item" onClose={onClose} footer={<button type="button">Save</button>}>
        <p>Modal content</p>
      </Modal>
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit Item' })).toBeInTheDocument();
    expect(screen.getByText('Modal content')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('supports flush body mode and clicking overlay backdrop to close', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal open title="Flush Modal" size="lg" flush onClose={onClose}>
        <div>Split view</div>
      </Modal>
    );

    expect(container.querySelector('.ui-modal-dialog')).toHaveClass('ui-modal-lg');
    expect(container.querySelector('.ui-modal-body')).toHaveClass('ui-modal-body-flush');

    fireEvent.click(container.querySelector('.ui-modal-overlay'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the dialog on mount', () => {
    render(
      <Modal open title="Focused Modal" onClose={vi.fn()}>
        <p>Body</p>
      </Modal>
    );

    expect(document.activeElement).toBe(screen.getByRole('dialog'));
  });
});
