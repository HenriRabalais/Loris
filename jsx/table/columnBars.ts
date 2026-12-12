import {filterValueOf} from './tableState';
import type {Column} from './RecordTable';

// The most bars a chart has
const MAX_BARS = 12;
// How many months a bar of a date chart can cover: up to a century
const MONTH_STEPS = [1, 3, 12, 24, 60, 120, 240, 600, 1200];

type Bar = {
  label: string,
  // The filter value that keeps the records the bar counts
  filter: any,
};

export type ColumnBars = {
  // Whether the bars are separate values or parts of a range
  kind: 'options' | 'range',
  bars: Bar[],
  // The lowest and highest values, for a range
  ends?: [string, string],
  // Finds the bar that counts a value, or -1
  barOf: (value: unknown) => number,
};

// The chart of a column with no values
const NO_BARS: ColumnBars = {
  kind: 'range',
  bars: [],
  /**
   * Finds no bar
   */
  barOf: () => -1,
};

/**
 * Whether a column's values can be charted: a set of options, numbers or
 * dates
 *
 * @param column - the column
 */
export function isCharted<R>(column: Column<R>): boolean {
  return ['select', 'multiselect', 'number-range', 'date-range']
    .includes(column.filter?.type || '');
}

/**
 * A record's values in a column, one by one and without the empty ones
 *
 * @param column - the column
 * @param record - the record
 */
function valuesOf<R>(column: Column<R>, record: R): unknown[] {
  const value = filterValueOf(column, record);
  let values = [value];
  if (Array.isArray(value)) {
    values = value;
  } else if (column.filter?.type === 'multiselect' && value !== null
    && value !== undefined) {
    values = String(value).split(',');
  }
  return values.filter((v) => v !== null && v !== undefined && v !== '');
}

/**
 * The bars for a set of options, in the options' order. With too many
 * options, only those found in the records have a bar.
 *
 * @param options - the options' labels, by value
 * @param values - the column's values
 * @param multiple - whether the column's filter takes several options
 */
function optionBars(
  options: {[value: string]: string},
  values: unknown[],
  multiple: boolean,
): ColumnBars | null {
  const found = new Map<string, string>();
  values.forEach((v) => found.set(String(v).toLowerCase(), String(v)));
  const known = new Map<string, string>();
  Object.keys(options).forEach((v) => known.set(v.toLowerCase(), v));
  let keys = [...new Set([...known.keys(), ...found.keys()])];
  if (keys.length > MAX_BARS) {
    keys = keys.filter((key) => found.has(key));
  }
  if (keys.length > MAX_BARS) {
    return null;
  }
  const positions = new Map(keys.map((key, i) => [key, i]));
  return {
    kind: 'options',
    bars: keys.map((key) => {
      const value = known.get(key) ?? found.get(key) ?? key;
      return {
        label: options[value] ?? value,
        filter: multiple ? [value] : value,
      };
    }),
    /**
     * Finds the bar that counts an option
     *
     * @param value - the value
     */
    barOf: (value) => positions.get(String(value).toLowerCase()) ?? -1,
  };
}

/**
 * The smallest round step that splits a range into few enough bars
 *
 * @param min - the lowest value
 * @param max - the highest value
 * @param whole - whether every value is a whole number
 */
function roundStep(min: number, max: number, whole: boolean): number {
  let power = whole ? 1
    : Math.pow(10, Math.floor(Math.log10((max - min) / MAX_BARS || 1)));
  for (;;) {
    for (const digit of [1, 2, 5]) {
      const step = digit * power;
      if (Math.floor(max / step) - Math.floor(min / step) < MAX_BARS) {
        return step;
      }
    }
    power *= 10;
  }
}

/**
 * The bars for numbers, each covering the same round step
 *
 * @param values - the column's values
 */
function numberBars(values: unknown[]): ColumnBars {
  const numbers = values.map((v) => Number.parseFloat(String(v)))
    .filter(Number.isFinite);
  if (numbers.length === 0) {
    return NO_BARS;
  }
  const min = numbers.reduce((a, b) => Math.min(a, b));
  const max = numbers.reduce((a, b) => Math.max(a, b));
  const whole = numbers.every(Number.isInteger);
  const step = roundStep(min, max, whole);
  const first = Math.floor(min / step);
  const count = Math.floor(max / step) - first + 1;
  // The filter includes both its ends, so each bar's are values it counts
  const ends: [number, number][] = Array.from(
    {length: count}, () => [Infinity, -Infinity]
  );
  numbers.forEach((n) => {
    const bar = ends[Math.floor(n / step) - first];
    bar[0] = Math.min(bar[0], n);
    bar[1] = Math.max(bar[1], n);
  });
  // A bar without values is named by the whole part of the range it covers
  ends.forEach((bar, i) => {
    if (bar[0] > bar[1]) {
      bar[0] = Number(((first + i) * step).toPrecision(12));
      bar[1] = Number(
        ((first + i + 1) * step - (whole ? 1 : 0)).toPrecision(12)
      );
    }
  });
  return {
    kind: 'range',
    bars: ends.map(([low, high]) => ({
      label: low >= high ? String(low) : `${low}–${high}`,
      filter: {min: String(low), max: String(high)},
    })),
    ends: [String(min), String(max)],
    /**
     * Finds the bar that counts a number
     *
     * @param value - the value
     */
    barOf: (value) => {
      const n = Number.parseFloat(String(value));
      return Number.isFinite(n) ? Math.floor(n / step) - first : -1;
    },
  };
}

/**
 * The bars for dates, each covering the same number of months
 *
 * @param values - the column's values, as YYYY-MM-DD
 */
function dateBars(values: unknown[]): ColumnBars | null {
  /**
   * Counts the months from year 0 to a date
   *
   * @param value - the date
   */
  const monthOf = (value: unknown): number => {
    const parts = /^(\d{4})-(\d{2})/.exec(String(value));
    return parts ? Number(parts[1]) * 12 + Number(parts[2]) - 1 : NaN;
  };
  const months = values.map(monthOf).filter(Number.isFinite);
  if (months.length === 0) {
    return NO_BARS;
  }
  const min = months.reduce((a, b) => Math.min(a, b));
  const max = months.reduce((a, b) => Math.max(a, b));
  const step = MONTH_STEPS.find(
    (s) => Math.floor(max / s) - Math.floor(min / s) < MAX_BARS
  );
  if (!step) {
    return null;
  }
  const first = Math.floor(min / step);
  /**
   * Writes a month in the user's language, or its year alone when the bars
   * cover whole years
   *
   * @param month - the months from year 0
   */
  const write = (month: number): string => step >= 12
    ? String(Math.floor(month / 12))
    : new Intl.DateTimeFormat(undefined, {
      year: 'numeric', month: 'short', timeZone: 'UTC',
    }).format(new Date(Date.UTC(Math.floor(month / 12), month % 12)));
  /**
   * Writes a day of a month as YYYY-MM-DD
   *
   * @param month - the months from year 0
   * @param day - the day, where 0 is the last day of the month before
   */
  const dayOf = (month: number, day: number): string => new Date(
    Date.UTC(Math.floor(month / 12), month % 12, day)
  ).toISOString().substring(0, 10);
  const count = Math.floor(max / step) - first + 1;
  return {
    kind: 'range',
    bars: Array.from({length: count}, (_, i) => {
      const start = (first + i) * step;
      const from = write(start);
      const to = write(start + step - 1);
      return {
        label: from === to ? from : `${from} – ${to}`,
        filter: {min: dayOf(start, 1), max: dayOf(start + step, 0)},
      };
    }),
    ends: [write(min), write(max)],
    /**
     * Finds the bar that counts a date
     *
     * @param value - the value
     */
    barOf: (value) => {
      const month = monthOf(value);
      return Number.isFinite(month) ? Math.floor(month / step) - first : -1;
    },
  };
}

/**
 * Works out the bars of a column's chart from every record in the table, so
 * the bars stay in place while the records are filtered
 *
 * @param column - the column
 * @param records - the records
 * @returns the bars, or null when the values are too many to chart
 */
export function columnBars<R>(
  column: Column<R>,
  records: R[],
): ColumnBars | null {
  const values = records.flatMap((record) => valuesOf(column, record));
  switch (column.filter?.type) {
  case 'number-range':
    return numberBars(values);
  case 'date-range':
    return dateBars(values);
  default:
    return optionBars(
      column.filter?.options || {}, values,
      column.filter?.type === 'multiselect'
    );
  }
}

/**
 * Counts the records under each bar. A record with several values counts
 * once under each bar it has a value in.
 *
 * @param column - the column
 * @param chart - the column's bars
 * @param records - the records to count
 * @returns the count for each bar, and how many records have a value
 */
export function countBars<R>(
  column: Column<R>,
  chart: ColumnBars,
  records: R[],
): {counts: number[], filled: number} {
  const counts = chart.bars.map(() => 0);
  let filled = 0;
  records.forEach((record) => {
    const bars = new Set(valuesOf(column, record).map(chart.barOf));
    bars.delete(-1);
    bars.forEach((bar) => counts[bar]++);
    filled += bars.size > 0 ? 1 : 0;
  });
  return {counts, filled};
}
