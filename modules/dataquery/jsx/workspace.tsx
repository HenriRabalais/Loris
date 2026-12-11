import {useMemo, useState, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import Button from 'jsx/Button';
import {TableAction} from 'jsx/table/RecordTable';
import ViewData, {ResultsTable, EnumDisplayTypes} from './viewdata';
import {APIQueryField, FlattenedQuery, FullDictionary} from './types';
import {queryParts} from './queriespanel';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import '../css/workspace.css';
import {QueryGroup} from './querydef';
import {queryComplete, conditionsIn} from './querypanel';

type QueryRun = {
  fields: APIQueryField[],
  filters: QueryGroup,
  key: string,
};

/**
 * A key that changes whenever the fields or the filters change. The visits
 * chosen for a field are left out: the server returns every visit, so a
 * change of visits is shown without running the query again.
 *
 * @param {APIQueryField[]} fields - the selected fields
 * @param {QueryGroup} filters - the filters
 * @returns {string} - the key
 */
function queryKey(fields: APIQueryField[], filters: QueryGroup): string {
  try {
    return JSON.stringify([
      fields.map((field) => [field.module, field.category, field.field]),
      filters,
    ]);
  } catch (e) {
    return String(Date.now());
  }
}

/**
 * The data query on one page: the results in the record table, with the
 * field browser in its side panel and the query's actions in its toolbar. A
 * query runs only when the user clicks Run query.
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
 *                                      reverting to the last run
 * @param {FlattenedQuery[]} props.tabs - the saved queries shown as tabs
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
  tabs: FlattenedQuery[],
}) {
  const {t} = useTranslation('dataquery');
  const [run, setRun] = useState<QueryRun | null>(null);

  const current = useMemo(
    () => queryKey(props.fields, props.filters),
    [props.fields, props.filters]
  );
  const changed = run !== null && run.key !== current;
  const canRun = props.fields.length > 0 && queryComplete(props.filters)
    && (run === null || changed);

  // The last run's fields, with the visits currently selected
  const shownFields = useMemo(() => run === null ? [] : run.fields.map(
    (field) => {
      const now = props.fields.find((f) => f.module === field.module
        && f.category === field.category && f.field === field.field);
      return now ? {...field, visits: now.visits} : field;
    }
  ), [run, props.fields]);
  const conditions = conditionsIn(props.filters);

  /**
   * Runs the query as it stands
   *
   * @returns {void}
   */
  const runQuery = () => runOf(props.fields, props.filters);

  /**
   * Runs a query
   *
   * @param {APIQueryField[]} fields - its fields
   * @param {QueryGroup} filters - its conditions
   * @returns {void}
   */
  const runOf = (fields: APIQueryField[], filters: QueryGroup) => setRun({
    fields: fields.map((field) => ({
      ...field,
      visits: field.visits ? [...field.visits] : field.visits,
    })),
    filters: filters.clone(),
    key: queryKey(fields, filters),
  });

  const runLabel = run === null
    ? t('Run query', {ns: 'dataquery'})
    : t('Update query', {ns: 'dataquery'});

  const runButton = canRun &&
    <Button display="primary" onClick={runQuery}>{runLabel}</Button>;

  const tabs = props.tabs.length > 0 && <div className="rt-tabs"
    role="tablist" aria-label={t('Saved queries', {ns: 'dataquery'})}>
    {props.tabs.map((q) => {
      const [fields, filters] = queryParts(q);
      const on = queryKey(fields, filters) === current;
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
  </div>;

  const actions: TableAction[] = [
    {
      name: 'fields',
      label: t('Fields ({{count}})',
        {ns: 'dataquery', count: props.fields.length}),
      title: t('Fields', {ns: 'dataquery'}),
      icon: 'columns',
      quiet: true,
      /**
       * Opens the field browser in the side panel
       */
      renderForm: () => props.renderFields(runButton),
    },
    {
      name: 'query',
      label: conditions > 0
        ? t('Conditions ({{count}})', {ns: 'dataquery', count: conditions})
        : t('Conditions', {ns: 'dataquery'}),
      title: t('Conditions', {ns: 'dataquery'}),
      icon: 'people',
      quiet: true,
      /**
       * Opens the query's conditions in the side panel
       */
      renderForm: () => props.renderQuery(runButton),
    },
    {
      name: 'saved',
      label: t('Saved queries', {ns: 'dataquery'}),
      title: t('Saved queries', {ns: 'dataquery'}),
      icon: 'save',
      quiet: true,
      start: true,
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
      /**
       * Puts back the fields and filters of the last run
       */
      onClick: () => run !== null && props.onSetQuery(
        run.fields.map((field) => ({...field})),
        run.filters.clone()
      ),
    },
    {
      name: 'run',
      label: runLabel,
      primary: true,
      show: canRun,
      onClick: runQuery,
    },
  ];

  return <div className="dq-workspace">
    {run === null
      ? <ResultsTable
        idle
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
        emptyMessage={props.fields.length === 0
          ? t('Open Fields to choose what to see.', {ns: 'dataquery'})
          : t('Run the query to see the results.', {ns: 'dataquery'})}
      />
      : <ViewData
        t={props.t}
        actions={actions}
        tabs={tabs}
        fields={shownFields}
        queryFields={run.fields}
        filters={run.filters}
        categories={props.categories}
        fulldictionary={props.fulldictionary}
        onRun={props.onRun}
      />}
  </div>;
}

export default QueryWorkspace;
