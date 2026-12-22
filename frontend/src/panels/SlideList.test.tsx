import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SlideList } from './SlideList';
import type { SlideSummary } from '../api/types';

const slides: SlideSummary[] = [
  { id: '001-title', type: 'text', title: 'Title', depth: 'core', status: 'ready', pageCount: 1, verified: null },
  { id: '002-flux', type: 'text', title: 'Magnetic flux', depth: 'core', status: 'stale', pageCount: 1, verified: null },
];

describe('SlideList', () => {
  it('shows a status badge per slide and selects on arrow-down navigation', async () => {
    const onSelect = vi.fn();
    render(<SlideList slides={slides} activeSlideId="001-title" onSelect={onSelect} onCreate={vi.fn()} />);

    expect(screen.getByText('Fresh')).toBeInTheDocument();
    expect(screen.getByText('Stale')).toBeInTheDocument();

    const firstRow = screen.getByRole('button', { name: /Title/ });
    firstRow.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(onSelect).toHaveBeenCalledWith('002-flux');
  });
});
