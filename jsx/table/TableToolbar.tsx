import React, {useState, useRef, useEffect, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import Button from 'jsx/Button';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import Toggle from 'jsx/Toggle';
import Tooltip from 'jsx/Tooltip';
import {Icon} from './icons';
import ViewTabs from './ViewTabs';
import {useTabStrips} from './useTabStrips';
import type {Column, TableAction} from './RecordTable';
import type {TableState} from './useTableState';

// Whether the columns' charts show, and what turns them on or off. It is
// disabled for a table too large to chart.
type ChartsSetting = {
  on: boolean,
  disabled: boolean,
  onChange: (on: boolean) => void,
};

/**
 * The menu that shows, hides and finds the table's columns
 *
 * @param props - React props
 * @param props.state - the table's state
 * @param props.iconOnly - shows the icon alone
 * @param props.charts - the switch for the columns' charts, when the table
 *                       has them
 */
export function ColumnsMenu<R>(props: {
  state: TableState<R>,
  iconOnly?: boolean,
  charts?: ChartsSetting,
}) {
  const {t} = useTranslation(['loris']);
  const {orderedColumns, visibleColumns, setHidden, lead} = props.state;
  const {charts} = props;
  // The record's identifier is always shown, so it isn't listed.
  const listed = orderedColumns.filter((c) => c.name !== lead);
  const options: {[name: string]: string} = {};
  listed.forEach((c) => options[c.name] = c.label);
  // Columns under a band are listed under its name, as the table shows them
  const groups: {label: string, options: string[]}[] = [];
  listed.forEach((c) => {
    if (!c.group) {
      return;
    }
    const group = groups.find((g) => g.label === c.group);
    if (group) {
      group.options.push(c.name);
    } else {
      groups.push({label: c.group, options: [c.name]});
    }
  });
  return (
    <Select
      appearance="button"
      icon={<Icon name="columns" />}
      iconOnly={props.iconOnly}
      label={t('Columns')}
      options={options}
      groups={groups.length > 0 ? groups : undefined}
      value={visibleColumns.map((c) => c.name).filter((n) => n !== lead)}
      display="label"
      searchPlaceholder={t('Find a column…')}
      onChange={(values) => setHidden(
        listed.map((c) => c.name).filter((n) => !values.includes(n))
      )}
      footer={charts && <Toggle
        name="columncharts"
        checked={charts.on}
        disabled={charts.disabled}
        onChange={charts.onChange}
        label={t('Column charts')}
      />}
    />
  );
}

/**
 * The bar above a table: its name and views, search, how the rows are shown
 * and the table's own actions.
 *
 * @param props - React props
 * @param props.title - the table's name
 * @param props.sections - the page's tables, named beside the title to switch
 *                         between
 * @param props.section - the table shown
 * @param props.onSectionChange - called with the table chosen
 * @param props.controls - the module's own controls
 * @param props.viewTabs - whether the saved views show as tabs
 * @param props.tabs - the module's own tabs, shown after the saved views
 * @param props.columns - the table's columns
 * @param props.actions - the table's own actions
 * @param props.onAction - opens the form of an action that has one
 * @param props.captureFind - whether Ctrl or Cmd and F opens Search
 * @param props.bare - whether the bar leaves out search and the display
 *                     controls, for a page with no table yet
 * @param props.charts - the switch for the columns' charts, when the table
 *                       has them
 * @param props.filters - the Filters button, first of the display controls
 * @param props.selection - the selection and what can be done to it, shown
 *                          in place of the controls while rows are selected
 * @param props.state - the table's state
 */
function TableToolbar<R>(props: {
  title: string,
  sections?: {[value: string]: string},
  section?: string,
  onSectionChange?: (section: string) => void,
  controls?: ReactNode,
  viewTabs?: boolean,
  tabs?: ReactNode,
  columns: Column<R>[],
  actions: TableAction[],
  onAction: (name: string) => void,
  captureFind?: boolean,
  bare?: boolean,
  charts?: ChartsSetting,
  filters?: ReactNode,
  selection?: ReactNode,
  state: TableState<R>,
}) {
  const {t} = useTranslation(['loris']);
  const {title, columns, state} = props;
  const {keyword, setKeyword, groupBy, setGroupBy} = state;
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchClosing, setSearchClosing] = useState(false);

  /**
   * Shrinks the empty search field back into its button, then closes it
   */
  const closeSearch = () => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setSearchOpen(false);
    } else {
      setSearchClosing(true);
    }
  };
  const searchRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  useTabStrips(headingRef);

  useEffect(() => {
    if (searchOpen) {
      searchRef.current?.querySelector('input')?.focus();
    }
  }, [searchOpen]);

  // Only drawn rows are on the page, so the browser's find can't reach the
  // rest. Find goes to Search first; pressed again there, it reaches the
  // browser. While a selection holds the toolbar, Find is the browser's.
  const selecting = !!props.selection;
  useEffect(() => {
    if (!props.captureFind || selecting) {
      return;
    }
    const apple = /Mac|iPhone|iPad/.test(navigator.platform);
    /**
     * Sends Find (Cmd+F on Apple, Ctrl+F elsewhere) to Search, unless
     * Search has focus
     *
     * @param e - the key pressed
     */
    const onKey = (e: KeyboardEvent) => {
      if (!(apple ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey
        || e.key.toLowerCase() !== 'f') {
        return;
      }
      const input = searchRef.current?.querySelector('input');
      if (input && document.activeElement === input) {
        return;
      }
      e.preventDefault();
      if (input) {
        input.focus();
      } else {
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [props.captureFind, selecting]);

  const groupOptions: {[value: string]: string} = {'': t('None')};
  columns.filter((c) => c.groupable).forEach((c) => {
    if (c.type === 'date') {
      groupOptions[`${c.name}:day`] = `${c.label} (${t('day')})`;
      groupOptions[`${c.name}:month`] = `${c.label} (${t('month')})`;
      groupOptions[`${c.name}:year`] = `${c.label} (${t('year')})`;
    } else {
      groupOptions[c.name] = c.label;
    }
  });

  /**
   * Renders a table action as a button
   *
   * @param action - the action
   */
  const actionButton = (action: TableAction) => {
    let display: 'primary' | 'secondary' | 'quiet' = 'secondary';
    if (action.primary) {
      display = 'primary';
    } else if (action.quiet) {
      display = 'quiet';
    }
    let label: ReactNode = action.label;
    if (action.iconOnly) {
      label = null;
    } else if (action.quiet) {
      label = <span className="rt-label" aria-hidden="true">
        {action.label}
      </span>;
    }
    return (
      <span key={action.name} className={`action-${action.name}`}>
        <Tooltip content={action.iconOnly ? action.label : ''}>
          <Button
            display={display}
            aria-label={action.quiet || action.iconOnly
              ? action.label : undefined}
            onClick={() => action.renderForm
              ? props.onAction(action.name)
              : action.onClick?.()}
          >
            {action.icon && <Icon name={action.icon} />}
            {label}
            {!!action.count && (
              <span className="rt-badge">{action.count}</span>
            )}
          </Button>
        </Tooltip>
      </span>
    );
  };
  const titleActions = props.actions.filter((a) => a.place === 'title');
  const startActions = props.actions.filter((a) => a.place === 'start');
  const endActions = props.actions.filter((a) => a.place === undefined);
  const actionButtons = endActions.length > 0 && (
    <div className="rt-actions">
      {endActions.map(actionButton)}
    </div>
  );

  const sections = props.sections;
  const current = props.section || Object.keys(sections || {})[0];
  return (
    <>
      <div className="rt-titlebar">
        {sections && props.onSectionChange ? (
          <div
            className="rt-sections"
            role="tablist"
            aria-label={t('Tables')}
          >
            {Object.entries(sections).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={value === current}
                className={'rt-section'
                  + (value === current ? ' rt-section-on' : '')}
                onClick={() => props.onSectionChange?.(value)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <h2 className="rt-title">{title}</h2>
        )}
        {titleActions.length > 0 && (
          <div className="rt-title-actions">
            {titleActions.map(actionButton)}
          </div>
        )}
      </div>
      <div className="rt-toolbar">
        {startActions.length > 0 && (
          <div className="rt-start-actions">
            {startActions.map(actionButton)}
          </div>
        )}
        <div className="rt-heading" ref={headingRef}>
          {props.viewTabs !== false && <ViewTabs state={state} />}
          {props.tabs}
        </div>
        {!props.bare && (props.selection || <>
          {searchOpen || keyword ? (
            <div
              className={'rt-search'
              + (searchClosing ? ' rt-search-closing' : '')}
              ref={searchRef}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setKeyword('');
                  closeSearch();
                }
              }}
              onTransitionEnd={(e) => {
                if (searchClosing && e.propertyName === 'flex-basis') {
                  setSearchClosing(false);
                  setSearchOpen(false);
                }
              }}
            >
              <Textbox
                search
                value={keyword}
                placeholder={t('Search…')}
                clearLabel={t('Clear search')}
                onBlur={() => keyword === '' && closeSearch()}
                onChange={setKeyword}
              />
            </div>
          ) : (
            <span className="rt-search-closed">
              <Button
                display="quiet"
                aria-label={t('Search')}
                onClick={() => setSearchOpen(true)}
              >
                <Icon name="search" />
                <span className="rt-label" aria-hidden="true">
                  {t('Search')}
                </span>
              </Button>
            </span>
          )}
          <div
            className="rt-toolbar-group"
            role="group"
            aria-label={t('Display')}
          >
            {props.filters}
            {props.controls}
            <span className="rt-value-menu">
              <Select
                appearance="button"
                icon={<Icon name="group" />}
                label={t('Group by')}
                multiple={false}
                options={groupOptions}
                value={[groupBy]}
                onChange={(values) => setGroupBy(values[0] || '')}
              />
            </span>
            <ColumnsMenu state={state} charts={props.charts} />
          </div>
          {actionButtons && (
            <div
              className="rt-toolbar-group"
              role="group"
              aria-label={t('Actions')}
            >
              {actionButtons}
            </div>
          )}
        </>)}
      </div>
    </>
  );
}

export default TableToolbar;
