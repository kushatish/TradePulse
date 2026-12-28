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
  expect(replay(ticks, 10)).toMatchObject({ profit: 9.79, trades: 1 });
});
it('reports losses, benchmark and drawdown including exit costs', () => {
  const ticks = [1, 2, 3, 4, 5, 100, 90].map((price) => ({ price }));
  expect(replay(ticks, 0, 5, 10)).toMatchObject({
    profit: -10.19,
    drawdown: 10.19,
    benchmark: -10.19,
    wins: 0,
  });
  expect(replay(ticks, 0, 5, 0, true).trades).toBe(0);
  expect(replay(ticks, 0, 10).benchmark).toBeNull();
  expect(() => replay(ticks, -1)).toThrow();
});
