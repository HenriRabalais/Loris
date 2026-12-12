import {useEffect, useRef, RefObject} from 'react';

/**
 * Marks each strip of tabs inside the referenced element with the edges it
 * is cut at, in data-fade ("start", "end" or "both"), so the stylesheet can
 * fade them. A strip has no scrollbar, so a mouse wheel turned over it
 * scrolls it sideways.
 *
 * A tab that becomes the selected one is scrolled into view.
 *
 * @param ref - the element holding the strips
 */
export function useTabStrips(ref: RefObject<HTMLElement>) {
  const selected = useRef<Element | null>(null);
  useEffect(() => {
    const tab = ref.current?.querySelector(
      '.rt-tabs [aria-selected="true"]'
    ) ?? null;
    if (tab && tab !== selected.current) {
      const still = window.matchMedia?.(
        '(prefers-reduced-motion: reduce)'
      ).matches;
      tab.scrollIntoView({
        behavior: still ? 'auto' : 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }
    selected.current = tab;
  });

  useEffect(() => {
    const strips = Array.from(
      ref.current?.querySelectorAll<HTMLElement>('.rt-tabs') ?? []
    );
    /**
     * Marks a strip with the edges it is cut at
     *
     * @param strip - the strip
     */
    const mark = (strip: HTMLElement) => {
      const start = strip.scrollLeft > 0;
      const end = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      if (start && end) {
        strip.dataset.fade = 'both';
      } else if (start || end) {
        strip.dataset.fade = start ? 'start' : 'end';
      } else {
        delete strip.dataset.fade;
      }
    };
    /**
     * Marks the strip that scrolled
     *
     * @param e - the scroll
     */
    const onScroll = (e: Event) => mark(e.currentTarget as HTMLElement);
    /**
     * Scrolls a cut strip sideways when the wheel turns up or down over it
     *
     * @param e - the wheel event
     */
    const onWheel = (e: WheelEvent) => {
      const strip = e.currentTarget as HTMLElement;
      if (strip.scrollWidth > strip.clientWidth
        && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        strip.scrollLeft += e.deltaY;
      }
    };
    const observer = new ResizeObserver(() => strips.forEach(mark));
    strips.forEach((strip) => {
      mark(strip);
      strip.addEventListener('scroll', onScroll);
      strip.addEventListener('wheel', onWheel, {passive: false});
      observer.observe(strip);
      Array.from(strip.children).forEach((tab) => observer.observe(tab));
    });
    return () => {
      observer.disconnect();
      strips.forEach((strip) => {
        strip.removeEventListener('scroll', onScroll);
        strip.removeEventListener('wheel', onWheel);
      });
    };
  });
}
