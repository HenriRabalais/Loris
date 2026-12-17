import {useMemo, useState, useRef, useCallback, useEffect, ReactNode}
  from 'react';
import {useTranslation} from 'react-i18next';
import swal from 'sweetalert2';
import Button from 'jsx/Button';
import Textbox from 'jsx/Textbox';
import Icon from 'jsx/Icon';
import Tooltip from 'jsx/Tooltip';
import {useDismiss} from 'jsx/table/useDismiss';
import {TableAction} from 'jsx/table/RecordTable';
import ViewData, {
  ResultsTable, EnumDisplayTypes, inColumnOrder,
} from './viewdata';
import {APIQueryField, FlattenedQuery, FullDictionary} from './types';
import {queryParts, eachOnce} from './queriespanel';
import StartPage from './startpage';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import '../css/workspace.css';
import {QueryGroup} from './querydef';
import {queryComplete, conditionsIn} from './querypanel';

// How many recent queries the start page lists
const RECENT = 3;
// How long the fields rest before the query runs for the ones added, in ms
const ADD_PAUSE = 1000;

type QueryRun = {
  fields: APIQueryField[],
  filters: QueryGroup,
};

/**
 * A key that changes whenever the set of fields or the filters change. The
 * fields' order and visits are left out: the server returns every visit, and
 * the table shows the fields in any order, so neither needs the query to run
 * again.
 *
 * @param {APIQueryField[]} fields - the selected fields
 * @param {QueryGroup} filters - the filters
 * @returns {string} - the key
 */
function queryKey(fields: APIQueryField[], filters: QueryGroup): string {
  try {
    return JSON.stringify([
      fields.map((field) => field.module + '/' + field.category + '/'
        + field.field).sort(),
      filters,
    ]);
  } catch (e) {
    return String(Date.now());
  }
}

/**
 * Whether a field is among some fields
 *
 * @param {APIQueryField} field - the field
 * @param {APIQueryField[]} fields - the fields
 * @returns {boolean} - true if it is
 */
function among(field: APIQueryField, fields: APIQueryField[]): boolean {
  return fields.some((f) => f.module === field.module
    && f.category === field.category && f.field === field.field);
}

/**
 * Whether a query is an earlier step of another one: unnamed, with the same
 * conditions and some of its fields
 *
 * @param {FlattenedQuery} q - the query
 * @param {FlattenedQuery} later - the other one
 * @returns {boolean} - true if it is
 */
function stepOf(q: FlattenedQuery, later: FlattenedQuery): boolean {
  const [fields, filters] = queryParts(q);
  const [laterFields, laterFilters] = queryParts(later);
  return !q.Name
    && queryKey([], filters) === queryKey([], laterFilters)
    && fields.every((field) => among(field, laterFields));
}

/**
 * The data query on one page: the results in the record table, with the
 * field browser in its side panel and the query's actions in its toolbar. The
 * query first runs when the user clicks Run query, and a changed condition
 * waits for Update query. A field added after that gets its column at once,
 * and the query runs again for its values after a short pause.
 *
 * @param {object} props - React props
 * @param {any} props.t - useTranslation
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {APIQueryField[]} props.fields - the selected fields
 * @param {QueryGroup} props.filters - the filters
 * @param {FullDictionary} props.fulldictionary - the data dictionary
 * @param {function} props.onRun - called when a query runs
 * @param {function} props.renderFields - the field browser, given a button
 *                                        to run the query
 * @param {function} props.renderQuery - the query's conditions, given a
 *                                       button to run the query
 * @param {function} props.renderQueries - the saved queries, given what
 *                                         loads one
 * @param {function} props.onSetQuery - sets the fields and filters, as when
 *                                      loading a saved query
 * @param {FlattenedQuery[]|null} props.tabs - the saved queries shown as
 *                                             tabs, or null until they load
 * @param {FlattenedQuery[]|null} props.recent - the user's recent runs, or
 *                                               null until they load
 * @param {function} props.onSaveTab - saves the query on the page under a
 *                                     name, as a tab, and resolves to whether
 *                                     it was saved
 * @returns {React.ReactElement} - the page
 */
function QueryWorkspace(props: {
  t: any,
  categories: CategoriesAPIReturn,
  fields: APIQueryField[],
  filters: QueryGroup,
  fulldictionary: FullDictionary,
  onRun: () => void,
  renderFields: (footer: ReactNode) => ReactNode,
  renderQuery: (footer: ReactNode) => ReactNode,
  renderQueries: (
    onLoad: (fields: APIQueryField[], filters: QueryGroup) => void,
  ) => ReactNode,
  onSetQuery: (fields: APIQueryField[], filters: QueryGroup) => void,
  tabs: FlattenedQuery[] | null,
  recent: FlattenedQuery[] | null,
  onSaveTab: (name: string) => Promise<boolean>,
}) {
  const {t} = useTranslation('dataquery');
  const [run, setRun] = useState<QueryRun | null>(null);
  const [status, setStatus] = useState<'running'|'ended'|'failed'>('ended');

  const current = useMemo(
    () => queryKey(props.fields, props.filters),
    [props.fields, props.filters]
  );
  const changed = run !== null
    && queryKey([], run.filters) !== queryKey([], props.filters);
  const added = run !== null
    && props.fields.some((field) => !among(field, run.fields));
  const conditions = conditionsIn(props.filters);
  // The page opens with only the candidate's identifier chosen
  const untouched = run === null && conditions === 0
    && props.fields.every((field) => field.field === 'PSCID'
      && field.category === 'Identifiers');
  const canRun = props.fields.length > 0 && queryComplete(props.filters)
    && (run === null || changed || status === 'failed') && !untouched;

  /**
   * Runs the query as it stands. The table keeps its rows while the same
   * filters run again, as after a run that failed.
   *
   * @returns {void}
   */
  const runQuery = () => {
    if (run !== null && !changed) {
      runAgain(run);
    } else {
      runOf(props.fields, props.filters);
    }
  };

  /**
   * Runs the last query again with the fields selected now. ViewData keeps its
   * rows when it gets the same filters object.
   *
   * @param {QueryRun} last - the last run
   * @returns {void}
   */
  const runAgain = (last: QueryRun) => {
    setStatus('running');
    setRun({fields: [...props.fields], filters: last.filters});
  };

  /**
   * Runs a query
   *
   * @param {APIQueryField[]} fields - its fields
   * @param {QueryGroup} filters - its conditions
   * @returns {void}
   */
  const runOf = (fields: APIQueryField[], filters: QueryGroup) => {
    setStatus('running');
    setRun({
      fields: fields.map((field) => ({
        ...field,
        visits: field.visits ? [...field.visits] : field.visits,
      })),
      filters: filters.clone(),
    });
  };

  // Each run is stored on the server, so the added fields share one run, and
  // it starts once the last one has ended.
  useEffect(() => {
    if (run === null || !added || status !== 'ended') {
      return;
    }
    const timer = setTimeout(() => runAgain(run), ADD_PAUSE);
    return () => clearTimeout(timer);
  }, [run, added, status, props.fields]);

  const runLabel = run === null
    ? t('Run query', {ns: 'dataquery'})
    : t('Update query', {ns: 'dataquery'});

  const runButton = canRun &&
    <Button display="primary" onClick={runQuery}>{runLabel}</Button>;

  const [naming, setNaming] = useState(false);
  const [tabName, setTabName] = useState('');
  const saveRef = useRef<HTMLDivElement>(null);
  const closeNaming = useCallback(() => setNaming(false), []);
  useDismiss(saveRef, naming, closeNaming);
  useEffect(() => {
    if (naming) {
      saveRef.current?.querySelector<HTMLInputElement>('form input')?.focus();
    }
  }, [naming]);

  /**
   * Saves the query on the page under the name typed, as a tab, and runs it
   * if it has not run as it is, since the server lists only the queries that
   * were run
   *
   * @param {React.FormEvent} e - the form's submission
   * @returns {Promise<void>}
   */
  const saveTab = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = tabName.trim();
    if (name === '') {
      return;
    }
    if (!await props.onSaveTab(name)) {
      swal.fire({
        type: 'error',
        text: t('The query could not be saved.', {ns: 'dataquery'}),
      });
      return;
    }
    if (run === null || queryKey(run.fields, run.filters) !== current) {
      runQuery();
    }
    closeNaming();
  };

  const tabQueries = (props.tabs || []).map((q) => {
    const [fields, filters] = queryParts(q);
    return {q, fields, filters, on: queryKey(fields, filters) === current};
  });
  // The server keeps each query once, so saving a query that is already a
  // tab would only rename it
  const canSaveTab = props.fields.length > 0 && queryComplete(props.filters)
    && !untouched
    && !tabQueries.some((tab) => tab.on);

  const tabs = <>
    {tabQueries.length > 0 && <div className="rt-tabs"
      role="tablist" aria-label={t('Saved queries', {ns: 'dataquery'})}>
      {tabQueries.map(({q, fields, filters, on}) => {
        return <button key={q.QueryID} type="button" role="tab"
          aria-selected={on}
          className={'rt-tab' + (on ? ' rt-tab-on' : '')}
          onClick={() => {
            props.onSetQuery(fields, filters);
            runOf(fields, filters);
          }}>
          {q.Name || q.AdminName}
        </button>;
      })}
    </div>}
    {canSaveTab && <div className="rt-menu-anchor rt-view-save"
      ref={saveRef}>
      <Button display="quiet"
        title={t('Save as a tab', {ns: 'dataquery'})}
        aria-label={t('Save as a tab', {ns: 'dataquery'})}
        aria-haspopup="dialog"
        aria-expanded={naming}
        onClick={() => {
          setTabName('');
          setNaming(!naming);
        }}>
        <Icon name="add" />
      </Button>
      {naming && <form className="rt-menu rt-menu-start" onSubmit={saveTab}>
        <Textbox
          label={t('Query name', {ns: 'dataquery'})}
          value={tabName}
          onChange={setTabName}
        />
        <p className="rt-hint">
          {t('Saves the fields and conditions, and shows the query as a tab.',
            {ns: 'dataquery'})}
        </p>
        <div className="rt-menu-foot">
          <Button display="quiet" onClick={closeNaming}>
            {t('Cancel', {ns: 'loris'})}
          </Button>
          <Button type="submit" disabled={tabName.trim() === ''}>
            {t('Save', {ns: 'loris'})}
          </Button>
        </div>
      </form>}
    </div>}
  </>;

  // The last queries run that have no tab
  const recent = props.recent && props.tabs && eachOnce(props.recent)
    .filter((q, i, all) => !all.slice(0, i).some((later) => stepOf(q, later)))
    .filter((q) => !props.tabs?.some((tab) => tab.QueryID === q.QueryID))
    .slice(0, RECENT);

  let waitingFor = t('Run the query to fill in these columns.',
    {ns: 'dataquery'});
  if (props.fields.length === 0) {
    waitingFor = t('Open Fields to choose what to see.', {ns: 'dataquery'});
  } else if (!canRun) {
    waitingFor = t('Choose a value for every condition, then run the query.',
      {ns: 'dataquery'});
  }

  const actions: TableAction[] = [
    {
      name: 'fields',
      label: t('Fields', {ns: 'dataquery'}),
      count: props.fields.length,
      title: t('Fields', {ns: 'dataquery'}),
      icon: 'columns',
      place: 'title',
      /**
       * Opens the field browser in the side panel
       */
      renderForm: () => props.renderFields(runButton),
    },
    {
      name: 'query',
      label: t('Conditions', {ns: 'dataquery'}),
      count: conditions,
      title: t('Conditions', {ns: 'dataquery'}),
      icon: 'conditions',
      place: 'title',
      /**
       * Opens the query's conditions in the side panel
       */
      renderForm: () => props.renderQuery(runButton),
      tools: conditions > 0 && <Tooltip
        content={t('Remove every condition', {ns: 'dataquery'})}>
        <Button display="quiet"
          aria-label={t('Remove every condition', {ns: 'dataquery'})}
          onClick={() => props.onSetQuery(
            props.fields, new QueryGroup('and'))}>
          <Icon name="reset" />
        </Button>
      </Tooltip>,
    },
    {
      name: 'saved',
      label: t('Saved queries', {ns: 'dataquery'}),
      title: t('Saved queries', {ns: 'dataquery'}),
      icon: 'bookmark',
      quiet: true,
      // Show the label when there are no tabs
      iconOnly: props.tabs?.length !== 0,
      place: 'start',
      /**
       * Opens the saved queries; loading one puts it on the page and runs it
       *
       * @param {function} close - closes the panel
       */
      renderForm: (close) => props.renderQueries((fields, filters) => {
        props.onSetQuery(fields, filters);
        runOf(fields, filters);
        close();
      }),
    },
    {
      name: 'revert',
      label: t('Revert', {ns: 'dataquery'}),
      show: changed,
      place: 'title',
      /**
       * Puts back the filters of the last run
       */
      onClick: () => run !== null && props.onSetQuery(
        props.fields, run.filters.clone()),
    },
    {
      name: 'run',
      label: runLabel,
      primary: true,
      place: 'title',
      show: canRun,
      onClick: runQuery,
    },
  ];

  return <div className="dq-workspace">
    {run === null
      ? <ResultsTable
        idle
        onColumnMove={(order) => props.onSetQuery(
          inColumnOrder(props.fields, order), props.filters)}
        actions={actions}
        tabs={tabs}
        visitOrganization="inline"
        headers={[]}
        rows={[]}
        fields={props.fields}
        categories={props.categories}
        fulldictionary={props.fulldictionary}
        emptyVisits={false}
        enumDisplay={EnumDisplayTypes.EnumLabel}
        start={untouched ? (open) => <StartPage
          recent={recent}
          categories={props.categories}
          onChooseFields={() => open('fields')}
          onShowSaved={() => open('saved')}
          onLoad={(q) => {
            const [fields, filters] = queryParts(q);
            props.onSetQuery(fields, filters);
            runOf(fields, filters);
          }}
        /> : undefined}
        waiting={<div className="dq-waiting">
          <p>{waitingFor}</p>
          {runButton}
        </div>}
      />
      : <ViewData
        t={props.t}
        actions={actions}
        tabs={tabs}
        fields={props.fields}
        queryFields={run.fields}
        filters={run.filters}
        categories={props.categories}
        fulldictionary={props.fulldictionary}
        onRun={props.onRun}
        onEnd={(ok) => setStatus(ok ? 'ended' : 'failed')}
        onReorder={(fields) => props.onSetQuery(fields, props.filters)}
      />}
  </div>;
}

export default QueryWorkspace;
