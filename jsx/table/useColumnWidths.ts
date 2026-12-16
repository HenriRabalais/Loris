import {useMemo} from 'react';
import {displayOf} from './tableState';
import type {Column} from './RecordTable';

const MIN_WIDTH = 64;
// Free text stops here and ends in an ellipsis. Identifiers, dates and
// numbers are never cut; option values and lists fit up to the larger bound.
const TEXT_WIDTH = 320;
const OPTION_WIDTH = 320;
const LIST_WIDTH = 280;
const SHOWN_TAGS = 3;
// The cell's side padding, and a pixel or two of slack.
const CELL_PADDING = 24;
// The arrow a linked cell shows on hover
const LINK_EXTRA = 32;
// The row menu beside the record's identifier
const MENU_EXTRA = 24;
// The header's sort icon and its gap.
const HEADER_EXTRA = 44;
// Enough records to find each column's long values without reading them all.
const SAMPLE = 5000;
// How many of a column's longest values are measured.
const CANDIDATES = 3;

/**
 * Gives each visible column a width from the records given, the ones in view,
 * so one long value elsewhere in the table does not widen a column for every
 * row. A column is as wide as its label or its widest value. Identifiers,
 * dates and numbers always show in full; lists, option values and free text
 * stop at a bound, past which the cell shows the rest on hover. Values are measured in a hidden
 * element inside the table, so they take the table's own fonts. The columns
 * whose widest value does not fit are listed as clipped.
 *
 * @param records - the records to fit, those in view
 * @param columns - the visible columns
 * @param container - an element inside the table to measure in
 * @param menuBeside - the column that holds the row menu, if any
 */
export function useColumnWidths<R>(
  records: R[],
  columns: Column<R>[],
  container: HTMLElement | null,
  menuBeside?: string,
): {widths: {[name: string]: number}, clipped: Set<string>} {
  const names = columns.map((c) => c.name).join('|');
  return useMemo(() => {
    const widths: {[name: string]: number} = {};
    const clipped = new Set<string>();
    if (!container) {
      return {widths, clipped};
    }
    // Reading a width makes the browser lay the whole table out again, so
    // every probe goes in the page before the first one is read.
    const probes = document.createDocumentFragment();

    /**
     * Adds a hidden element that holds a piece of content as the table
     * draws it
     *
     * @param build - fills the element
     */
    const probe = (build: (el: HTMLElement) => void): HTMLElement => {
      const el = document.createElement('span');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:absolute;left:-9999px;top:0;'
        + 'visibility:hidden;white-space:nowrap;';
      build(el);
      probes.appendChild(el);
      return el;
    };

    const step = Math.max(1, Math.floor(records.length / SAMPLE));
    const fits = columns.map((column) => {
      const options = column.filter?.options;
      const exact = column.type === 'id' || column.type === 'date'
        || column.type === 'number';
      const list = !!column.tag || records.some(
        (record) => Array.isArray(column.value(record))
      );
      let limit = TEXT_WIDTH;
      if (exact) {
        limit = Infinity;
      } else if (list) {
        limit = LIST_WIDTH;
      } else if (options) {
        limit = OPTION_WIDTH;
      }
      const longest: {text: string, value: unknown}[] = [];
      for (let i = 0; i < records.length; i += step) {
        const record = records[i];
        const value = column.value(record);
        const text = displayOf(column, value, record);
        if (text === '') {
          continue;
        }
        if (longest.length < CANDIDATES
          || text.length > longest[longest.length - 1].text.length) {
          if (!longest.some((l) => l.text === text)) {
            longest.push({text, value});
            longest.sort((a, b) => b.text.length - a.text.length);
            longest.length = Math.min(longest.length, CANDIDATES);
          }
        }
      }
      const values = longest.map(({text, value}) => ({
        extra: column.relation
          ? LINK_EXTRA * (Array.isArray(value) ? value.length : 1) : 0,
        el: probe((el) => {
          if (column.tag) {
            el.className = 'rt-tags';
            const values = Array.isArray(value) ? value : [value];
            const shown = values.length > SHOWN_TAGS
              ? values.slice(0, SHOWN_TAGS - 1) : values;
            const labels = Array.isArray(value)
              ? shown.map((v) => options?.[String(v)] ?? String(v))
              : [text];
            if (shown.length < values.length) {
              labels.push('+' + (values.length - shown.length));
            }
            labels.forEach((label) => {
              const tag = document.createElement('span');
              tag.className = 'loris-tag';
              tag.textContent = label;
              el.appendChild(tag);
            });
          } else {
            el.className = column.type === 'id' ? 'rt-mono' : '';
            el.textContent = text;
          }
        }),
      }));
      const header = probe((el) => {
        el.style.fontWeight = '500';
        el.style.fontSize = 'var(--font-size-sm)';
        el.textContent = column.label;
      });
      return {column, limit, values, header};
    });

    const added = Array.from(probes.children);
    container.appendChild(probes);
    fits.forEach(({column, limit, values, header}) => {
      const content = Math.max(0, ...values.map(
        ({el, extra}) => el.getBoundingClientRect().width + extra
      )) + (column.link ? LINK_EXTRA : 0)
        + (column.name === menuBeside ? MENU_EXTRA : 0);
      widths[column.name] = Math.ceil(Math.max(
        MIN_WIDTH,
        header.getBoundingClientRect().width + HEADER_EXTRA,
        Math.min(limit, content + CELL_PADDING)
      ));
      if (content + CELL_PADDING > limit) {
        clipped.add(column.name);
      }
    });
    added.forEach((el) => el.remove());
    return {widths, clipped};
  }, [records, names, container, menuBeside]);
}
