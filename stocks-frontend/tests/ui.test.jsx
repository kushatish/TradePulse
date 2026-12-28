// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Feedback from '../src/components/Feedback';
import { replay } from '../src/services/strategy.ts';
it('offers a retry on an unavailable quote', () => {
  const retry = vi.fn();
  render(<Feedback error="Unavailable" retry={retry} />);
  fireEvent.click(screen.getByText('Retry'));
  expect(retry).toHaveBeenCalledOnce();
});
it('charges brokerage on both legs without trading on the signal tick', () => {
  const ticks = [1, 2, 3, 4, 5, 100, 110].map((price) => ({ price }));
  expect(replay(ticks, 10)).toEqual({ profit: 9.79, trades: 1 });
});
