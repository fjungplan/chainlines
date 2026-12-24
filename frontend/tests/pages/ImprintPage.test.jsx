import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import ImprintPage from '../../src/pages/ImprintPage';

describe('ImprintPage', () => {
    it('renders concise German DDG/GDPR content by default without generator template leftovers', () => {
        render(<ImprintPage />);

        expect(screen.getByRole('heading', { name: 'Impressum' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Datenschutzerklärung' })).toBeInTheDocument();
        expect(screen.getByText(/§\s*5\s*DDG/)).toBeInTheDocument();
        expect(screen.getByText(/CC-BY-SA 4\.0/)).toBeInTheDocument();
        expect(screen.getByText(/Hetzner Online GmbH/)).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /localStorage/ })).toBeInTheDocument();
        expect(screen.getByText(/Die Nutzung und Übertragung von Informationen/)).toBeInTheDocument();
        expect(screen.getByText(/Verweise auf Ihren Account.*anonymisiert/i)).toBeInTheDocument();

        // Ensure zero leftovers from the old online generator template
        expect(screen.queryByText(/datenschutz-generator\.de/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Schwenke/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Blogs und Publikationsmedien/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Buchungsbelege/i)).not.toBeInTheDocument();
    });

    it('switches to concise English content when language toggle is clicked', () => {
        render(<ImprintPage />);

        const enButton = screen.getByRole('button', { name: 'EN' });
        fireEvent.click(enButton);
        expect(enButton).toHaveAttribute('aria-pressed', 'true');

        expect(screen.getByRole('heading', { name: 'Legal Notice' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();
        expect(screen.getByText(/§\s*5\s*DDG/)).toBeInTheDocument();
        expect(screen.getByText(/The use and transfer to any other app of information received from Google APIs/)).toBeInTheDocument();
        expect(screen.getByText(/We only collect your full name, email address, and profile picture/)).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /localStorage/ })).toBeInTheDocument();

        expect(screen.queryByText(/datenschutz-generator\.de/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Schwenke/i)).not.toBeInTheDocument();
    });
});
