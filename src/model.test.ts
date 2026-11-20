import { describe, expect, it } from 'vitest';
import { impose, newPage, paddedSlots, spreadsFor, spreadIndexOfSlot } from './model';

describe('impose', () => {
  it('lays out an 8 page zine on 2 sheets', () => {
    // page numbers are slot + 1
    const toPages = (pair: [number, number]) => pair.map((s) => s + 1);
    const plan = impose(8);
    expect(plan).toHaveLength(2);
    expect(toPages(plan[0].front)).toEqual([8, 1]);
    expect(toPages(plan[0].back)).toEqual([2, 7]);
    expect(toPages(plan[1].front)).toEqual([6, 3]);
    expect(toPages(plan[1].back)).toEqual([4, 5]);
  });

  it('uses every page exactly once', () => {
    for (const total of [4, 8, 12, 16, 32]) {
      const seen = impose(total).flatMap((s) => [...s.front, ...s.back]).sort((a, b) => a - b);
      expect(seen).toEqual([...Array(total).keys()]);
    }
  });

  it('puts the centre spread on the same side of the innermost sheet', () => {
    const plan = impose(12);
    expect(plan[2].back.map((s) => s + 1)).toEqual([6, 7]);
  });
});

describe('paddedSlots', () => {
  it('pads before the back cover', () => {
    const pages = Array.from({ length: 6 }, newPage);
    const slots = paddedSlots(pages);
    expect(slots).toHaveLength(8);
    expect(slots[0]).toBe(pages[0]);
    expect(slots[4]).toBe(pages[4]);
    expect(slots[5]).toBeNull();
    expect(slots[6]).toBeNull();
    expect(slots[7]).toBe(pages[5]);
  });

  it('leaves multiples of 4 alone', () => {
    const pages = Array.from({ length: 8 }, newPage);
    expect(paddedSlots(pages)).toBe(pages);
  });
});

describe('spreads', () => {
  it('has a lone cover, facing pairs and a lone back', () => {
    expect(spreadsFor(8)).toEqual([
      { right: 0 },
      { left: 1, right: 2 },
      { left: 3, right: 4 },
      { left: 5, right: 6 },
      { left: 7 },
    ]);
    expect([0, 1, 2, 3, 6, 7].map(spreadIndexOfSlot)).toEqual([0, 1, 1, 2, 3, 4]);
  });
});
