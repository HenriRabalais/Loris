import React, {ReactNode, useState} from 'react';
import {useTranslation} from 'react-i18next';
import Button from 'jsx/Button';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import DateRange from 'jsx/DateRange';
import Toggle from 'jsx/Toggle';
import Tooltip from 'jsx/Tooltip';
import {Icon, IconName} from './icons';
import type {Column, ColumnFilter, RecordLayout} from './RecordTable';
import type {TableState} from './useTableState';

/**
 * The filters for a table's side panel: one control per filterable column,
 * each filling the panel's width. With a record layout, the filters fall into
 * the same cards as the record's fields, under the same headings, so a
 * filter sits where its field shows on the record.
 *
 * @param props - React props
 * @param props.name - the table's name
 * @param props.columns - the table's columns
 * @param props.state - the table's state
 * @param props.layout - the table's record layout
 * @param props.note - a line above the filters saying what they do
 */
function FilterDrawer<R>(props: {
  name: string,
  columns: Column<R>[],
  state: TableState<R>,
  layout?: RecordLayout,
  note?: string,
}) {
  const {t} = useTranslation(['loris']);
  const {name, columns} = props;
  const {filters, setFilter, setFilters, countOptions} = props.state;
  // The headings of the groups folded away
  const [folded, setFolded] = useState<Set<string>>(new Set());

  /**
   * Shows or folds a group of filters
   *
   * @param label - the group's heading
   */
  const toggleGroup = (label: string) => setFolded((was) => {
    const now = new Set(was);
    if (now.has(label)) {
      now.delete(label);
    } else {
      now.add(label);
    }
    return now;
  });

  /**
   * Clears the filters of some columns
   *
   * @param names - the columns' names
   */
  const clearFilters = (names: string[]) => setFilters(Object.fromEntries(
    Object.entries(filters).filter(([key]) => !names.includes(key))
  ));

  /**
   * Counts what each option of a column's filter would leave, for its menu
   *
   * @param column - the filtered column
   */
  const optionCounts = (column: Column<R>) => () => {
    const counts = countOptions(column);
    return Object.fromEntries(Object.keys(column.filter?.options || {})
      .map((option) => [option, counts.get(option.toLowerCase()) || 0]));
  };

  /**
   * Renders the control that edits a column's filter
   *
   * @param column - the filtered column
   */
  const filterControl = (column: Column<R>): ReactNode => {
    const filter = column.filter as ColumnFilter;
    const value = filters[column.name]?.value;
    switch (filter.type) {
    case 'multiselect':
      return <Select
        name={column.name}
        label={column.label}
        clearable
        clearLabel={t('Clear {{label}}', {label: column.label})}
        options={filter.options || {}}
        value={Array.isArray(value) ? value : []}
        display={column.tag ? 'tags' : 'names'}
        maxVisible={1}
        counts={optionCounts(column)}
        onChange={(values) => setFilter(column, values)}
      />;
    case 'select':
      return <Select
        name={column.name}
        label={column.label}
        multiple={false}
        clearable
        clearLabel={t('Clear {{label}}', {label: column.label})}
        options={filter.options || {}}
        value={value ? [value] : []}
        counts={optionCounts(column)}
        onChange={(values) => setFilter(column, values[0] || '')}
      />;
    case 'date-range':
      return <DateRange
        name={column.name}
        label={column.label}
        clearable
        value={value || {}}
        placeholder={t('Any date')}
        clearLabel={t('Clear {{label}}', {label: column.label})}
        resetLabel={t('Clear')}
        onChange={(range) => setFilter(column, range)}
      />;
    case 'number-range': {
      const range = value || {};
      return <fieldset className="rt-number-range">
        <legend>{column.label}</legend>
        <Textbox
          name={`${column.name}_min`}
          label={t('At least')}
          clearable
          clearLabel={t('Clear')}
          value={range.min || ''}
          onChange={(min) => setFilter(column, {...range, min})}
        />
        <Textbox
          name={`${column.name}_max`}
          label={t('At most')}
          clearable
          clearLabel={t('Clear')}
          value={range.max || ''}
          onChange={(max) => setFilter(column, {...range, max})}
        />
      </fieldset>;
    }
    case 'checkbox':
      return <Toggle
        display="checkbox"
        name={`${name}_filter_${column.name}`}
        label={column.label}
        checked={value === true}
        onChange={(checked) => setFilter(column, checked ? true : '')}
      />;
    default:
      return <Textbox
        name={column.name}
        label={column.label}
        clearable
        clearLabel={t('Clear {{label}}', {label: column.label})}
        value={value || ''}
        onChange={(text) => setFilter(column, text)}
      />;
    }
  };

  const filterColumns = columns.filter((c) => c.filter);
  if (filterColumns.length === 0) {
    return null;
  }

  // The record's overview comes first, under the heading of the section that
  // joins it, then each other section; filters the layout leaves out follow
  // in a last card.
  const layout = props.layout;
  const groups: {label?: string, icon?: IconName, names: string[]}[] = [];
  if (layout) {
    const joined = (layout.sections || []).find((s) => s.withOverview);
    groups.push({
      label: joined?.label,
      icon: joined?.icon,
      names: [
        layout.title || '',
        ...(layout.facts || []),
        ...(layout.key || []).map((k) => typeof k === 'string' ? k : k.name),
        ...(joined?.fields || []),
      ],
    });
    for (const section of layout.sections || []) {
      if (section === joined) {
        continue;
      }
      groups.push({
        label: section.label,
        icon: section.icon,
        names: [
          section.steps || '', section.count || '', ...section.fields,
        ],
      });
    }
  }
  const grouped = new Set(groups.flatMap((g) => g.names));
  groups.push({
    label: groups.length > 0 ? t('More filters') : undefined,
    names: filterColumns.map((c) => c.name).filter((n) => !grouped.has(n)),
  });

  return (
    <div className="rt-panel-cards">
      {props.note && <p className="rt-panel-note">{props.note}</p>}
      {groups.map((group, i) => {
        // In the layout's order, as the record shows them.
        const shown = group.names
          .map((n) => filterColumns.find((column) => column.name === n))
          .filter((column): column is Column<R> => !!column);
        if (shown.length === 0) {
          return null;
        }
        const label = group.label;
        const open = !label || !folded.has(label);
        const set = shown.filter((column) => filters[column.name])
          .map((column) => column.name);
        return (
          <section key={i} className="rt-panel-card">
            {label && (
              <div className="rt-record-card-head rt-panel-card-head">
                {group.icon && <Icon name={group.icon} />}
                <h4 className="rt-panel-card-title">{label}</h4>
                {set.length > 0 && (
                  <Tooltip content={t('Clear')}>
                    <Button
                      display="quiet"
                      aria-label={t('Clear {{label}}', {label})}
                      onClick={() => clearFilters(set)}
                    >
                      <Icon name="reset" />
                    </Button>
                  </Tooltip>
                )}
                <Button
                  display="quiet"
                  aria-label={open
                    ? t('Hide {{label}}', {label})
                    : t('Show {{label}}', {label})}
                  aria-expanded={open}
                  onClick={() => toggleGroup(label)}
                >
                  <Icon name={open ? 'chevronUp' : 'chevronDown'} />
                </Button>
              </div>
            )}
            {open && <div className="rt-filter-fields">
              {shown.map((column) => (
                <div
                  key={column.name}
                  className={'rt-filter-field'
                    + (filters[column.name] ? ' rt-filter-field-set' : '')}
                >
                  {filterControl(column)}
                </div>
              ))}
            </div>}
          </section>
        );
      })}
    </div>
  );
}

/**
 * The toolbar's Filters button, which shows or folds the filters and counts
 * the ones set
 *
 * @param props - React props
 * @param props.state - the table's state
 * @param props.open - whether the filters are shown
 * @param props.onToggle - shows or folds the filters
 */
export function FiltersButton<R>(props: {
  state: TableState<R>,
  open: boolean,
  onToggle: () => void,
}) {
  const {t} = useTranslation(['loris']);
  const {filters, byName} = props.state;
  const activeCount = Object.keys(filters).filter((k) => byName[k]).length;
  const label = props.open ? t('Hide filters') : t('Show filters');
  return (
    <Button
      display="quiet"
      aria-label={label}
      aria-expanded={props.open}
      onClick={props.onToggle}
    >
      <Icon name="filter" />
      <span className="rt-label" aria-hidden="true">{t('Filters')}</span>
      {activeCount > 0 && <span className="rt-badge">{activeCount}</span>}
    </Button>
  );
}

export default FilterDrawer;
