import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import NumberField from '../../../../src/components/admin/fields/NumberField';
import SliderField from '../../../../src/components/admin/fields/SliderField';
import ToggleField from '../../../../src/components/admin/fields/ToggleField';
import InfoTooltip from '../../../../src/components/admin/fields/InfoTooltip';

describe('NumberField', () => {
    it('renders label and input', () => {
        render(
            <NumberField
                label="Population Size"
                value={1000}
                onChange={() => { }}
            />
        );
        expect(screen.getByText('Population Size')).toBeInTheDocument();
        expect(screen.getByRole('spinbutton')).toHaveValue(1000);
    });

    it('calls onChange with valid number', () => {
        const handleChange = vi.fn();
        render(
            <NumberField
                label="Test"
                value={100}
                onChange={handleChange}
            />
        );

        const input = screen.getByRole('spinbutton');
        fireEvent.change(input, { target: { value: '200' } });
        expect(handleChange).toHaveBeenCalledWith(200);
    });

    it('enforces min/max constraints', () => {
        render(
            <NumberField
                label="Test"
                value={50}
                min={0}
                max={100}
                onChange={() => { }}
            />
        );

        const input = screen.getByRole('spinbutton');
        expect(input).toHaveAttribute('min', '0');
        expect(input).toHaveAttribute('max', '100');
    });

    it('displays tooltip when provided', () => {
        render(
            <NumberField
                label="Test"
                value={100}
                tooltip="This is a helpful tip"
                onChange={() => { }}
            />
        );

        fireEvent.mouseEnter(screen.getByLabelText('Info'));
        expect(screen.getByRole('tooltip')).toHaveTextContent('This is a helpful tip');
    });
});

describe('SliderField', () => {
    it('renders label, slider, and value display', () => {
        render(
            <SliderField
                label="Mutation Rate"
                value={0.2}
                min={0}
                max={1}
                step={0.01}
                onChange={() => { }}
            />
        );

        expect(screen.getByText('Mutation Rate')).toBeInTheDocument();
        expect(screen.getByRole('slider')).toHaveValue('0.2');
        expect(screen.getByText('0.20')).toBeInTheDocument(); // Value display
    });

    it('calls onChange with parsed number', () => {
        const handleChange = vi.fn();
        render(
            <SliderField
                label="Test"
                value={0.5}
                min={0}
                max={1}
                step={0.1}
                onChange={handleChange}
            />
        );

        const slider = screen.getByRole('slider');
        fireEvent.change(slider, { target: { value: '0.8' } });
        expect(handleChange).toHaveBeenCalledWith(0.8);
    });
});

describe('ToggleField', () => {
    it('renders label and checkbox', () => {
        render(
            <ToggleField
                label="Enable Scoreboard"
                value={true}
                onChange={() => { }}
            />
        );

        expect(screen.getByText('Enable Scoreboard')).toBeInTheDocument();
        expect(screen.getByRole('checkbox')).toBeChecked();
    });

    it('toggles value on click', () => {
        const handleChange = vi.fn();
        render(
            <ToggleField
                label="Test"
                value={false}
                onChange={handleChange}
            />
        );

        const checkbox = screen.getByRole('checkbox');
        fireEvent.click(checkbox);
        expect(handleChange).toHaveBeenCalledWith(true);
    });
});

describe('InfoTooltip', () => {
    it('renders info icon without native title attribute (avoids duplicate browser tooltip)', () => {
        render(<InfoTooltip content="Helpful information" />);
        const icon = screen.getByLabelText('Info');
        expect(icon).toBeInTheDocument();
        expect(icon).not.toHaveAttribute('title');
    });

    it('displays accessible tooltip in document.body portal on hover and hides on leave', () => {
        const { container } = render(<InfoTooltip content="Helpful information" />);

        const icon = screen.getByLabelText('Info');
        fireEvent.mouseEnter(icon);

        const tooltip = screen.getByRole('tooltip');
        expect(tooltip).toHaveTextContent('Helpful information');
        expect(tooltip.parentElement).toBe(document.body);
        expect(container.contains(tooltip)).toBe(false);
        expect(icon).toHaveAttribute('aria-describedby', tooltip.id);

        fireEvent.mouseLeave(icon);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('supports keyboard focus, Escape dismissal, and blur', () => {
        render(<InfoTooltip content="Keyboard help" />);
        const icon = screen.getByLabelText('Info');

        fireEvent.focus(icon);
        expect(screen.getByRole('tooltip')).toHaveTextContent('Keyboard help');

        fireEvent.keyDown(icon, { key: 'Escape' });
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

        fireEvent.focus(icon);
        expect(screen.getByRole('tooltip')).toHaveTextContent('Keyboard help');

        fireEvent.blur(icon);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
});
