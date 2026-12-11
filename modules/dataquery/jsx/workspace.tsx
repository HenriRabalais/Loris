import {useMemo, useState, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import Modal from 'jsx/Modal';
import ViewData from './viewdata';
import {APIQueryField, FullDictionary} from './types';
import {QueryGroup} from './querydef';
import '../css/workspace.css';

type QueryRun = {
  fields: APIQueryField[],
  filters: QueryGroup,
  key: string,
};

/**
 * Counts the conditions in a group of filters, including those in the groups
 * inside it
 *
 * @param {QueryGroup} group - the group
 * @returns {number} - the number of conditions
 */
function countConditions(group: QueryGroup): number {
  return group.group.reduce(
    (n: number, item) => n + (item instanceof QueryGroup
      ? countConditions(item)
      : 1),
    0
  );
}

/**
 * A key that changes whenever the fields, their visits or the filters change
 *
 * @param {APIQueryField[]} fields - the selected fields
 * @param {QueryGroup} filters - the filters
 * @returns {string} - the key
 */
function queryKey(fields: APIQueryField[], filters: QueryGroup): string {
  try {
    return JSON.stringify([fields, filters]);
  } catch (e) {
    return String(Date.now());
  }
}

/**
 * The data query on one page: the fields in a panel on the left, the results
 * on the right, and the filters in a dialog. A query runs when the user asks
 * for it, since a large one takes several seconds.
 *
 * @param {object} props - React props
 * @param {any} props.t - useTranslation
 * @param {APIQueryField[]} props.fields - the selected fields
 * @param {QueryGroup} props.filters - the filters
 * @param {FullDictionary} props.fulldictionary - the data dictionary
 * @param {function} props.onRun - called when a query runs
 * @param {function} props.renderFields - the field picker
 * @param {function} props.renderFilters - the filter editor
 * @param {function} props.onSavedQueries - opens the saved queries
 * @param {function} props.onRevert - puts back the fields and filters of the
 *                                    last run
 * @returns {React.ReactElement} - the page
 */
function QueryWorkspace(props: {
  t: any,
  fields: APIQueryField[],
  filters: QueryGroup,
  fulldictionary: FullDictionary,
  onRun: () => void,
  renderFields: () => ReactNode,
  renderFilters: () => ReactNode,
  onSavedQueries: () => void,
  onRevert: (fields: APIQueryField[], filters: QueryGroup) => void,
}) {
  const {t} = useTranslation('dataquery');
  const [fieldsOpen, setFieldsOpen] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [run, setRun] = useState<QueryRun | null>(null);

  const current = useMemo(
    () => queryKey(props.fields, props.filters),
    [props.fields, props.filters]
  );
  const changed = run !== null && run.key !== current;
  const conditions = countConditions(props.filters);

  /**
   * Runs the query as it stands
   *
   * @returns {void}
   */
  const runQuery = () => setRun({
    fields: props.fields.map((field) => ({
      ...field,
      visits: field.visits ? [...field.visits] : field.visits,
    })),
    filters: props.filters.clone(),
    key: current,
  });

  let status = '';
  if (props.fields.length === 0) {
    status = t('Add a field to start', {ns: 'dataquery'});
  } else if (changed) {
    status = t('Changed since the last run', {ns: 'dataquery'});
  }

  return <div className="dq-workspace">
    <div className="dq-workspace-bar">
      <Button
        display="secondary"
        aria-expanded={fieldsOpen}
        onClick={() => setFieldsOpen(!fieldsOpen)}
      >
        <Icon name={fieldsOpen ? 'chevronLeft' : 'columns'} />
        {t('Fields', {ns: 'dataquery'})}
        <span className="dq-workspace-count">{props.fields.length}</span>
      </Button>
      <Button display="secondary" onClick={() => setFiltersOpen(true)}>
        <Icon name="filter" />
        {t('Filters', {ns: 'dataquery'})}
        {conditions > 0 &&
          <span className="dq-workspace-count">{conditions}</span>}
      </Button>
      <Button
        display="primary"
        disabled={props.fields.length === 0 || (run !== null && !changed)}
        onClick={runQuery}
      >
        {run === null
          ? t('Run query', {ns: 'dataquery'})
          : t('Update query', {ns: 'dataquery'})}
      </Button>
      {changed && run !== null && (
        <Button
          display="quiet"
          onClick={() => props.onRevert(
            run.fields.map((field) => ({...field})),
            run.filters.clone()
          )}
        >
          {t('Revert', {ns: 'dataquery'})}
        </Button>
      )}
      <span className="dq-workspace-status" aria-live="polite">{status}</span>
      <span className="dq-workspace-spacer" />
      <Button display="quiet" onClick={props.onSavedQueries}>
        {t('Saved queries', {ns: 'dataquery'})}
      </Button>
    </div>
    <div className="dq-workspace-body">
      {fieldsOpen && (
        <aside className="dq-workspace-fields">
          {props.renderFields()}
        </aside>
      )}
      <div className="dq-workspace-results">
        {run === null
          ? <div className="dq-workspace-empty">
            {t('Pick fields on the left, then run the query. '
              + 'Results show here.', {ns: 'dataquery'})}
          </div>
          : <ViewData
            t={props.t}
            compact
            fields={run.fields}
            filters={run.filters}
            fulldictionary={props.fulldictionary}
            onRun={props.onRun}
          />}
      </div>
    </div>
    <Modal
      show={filtersOpen}
      onClose={() => setFiltersOpen(false)}
      title={t('Filters', {ns: 'dataquery'})}
      width="90vw"
    >
      {filtersOpen && props.renderFilters()}
    </Modal>
  </div>;
}

export default QueryWorkspace;
