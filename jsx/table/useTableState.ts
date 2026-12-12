import {useState, useMemo, useEffect, useCallback} from 'react';
import {matchesFilter, Filters} from './filterMatch';
import {
  displayOf, compareValues, isEmptyFilter, filtersFromURL, filtersToURL,
  loadViews, storeViews, columnBlocks, filterValueOf,
} from './tableState';
import type {
  Column, SortKey, ViewState, SavedView, PresetView,
} from './RecordTable';

declare const loris: {BaseURL: string};

// How long Search waits after the last key before the rows follow, in ms
const SEARCH_PAUSE = 300;

type Group = {key: string, label: string, count: number};

export type Row<R> =
  | {kind: 'group', key: string}
  | {kind: 'record', record: R, index: number};

/**
 * The state behind a RecordTable: filters, search, sorting, grouping,
 * columns, selection and views, with the records and rows they produce.
 *
 * @param props - the table's props
 * @param props.name - the table's name, which keys its saved views
 * @param props.records - the records shown
 * @param props.columns - the table's columns
 * @param props.recordKey - gives a record's unique key
 * @param props.views - views the module defines
 * @param props.defaultSort - the sort before any is chosen
 * @param props.urlPrefix - starts the filters' URL keys, when set
 * @param props.onFiltersChange - called with the new filters
 * @param props.onColumnMove - given when the module keeps the columns' order
 * @param props.csv - the CSV file name, or false for none
 * @param t - the translation function
 */
export function useTableState<R>(
  props: {
    name: string,
    records: R[],
    columns: Column<R>[],
    recordKey: (record: R) => string | number,
    views?: PresetView[],
    defaultSort?: SortKey[],
    urlPrefix?: string,
    onFiltersChange?: (filters: Filters) => void,
    onColumnMove?: (order: string[]) => void,
    csv?: {filename: string} | false,
  },
  t: (key: string) => string,
) {
  const {name, records, columns, recordKey, csv = {filename: name}} = props;

  // The record's own identifier, the frozen column or else the first: always
  // the first column, always shown
  const lead = (columns.find((c) => c.sticky) || columns[0])?.name;

  const defaultState: ViewState = useMemo(() => ({
    filters: {},
    sort: props.defaultSort || [],
    hidden: columns.filter((c) => c.hidden).map((c) => c.name),
    order: [
      ...columns.filter((c) => c.name === lead),
      ...columnBlocks(columns.filter((c) => c.name !== lead)).flat(),
    ].map((c) => c.name),
    groupBy: '',
  }), [columns, lead, props.defaultSort]);

  const [filters, setFiltersState] = useState<Filters>(
    () => filtersFromURL(columns, props.urlPrefix || '')
  );
  const [keyword, setKeyword] = useState('');
  // The search the rows follow: the keyword once typing pauses, or at once
  // when it is cleared
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (keyword === '') {
      setQuery('');
      return;
    }
    const timer = setTimeout(() => setQuery(keyword), SEARCH_PAUSE);
    return () => clearTimeout(timer);
  }, [keyword]);
  const [sort, setSort] = useState<SortKey[]>(defaultState.sort);
  const [groupBy, setGroupBy] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<string[]>(defaultState.hidden);
  const [order, setOrder] = useState<string[]>(defaultState.order);
  // When the module keeps the columns' order, a new order from it replaces
  // the one the user left
  const given = defaultState.order.join('\n');
  const keepsOrder = !!props.onColumnMove;
  useEffect(() => {
    if (keepsOrder) {
      setOrder(defaultState.order);
    }
  }, [given, keepsOrder]);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [views, setViews] = useState<SavedView[]>(() => loadViews(name));
  const [activeView, setActiveView] = useState('');

  const byName = useMemo(() => {
    const map: {[name: string]: Column<R>} = {};
    columns.forEach((c) => map[c.name] = c);
    return map;
  }, [columns]);

  const blocks = columnBlocks([
    ...order.filter((n) => byName[n] && n !== lead).map((n) => byName[n]),
    ...columns.filter((c) => !order.includes(c.name) && c.name !== lead),
  ]);
  const orderedColumns = [...(lead ? [byName[lead]] : []), ...blocks.flat()];
  const visibleColumns = orderedColumns.filter(
    (c) => c.name === lead || !hidden.includes(c.name)
  );
  const visibleBlocks = columnBlocks(
    visibleColumns.filter((c) => c.name !== lead)
  );

  /**
   * Puts the columns after the first in a new order
   *
   * @param next - the columns, in their new order
   * @returns every column's name, in the new order
   */
  const reorder = (next: Column<R>[]): string[] => {
    const names = [lead, ...next.map((c) => c.name)];
    setOrder(names);
    return names;
  };

  /**
   * Moves a column to the place of another in its group
   *
   * @param from - the column moved
   * @param to - the column whose place it takes
   * @param after - whether it goes just after that column rather than just
   *                before it; by default it takes that column's place
   * @returns the columns' names in their new order, or nothing if none moved
   */
  const moveColumn = (
    from: string,
    to: string,
    after?: boolean,
  ): string[] | undefined => {
    const block = blocks.find((b) => b.includes(byName[from]));
    if (from === to || !block?.includes(byName[to])) {
      return undefined;
    }
    const rightward = block.indexOf(byName[from]) < block.indexOf(byName[to]);
    const moved = block.filter((c) => c.name !== from);
    moved.splice(
      moved.indexOf(byName[to]) + ((after ?? rightward) ? 1 : 0),
      0,
      byName[from],
    );
    return reorder(blocks.flatMap((b) => b === block ? moved : b));
  };

  /**
   * Moves a column's whole group to another's place. A column with no group
   * moves by itself.
   *
   * @param from - a column of the group moved
   * @param to - a column of the group whose place it takes
   * @param after - whether it goes just after that group rather than just
   *                before it; by default it takes that group's place
   * @returns the columns' names in their new order, or nothing if none moved
   */
  const moveGroup = (
    from: string,
    to: string,
    after?: boolean,
  ): string[] | undefined => {
    const block = blocks.find((b) => b.includes(byName[from]));
    const target = blocks.find((b) => b.includes(byName[to]));
    if (!block || !target || block === target) {
      return undefined;
    }
    const rightward = blocks.indexOf(block) < blocks.indexOf(target);
    const moved = blocks.filter((b) => b !== block);
    moved.splice(
      moved.indexOf(target) + ((after ?? rightward) ? 1 : 0), 0, block
    );
    return reorder(moved.flat());
  };

  /**
   * Moves a column's whole group one place among the visible groups
   *
   * @param columnName - a column of the group moved
   * @param by - -1 for left, 1 for right
   * @returns the columns' names in their new order, or nothing if none moved
   */
  const nudgeGroup = (columnName: string, by: number) => {
    const i = visibleBlocks.findIndex((b) => b.includes(byName[columnName]));
    const target = visibleBlocks[i + by];
    return i >= 0 && target ? moveGroup(columnName, target[0].name) : undefined;
  };

  /**
   * Moves a column one place among its group's visible columns. The only
   * visible column of a group takes the group with it.
   *
   * @param columnName - the column moved
   * @param by - -1 for left, 1 for right
   * @returns the columns' names in their new order, or nothing if none moved
   */
  const nudgeColumn = (columnName: string, by: number) => {
    const block = visibleBlocks.find((b) => b.includes(byName[columnName]));
    if (!block) {
      return undefined;
    }
    if (block.length === 1) {
      return nudgeGroup(columnName, by);
    }
    const target = block[block.indexOf(byName[columnName]) + by];
    return target ? moveColumn(columnName, target.name) : undefined;
  };

  const onFiltersChange = props.onFiltersChange;
  const setFilters = useCallback((next: Filters) => {
    setFiltersState(next);
    filtersToURL(
      next,
      columns.filter((c) => c.filter).map((c) => c.name),
      props.urlPrefix || ''
    );
    if (onFiltersChange) {
      onFiltersChange(next);
    }
  }, [columns, props.urlPrefix, onFiltersChange]);

  /**
   * Sets or clears the filter on one column
   *
   * @param column - the column filtered
   * @param value - the filter's new value
   */
  const setFilter = (column: Column<R>, value: any) => {
    const next = {...filters};
    if (isEmptyFilter(value)) {
      delete next[column.name];
    } else {
      next[column.name] = {
        value, exactMatch: column.filter?.type === 'select'
          || column.filter?.type === 'numeric',
      };
    }
    setFilters(next);
  };

  const currentState: ViewState = {
    filters,
    sort,
    hidden,
    order: orderedColumns.map((c) => c.name),
    groupBy,
  };

  /**
   * Puts the table in a view's state
   *
   * @param partial - the view's state, over the default
   * @param id - the view's id, empty for the default view
   */
  const applyView = (partial: Partial<ViewState>, id: string) => {
    const state = {...defaultState, ...partial};
    setFilters(state.filters);
    setSort(state.sort);
    setHidden(state.hidden);
    setOrder(state.order || defaultState.order);
    setGroupBy(state.groupBy);
    setSelected(new Set());
    setActiveView(id);
  };

  const presets = props.views || [];
  const activePreset = presets.find((v) => v.id === activeView);
  let activeState: ViewState = defaultState;
  if (activePreset) {
    activeState = {...defaultState, ...activePreset.state};
  } else if (activeView) {
    const saved = views.find((v) => v.id === activeView)?.state;
    if (saved) {
      activeState = {
        filters: saved.filters,
        sort: saved.sort,
        hidden: saved.hidden,
        order: saved.order || defaultState.order,
        groupBy: saved.groupBy,
      };
    }
  }
  const modified = JSON.stringify(activeState) !== JSON.stringify(currentState);

  /**
   * Saves the current state as a new view
   *
   * @param label - the view's name
   */
  const saveView = (label: string) => {
    const view = {id: String(Date.now()), name: label, state: currentState};
    const next = [...views, view];
    setViews(next);
    storeViews(name, next);
    setActiveView(view.id);
  };

  /**
   * Saves the current state into the active view
   */
  const updateView = () => {
    const next = views.map((v) => v.id === activeView
      ? {...v, state: currentState} : v);
    setViews(next);
    storeViews(name, next);
  };

  /**
   * Deletes a saved view
   *
   * @param id - the view's id
   */
  const deleteView = (id: string) => {
    const next = views.filter((v) => v.id !== id);
    setViews(next);
    storeViews(name, next);
    if (activeView === id) {
      applyView(defaultState, '');
    }
  };

  /**
   * Renames a saved view
   *
   * @param id - the view's id
   * @param label - its new name
   */
  const renameView = (id: string, label: string) => {
    const next = views.map((v) => v.id === id ? {...v, name: label} : v);
    setViews(next);
    storeViews(name, next);
  };

  /**
   * Checks a record against the search and the filters on some columns
   *
   * @param record - the record
   * @param active - the names of the columns whose filters apply
   * @param search - the search, lower case, or empty
   */
  const matches = (record: R, active: string[], search: string) => {
    for (const key of active) {
      const column = byName[key];
      if (!matchesFilter(
        filters[key], filterValueOf(column, record), column.filter?.type
      )) {
        return false;
      }
    }
    if (search === '') {
      return true;
    }
    return visibleColumns.some((column) => displayOf(
      column, column.value(record), record
    ).toLowerCase().includes(search));
  };

  // Only the columns with an active filter are read.
  const filtered = useMemo(() => {
    const active = Object.keys(filters).filter((key) => byName[key]);
    const search = query.trim().toLowerCase();
    if (active.length === 0 && search === '') {
      return records;
    }
    return records.filter((record) => matches(record, active, search));
  }, [records, filters, query, byName, hidden]);

  /**
   * Counts the records each value of a column would leave if it were
   * chosen in that column's filter. Every other filter and the search still
   * apply, so the counts answer what choosing a value would show.
   *
   * @param column - the column whose filter menu is open
   * @return the count for each value, keyed by the value in lower case
   */
  const countOptions = (column: Column<R>): Map<string, number> => {
    const others = Object.keys(filters)
      .filter((key) => byName[key] && key !== column.name);
    const search = query.trim().toLowerCase();
    const counts = new Map<string, number>();
    for (const record of records) {
      if (!matches(record, others, search)) {
        continue;
      }
      const value = filterValueOf(column, record);
      if (value === null || value === undefined) {
        continue;
      }
      const values = Array.isArray(value)
        ? value
        : column.filter?.type === 'multiselect'
          ? String(value).split(',')
          : [value];
      for (const key of new Set(values.map((v) => String(v).toLowerCase()))) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    return counts;
  };

  const groupOf = useCallback((record: R): {key: string, label: string} => {
    const [columnName, granularity] = groupBy.split(':');
    const column = byName[columnName];
    const value = column.value(record);
    if (column.type === 'date') {
      if (!value) {
        return {key: '', label: t('No date')};
      }
      const date = String(value);
      if (granularity === 'year') {
        return {key: date.substring(0, 4), label: date.substring(0, 4)};
      }
      if (granularity === 'day') {
        return {key: date.substring(0, 10), label: displayOf(
          column, value, record
        )};
      }
      const month = date.substring(0, 7);
      const label = new Intl.DateTimeFormat(undefined, {
        year: 'numeric', month: 'long', timeZone: 'UTC',
      }).format(new Date(month + '-01T00:00:00Z'));
      return {key: month, label};
    }
    const label = displayOf(column, value, record);
    return {key: label, label: label || t('None')};
  }, [groupBy, byName, t]);

  const sorted = useMemo(() => {
    const keys = sort.filter((s) => byName[s.name]);
    if (keys.length === 0 && groupBy === '') {
      return filtered;
    }
    const decorated = filtered.map((record, index) => ({
      record,
      index,
      group: groupBy ? groupOf(record).key : '',
      values: keys.map((s) => {
        const column = byName[s.name];
        const value = column.value(record);
        return column.type === 'number' || column.type === 'date'
          ? value : displayOf(column, value, record).toLowerCase();
      }),
    }));
    decorated.sort((a, b) => {
      if (a.group !== b.group) {
        return compareValues('text', a.group, b.group);
      }
      for (let i = 0; i < keys.length; i++) {
        const column = byName[keys[i].name];
        const result = compareValues(
          column.type || 'text', a.values[i], b.values[i], keys[i].ascending
        );
        if (result !== 0) {
          return result;
        }
      }
      return a.index - b.index;
    });
    return decorated.map((d) => d.record);
  }, [filtered, sort, groupBy, groupOf, byName]);

  const groups = useMemo(() => {
    const counts = new Map<string, Group>();
    if (groupBy) {
      sorted.forEach((record) => {
        const {key, label} = groupOf(record);
        const group = counts.get(key) || {key, label, count: 0};
        group.count++;
        counts.set(key, group);
      });
    }
    return counts;
  }, [sorted, groupBy, groupOf]);

  useEffect(() => {
    setCollapsed(new Set());
  }, [groupBy]);

  const shown = useMemo(() => groupBy && collapsed.size > 0
    ? sorted.filter((record) => !collapsed.has(groupOf(record).key))
    : sorted, [sorted, groupBy, collapsed, groupOf]);

  // Each group's header comes before its records. Collapsed groups have no
  // records shown, so their headers come last.
  const rows = useMemo(() => {
    const result: Row<R>[] = [];
    let current: string | null = null;
    shown.forEach((record, index) => {
      if (groupBy) {
        const {key} = groupOf(record);
        if (key !== current) {
          result.push({kind: 'group', key});
          current = key;
        }
      }
      result.push({kind: 'record', record, index});
    });
    if (groupBy) {
      Array.from(groups.keys())
        .filter((key) => collapsed.has(key))
        .forEach((key) => result.push({kind: 'group', key}));
    }
    return result;
  }, [shown, groupBy, groupOf, groups, collapsed]);

  /**
   * Sorts by a column. Shift adds it as a further sort key.
   *
   * @param columnName - the column clicked
   * @param add - whether to keep the existing sort keys
   */
  const sortBy = (columnName: string, add: boolean) => {
    setSort((prev) => {
      const existing = prev.find((s) => s.name === columnName);
      if (add) {
        if (!existing) {
          return [...prev, {name: columnName, ascending: true}];
        }
        if (existing.ascending) {
          return prev.map((s) => s.name === columnName
            ? {...s, ascending: false} : s);
        }
        return prev.filter((s) => s.name !== columnName);
      }
      if (existing && prev.length === 1) {
        return existing.ascending
          ? [{name: columnName, ascending: false}]
          : [];
      }
      return [{name: columnName, ascending: true}];
    });
  };

  const shownKeys = useMemo(() => shown.map(recordKey), [shown, recordKey]);
  const matchedKeys = useMemo(
    () => sorted.map(recordKey), [sorted, recordKey]
  );

  // A selection holds only rows the filters and search match: one that
  // hides a selected row takes it out of the selection. A folded group's
  // rows stay selected.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) {
        return prev;
      }
      const kept = new Set(matchedKeys.filter((key) => prev.has(key)));
      return kept.size === prev.size ? prev : kept;
    });
  }, [matchedKeys]);

  // In the order the rows are shown
  const selectedRecords = useMemo(
    () => sorted.filter((r) => selected.has(recordKey(r))),
    [sorted, selected, recordKey]
  );

  /**
   * Selects or unselects one record
   *
   * @param key - the record's key
   */
  const toggleRecord = (key: string | number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const {allSelected, partlySelected} = useMemo(() => {
    const count = shownKeys.filter((key) => selected.has(key)).length;
    return {
      allSelected: count > 0 && count === shownKeys.length,
      partlySelected: count > 0 && count < shownKeys.length,
    };
  }, [shownKeys, selected]);

  /**
   * Selects or unselects every record shown
   */
  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      shownKeys.forEach((key) => allSelected
        ? next.delete(key) : next.add(key));
      return next;
    });
  };

  /**
   * Saves records as a CSV of the visible columns
   *
   * @param rows - the records to save
   */
  const downloadCSV = (rows: R[]) => {
    const worker = new Worker(
      loris.BaseURL + '/js/workers/savecsv.js'
    );
    worker.addEventListener('message', (e) => {
      if (e.data.cmd === 'SaveCSV') {
        const link = document.createElement('a');
        link.download = `${csv ? csv.filename : name}-` +
          `${new Date().toISOString()}.csv`;
        link.type = 'text/csv';
        link.href = window.URL.createObjectURL(e.data.message);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    });
    worker.postMessage({
      cmd: 'SaveFile',
      data: rows.map((record) => visibleColumns.map(
        (column) => displayOf(column, column.value(record), record)
      )),
      // A grouped column's label only makes sense under its group
      headers: visibleColumns.map((column) => column.exportLabel
        ?? (column.group ? column.group + ': ' + column.label : column.label)),
    });
  };

  return {
    defaultState,
    filters,
    setFilters,
    setFilter,
    keyword,
    setKeyword,
    sort,
    sortBy,
    groupBy,
    setGroupBy,
    collapsed,
    setCollapsed,
    hidden,
    setHidden,
    byName,
    lead,
    orderedColumns,
    visibleColumns,
    visibleBlocks,
    moveColumn,
    moveGroup,
    nudgeColumn,
    nudgeGroup,
    views,
    activeView,
    presets,
    activePreset,
    modified,
    applyView,
    saveView,
    updateView,
    deleteView,
    renameView,
    filtered,
    countOptions,
    sorted,
    groups,
    groupOf,
    shown,
    rows,
    selected,
    setSelected,
    selectedRecords,
    toggleRecord,
    allSelected,
    partlySelected,
    toggleAll,
    downloadCSV,
  };
}

export type TableState<R> = ReturnType<typeof useTableState<R>>;
