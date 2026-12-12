import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {ColumnBars} from './columnBars';

/**
 * A small bar chart of a column's values, shown under its name. Clicking a
 * bar filters the column to the values it counts, and clicking it again
 * clears the filter. While the table is filtered, the dark part of each bar
 * is the records still shown.
 *
 * The bars are left out of the tab order, since the Filters panel sets the
 * same filters from the keyboard.
 *
 * @param props - React props
 * @param props.label - the column's label
 * @param props.chart - the column's bars
 * @param props.all - the count of every record under each bar
 * @param props.shown - the records shown
 * @param props.shown.counts - the count under each bar
 * @param props.shown.filled - how many have a value
 * @param props.rows - how many records are shown
 * @param props.filtered - whether any record is filtered out
 * @param props.value - the column's filter
 * @param props.onFilter - called with the column's new filter, or null to
 *                         clear it
 */
function ColumnChart(props: {
  label: string,
  chart: ColumnBars,
  all: number[],
  shown: {counts: number[], filled: number},
  rows: number,
  filtered: boolean,
  value?: any,
  onFilter: (value: any) => void,
}) {
  const {t} = useTranslation(['loris']);
  const [pointed, setPointed] = useState<number | null>(null);
  const {chart, all, filtered} = props;
  const {counts, filled} = props.shown;
  const highest = Math.max(1, ...all);
  const chosen = props.value === undefined ? -1 : chart.bars.findIndex(
    (bar) => JSON.stringify(bar.filter) === JSON.stringify(props.value)
  );

  /**
   * What a bar counts, in words
   *
   * @param i - the bar's position
   */
  const describe = (i: number): string => filtered
    ? t('{{label}}: {{count}} of {{total}}', {
      label: chart.bars[i].label, count: counts[i], total: all[i],
    })
    : t('{{label}}: {{count}}', {label: chart.bars[i].label, count: all[i]});

  let caption = '';
  if (pointed !== null && chart.bars[pointed]) {
    caption = describe(pointed);
  } else if (filled === 0) {
    caption = t('No values');
  } else if (chosen !== -1) {
    caption = chart.bars[chosen].label;
  } else if (chart.kind === 'options') {
    const most = counts.indexOf(Math.max(...counts));
    caption = t('{{percent}}% {{label}}', {
      percent: Math.round(counts[most] / filled * 100),
      label: chart.bars[most].label,
    });
  } else if (chart.ends) {
    caption = chart.ends[0] === chart.ends[1] ? chart.ends[0]
      : t('{{min}} to {{max}}', {min: chart.ends[0], max: chart.ends[1]});
  }

  return (
    <div
      className={'rt-chart' + (pointed === null ? '' : ' rt-chart-pointed')}
      onMouseLeave={() => setPointed(null)}
    >
      <div className="rt-bars">
        {chart.bars.map((bar, i) => (
          <button
            key={bar.label}
            type="button"
            className="rt-bar"
            tabIndex={-1}
            disabled={all[i] === 0}
            aria-label={props.label + ', ' + describe(i)}
            aria-pressed={chosen === i}
            onMouseEnter={() => setPointed(i)}
            onClick={() => props.onFilter(chosen === i ? null : bar.filter)}
          >
            <span style={{height: all[i] / highest * 100 + '%'}} />
            <span
              className="rt-bar-shown"
              style={{
                height: (filtered ? counts[i] / highest * 100 : 0) + '%',
              }}
            />
          </button>
        ))}
      </div>
      <span
        className="rt-chart-caption"
        title={caption + '\n'
          + t('{{count}} of {{total}} rows have a value', {
            count: filled, total: props.rows,
          })}
      >
        {caption}
      </span>
    </div>
  );
}

export default ColumnChart;
