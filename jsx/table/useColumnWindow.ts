import {useState, useLayoutEffect} from 'react';

// A table with this many columns or fewer draws them all, so the browser's
// own find reaches every one.
const DRAW_ALL = 60;
// How far the table scrolls sideways before other columns are drawn, in
// pixels. As much is drawn past each edge.
const STEP = 600;

/**
 * Picks the columns of a wide table that are in view, so only those are
 * drawn. The first column is always drawn, since it stays at the left edge.
 *
 * @param scroll - the element that scrolls the table
 * @param widths - each column's width, in order
 */
export function useColumnWindow(
  scroll: HTMLElement | null,
  widths: number[],
): {start: number, end: number, before: number, after: number} {
  const [view, setView] = useState({left: 0, width: 1000});

  useLayoutEffect(() => {
    if (!scroll) {
      return;
    }
    /**
     * Reads how far the table is scrolled sideways, to the nearest step
     */
    const measure = () => {
      const left = Math.floor(scroll.scrollLeft / STEP) * STEP;
      const width = scroll.clientWidth;
      setView((prev) => prev.left === left && prev.width === width
        ? prev : {left, width});
    };
    measure();
    scroll.addEventListener('scroll', measure, {passive: true});
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    return () => {
      scroll.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [scroll]);

  if (widths.length <= DRAW_ALL) {
    return {start: 1, end: widths.length, before: 0, after: 0};
  }
  const from = view.left - STEP;
  const to = view.left + view.width + 2 * STEP;
  let start = 1;
  let before = 0;
  let x = widths[0];
  while (start < widths.length - 1 && x + widths[start] < from) {
    x += widths[start];
    before += widths[start];
    start++;
  }
  let end = start;
  while (end < widths.length && x < to) {
    x += widths[end];
    end++;
  }
  const after = widths.slice(end).reduce((sum, width) => sum + width, 0);
  return {start, end, before, after};
}
