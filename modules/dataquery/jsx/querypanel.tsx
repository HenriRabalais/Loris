import React, {ReactNode, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import Papa from 'papaparse';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import Toggle from 'jsx/Toggle';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import Tooltip from 'jsx/Tooltip';
import {QueryGroup, QueryTerm} from './querydef';
import {APIQueryField, FullDictionary, FieldDictionary} from './types';
import {stripHTML, shortName} from './getdictionarydescription';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import {calcPayload} from './calcpayload';
import {
  useDictionaryFields, DictionaryField, FieldText,
} from './fieldbrowser';
import '../css/fieldbrowser.css';
import '../css/querypanel.css';

// The path to an item in the query: its position in each group above it
type Path = number[];

// Operators that compare against nothing
const NO_VALUE = ['isnull', 'isnotnull', 'exists', 'notexists'];

// The most fields the condition picker shows at once
const SHOWN = 50;

// Counts already made since the page opened, by query, so reopening the
// panel shows them at once
const counted = new Map<string, number>();

/**
 * Whether a condition has everything it needs to run
 *
 * @param {QueryTerm} term - the condition
 * @returns {boolean} - true if it can run
 */
function termComplete(term: QueryTerm): boolean {
  if (NO_VALUE.includes(term.op)) {
    return true;
  }
  if (Array.isArray(term.value)) {
    return term.value.length > 0;
  }
  return term.value !== '';
}

/**
 * Counts the conditions in a group and in the groups inside it
 *
 * @param {QueryGroup} group - the group
 * @returns {number} - the number of conditions
 */
export function conditionsIn(group: QueryGroup | undefined): number {
  if (!group) {
    return 0;
  }
  return group.group.reduce((n: number, item) => n
    + (item instanceof QueryGroup ? conditionsIn(item) : 1), 0);
}

/**
 * Whether every condition in a group, and in the groups inside it, can run
 *
 * @param {QueryGroup} group - the group
 * @returns {boolean} - true if the whole group can run
 */
export function queryComplete(group: QueryGroup): boolean {
  return group.group.every((item) => item instanceof QueryGroup
    ? queryComplete(item)
    : termComplete(item));
}

/**
 * The group at a path in a query
 *
 * @param {QueryGroup} root - the query
 * @param {Path} path - the group's path
 * @returns {QueryGroup} - the group
 */
function groupAt(root: QueryGroup, path: Path): QueryGroup {
  return path.reduce(
    (group, i) => group.group[i] as QueryGroup,
    root
  );
}

/**
 * Removes a condition or a group, and the groups it leaves empty, up to the
 * query's own group
 *
 * @param {QueryGroup} root - the query's conditions
 * @param {Path} path - where the condition or group is
 * @returns {void}
 */
function removeAt(root: QueryGroup, path: Path): void {
  for (let at = path; at.length > 0; at = at.slice(0, -1)) {
    const parent = groupAt(root, at.slice(0, -1));
    parent.removeTerm(at[at.length - 1]);
    if (parent.group.length > 0) {
      return;
    }
  }
}

/**
 * The operators a field can be compared with
 *
 * @param {FieldDictionary} dict - the field's dictionary
 * @param {any} t - useTranslation
 * @returns {object} - the operators, keyed by their name in the query
 */
function operatorsFor(
  dict: FieldDictionary,
  t: any
): {[op: string]: string} {
  let options: {[op: string]: string};
  if (['integer', 'date', 'interval', 'time', 'decimal'].includes(dict.type)) {
    options = {
      eq: '=', neq: '≠', lt: '<', lte: '≤', gte: '≥', gt: '>',
    };
  } else if (dict.type === 'enumeration') {
    options = {
      eq: t('is', {ns: 'dataquery'}),
      neq: t('is not', {ns: 'dataquery'}),
      in: t('is one of', {ns: 'dataquery'}),
    };
  } else if (dict.type === 'string' || dict.type === 'URI') {
    options = {
      eq: '=',
      neq: '≠',
      startsWith: t('starts with', {ns: 'dataquery'}),
      contains: t('contains', {ns: 'dataquery'}),
      endsWith: t('ends with', {ns: 'dataquery'}),
    };
  } else {
    options = {eq: '=', neq: '≠'};
  }
  if (dict.cardinality === 'optional') {
    options.isnotnull = t('has data', {ns: 'dataquery'});
    options.isnull = t('has no data', {ns: 'dataquery'});
  } else if (dict.cardinality === 'many') {
    options.exists = t('exists', {ns: 'dataquery'});
    options.notexists = t('does not exist', {ns: 'dataquery'});
    options.numberof = t('number of', {ns: 'dataquery'});
  }
  return options;
}

/**
 * The input for a condition's value, chosen by the field's type
 *
 * @param {object} props - React props
 * @param {FieldDictionary} props.dict - the field's dictionary
 * @param {QueryTerm} props.term - the condition
 * @param {function} props.onChange - sets the value
 * @returns {React.ReactElement|null} - the input
 */
function ValueInput(props: {
  dict: FieldDictionary,
  term: QueryTerm,
  onChange: (value: string | string[]) => void,
}) {
  const {t} = useTranslation('dataquery');
  const {dict, term} = props;
  if (NO_VALUE.includes(term.op)) {
    return null;
  }
  const label = t('Value', {ns: 'dataquery'});
  if (term.op !== 'numberof'
      && (dict.type === 'enumeration' || dict.type === 'boolean')) {
    const options: {[value: string]: string} = {};
    if (dict.type === 'boolean') {
      options['true'] = t('True', {ns: 'loris'});
      options['false'] = t('False', {ns: 'loris'});
    } else {
      (dict.options || []).forEach((opt, i) => {
        options[opt] = dict.labels ? dict.labels[i] : opt;
      });
    }
    const many = term.op === 'in';
    const value = Array.isArray(term.value)
      ? term.value
      : (term.value === '' ? [] : [term.value]);
    return <Select
      multiple={many}
      options={options}
      value={value}
      label={label}
      onChange={(chosen) => props.onChange(many ? chosen : chosen[0] || '')}
    />;
  }
  if (term.op === 'in') {
    // A list, such as the identifiers from a CSV file
    const list = Array.isArray(term.value) ? term.value : [term.value];
    return <Textbox
      value={list.join(', ')}
      label={t('Values, separated by commas', {ns: 'dataquery'})}
      onChange={(text) => props.onChange(
        text.split(/[\s,]+/).filter((v) => v !== '')
      )}
    />;
  }
  if (term.op !== 'numberof'
      && (dict.type === 'date' || dict.type === 'time')) {
    return <label className="dq-qp-native">
      <span>{label}</span>
      <input
        type={dict.type}
        value={String(term.value)}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>;
  }
  return <Textbox
    value={String(term.value)}
    label={label}
    onChange={(text) => props.onChange(text)}
  />;
}

/**
 * The query's conditions in the results table's side panel. Conditions are
 * edited where they are listed, and apply as they change. A group matches
 * when all or any of its conditions do, and groups can be nested.
 *
 * @param {object} props - React props
 * @param {QueryGroup} props.query - the conditions
 * @param {function} props.setQuery - sets the conditions
 * @param {APIQueryField[]} props.fields - the selected fields, for the count
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {FullDictionary} props.fulldictionary - the modules loaded so far
 * @param {string[]} props.allVisits - every visit of the study
 * @param {ReactNode} props.footer - shown below the conditions, such as a
 *                                   button to run the query
 * @returns {React.ReactElement} - the panel
 */
function QueryPanel(props: {
  query: QueryGroup,
  setQuery: (query: QueryGroup) => void,
  fields: APIQueryField[],
  categories: CategoriesAPIReturn,
  fulldictionary: FullDictionary,
  allVisits: string[],
  footer?: ReactNode,
}) {
  const {t} = useTranslation('dataquery');
  const [adding, setAdding] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [importing, setImporting] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const everyField = useDictionaryFields(
    props.categories,
    props.fulldictionary
  );
  const complete = queryComplete(props.query);

  /**
   * The name of a field's category, such as its instrument
   *
   * @param {string} module - the field's module
   * @param {string} category - the field's category
   * @returns {string} - the category's name
   */
  const categoryName = (module: string, category: string): string =>
    props.categories.categories[module]?.[category] || category;

  // The count follows the conditions, once they stop changing
  useEffect(() => {
    setCount(null);
    if (props.fields.length === 0 || !complete) {
      return;
    }
    const payload = JSON.stringify(calcPayload(props.fields, props.query));
    const known = counted.get(payload);
    if (known !== undefined) {
      setCount(known);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const created = await fetch('/dataquery/queries', {
          method: 'POST',
          credentials: 'same-origin',
          body: payload,
          signal: controller.signal,
        });
        if (!created.ok) {
          return;
        }
        const {QueryID} = await created.json();
        const resp = await fetch(`/dataquery/queries/${QueryID}/count`, {
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (resp.ok) {
          const n = (await resp.json()).count;
          counted.set(payload, n);
          setCount(n);
        }
      } catch (e) {
        // A newer change cancelled this count
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [props.fields, props.query, complete]);

  /**
   * Changes a copy of the query and keeps it
   *
   * @param {function} change - changes the copy
   * @returns {void}
   */
  const edit = (change: (root: QueryGroup) => void) => {
    const root = props.query.clone();
    change(root);
    props.setQuery(root);
  };

  /**
   * The dictionary of a condition's field, if its module has loaded
   *
   * @param {QueryTerm} term - the condition
   * @returns {FieldDictionary|null} - its dictionary
   */
  const dictOf = (term: QueryTerm): FieldDictionary | null =>
    props.fulldictionary[term.module]?.[term.category]?.[term.fieldname]
    || null;

  /**
   * Adds a condition on a field to a group
   *
   * @param {Path} path - the group's path
   * @param {DictionaryField} f - the field
   * @returns {void}
   */
  const addCondition = (path: Path, f: DictionaryField) => {
    const op = Object.keys(operatorsFor(f.dict, t))[0];
    const term = new QueryTerm(
      f.module,
      f.category,
      f.field,
      op,
      '',
      f.dict.scope === 'session' && f.dict.visits
        ? [...f.dict.visits]
        : undefined,
    );
    edit((root) => groupAt(root, path).addTerm(term));
    setAdding(null);
    setSearch('');
  };

  /**
   * Adds the candidates, or the visits, listed in a CSV file
   *
   * @param {File} file - the file
   * @param {object} how - what the file lists
   * @param {string} how.rows - 'candidate' or 'session'
   * @param {string} how.id - 'PSCID' or 'CandID'
   * @param {boolean} how.header - whether the first line is a header
   * @param {function} done - called with an error, or with null
   * @returns {void}
   */
  const importCSV = (
    file: File,
    how: {rows: string, id: string, header: boolean},
    done: (error: string | null) => void,
  ) => {
    Papa.parse<string[]>(file, {
      skipEmptyLines: true,
      delimiter: ',',
      /**
       * Checks the rows and adds them to the query
       *
       * @param {Papa.ParseResult} result - the parsed file
       */
      complete: (result) => {
        const rows = result.data.slice(how.header ? 1 : 0)
          .map((row) => row.map((cell) => String(cell).trim()));
        if (result.errors.length > 0 || rows.length === 0) {
          done(t('The file has no rows to read.', {ns: 'dataquery'}));
          return;
        }
        const width = how.rows === 'session' ? 2 : 1;
        const bad = rows.findIndex((row) => row.length !== width
          || (width === 2 && !props.allVisits.includes(row[1])));
        if (bad !== -1) {
          const line = bad + 1 + (how.header ? 1 : 0);
          done(width === 2
            ? t('Line {{line}} is not an identifier and a visit.',
              {ns: 'dataquery', line})
            : t('Line {{line}} is not a single identifier.',
              {ns: 'dataquery', line}));
          return;
        }
        edit((root) => {
          if (width === 1) {
            root.addTerm(new QueryTerm(
              'candidate_parameters', 'Identifiers', how.id, 'in',
              rows.map((row) => row[0]),
            ));
            return;
          }
          const visits = new QueryGroup('or');
          rows.forEach(([id, visit]) => {
            const one = new QueryGroup('and');
            one.addTerm(new QueryTerm(
              'candidate_parameters', 'Identifiers', how.id, 'eq', id));
            one.addTerm(new QueryTerm(
              'candidate_parameters', 'Meta', 'VisitLabel', 'eq', visit));
            visits.group.push(one);
          });
          root.group.push(visits);
        });
        done(null);
      },
    });
  };

  /**
   * The picker that adds a condition to a group
   *
   * @param {Path} path - the group's path
   * @returns {React.ReactElement} - the picker
   */
  const picker = (path: Path) => {
    const needle = search.trim().toLowerCase();
    const matches = needle === '' ? [] : everyField.filter((f) =>
      f.field.toLowerCase().includes(needle)
      || f.dict.description.toLowerCase().includes(needle));
    return <div className="dq-qp-picker">
      <div className="dq-qp-picker-head">
        <Textbox search
          value={search}
          onChange={setSearch}
          label={t('Field to filter on', {ns: 'dataquery'})}
          placeholder={t('Name or description', {ns: 'dataquery'})}
        />
        <Button display="quiet"
          title={t('Cancel', {ns: 'loris'})}
          aria-label={t('Cancel', {ns: 'loris'})}
          onClick={() => {
            // A group made only to hold this condition goes with it
            if (path.length > 0
              && groupAt(props.query, path).group.length === 0) {
              edit((root) => removeAt(root, path));
            }
            setAdding(null);
          }}>
          <Icon name="close" />
        </Button>
      </div>
      {matches.length > 0 && <ul className="dq-fb-list">
        {matches.slice(0, SHOWN).map((f) => <li
          key={f.module + '/' + f.category + '/' + f.field}>
          <button type="button" className="dq-fb-field"
            onClick={() => addCondition(path, f)}>
            <FieldText
              description={stripHTML(f.dict.description)}
              name={shortName(f.category, f.field)}
              where={categoryName(f.module, f.category)}
            />
          </button>
        </li>)}
      </ul>}
      {matches.length > SHOWN && <p className="dq-fb-note">
        {t('Showing {{shown}} of {{count}}. Search to narrow the list.', {
          ns: 'dataquery', shown: SHOWN, count: matches.length,
        })}
      </p>}
    </div>;
  };

  /**
   * One condition, edited where it is listed
   *
   * @param {QueryTerm} term - the condition
   * @param {Path} path - its path
   * @returns {React.ReactElement} - the condition
   */
  const condition = (term: QueryTerm, path: Path) => {
    const dict = dictOf(term);
    const parent = path.slice(0, -1);
    const index = path[path.length - 1];
    /**
     * Changes this condition
     *
     * @param {function} change - changes a copy of the condition
     * @returns {void}
     */
    const update = (change: (copy: QueryTerm) => void) => edit((root) => {
      const group = groupAt(root, parent);
      const copy = (group.group[index] as QueryTerm).clone();
      change(copy);
      group.group[index] = copy;
    });
    const remove = <Button display="quiet"
      title={t('Remove this condition', {ns: 'dataquery'})}
      aria-label={t('Remove this condition', {ns: 'dataquery'})}
      onClick={() => edit((root) => removeAt(root, path))}>
      <Icon name="close" />
    </Button>;
    if (!dict) {
      return <div className="dq-qp-term">
        <div className="dq-qp-term-head">
          <span className="dq-fb-name">{term.fieldname}</span>
          {remove}
        </div>
        <p className="dq-fb-note">
          {t('Loading the field…', {ns: 'dataquery'})}
        </p>
      </div>;
    }
    const operators = operatorsFor(dict, t);
    if (!operators[term.op]) {
      operators[term.op] = term.op === 'in'
        ? t('is one of', {ns: 'dataquery'})
        : term.op;
    }
    const visitOptions: {[visit: string]: string} = {};
    (dict.visits || []).forEach((v) => {
      visitOptions[v] = v;
    });
    return <div className="dq-qp-term">
      <div className="dq-qp-term-head">
        <FieldText
          description={stripHTML(dict.description)}
          name={shortName(term.category, term.fieldname)}
          where={categoryName(term.module, term.category)}
        />
        {remove}
      </div>
      <div className="dq-qp-term-test">
        <Select
          multiple={false}
          options={operators}
          value={[term.op]}
          label={t('Operator', {ns: 'dataquery'})}
          onChange={(chosen) => update((copy) => {
            const was = copy.op;
            copy.op = chosen[0];
            if ((was === 'in') !== (copy.op === 'in')) {
              copy.value = copy.op === 'in' ? [] : '';
            }
          })}
        />
        <ValueInput
          dict={dict}
          term={term}
          onChange={(value) => update((copy) => {
            copy.value = value;
          })}
        />
      </div>
      {dict.scope === 'session' && dict.visits && <Select
        mono
        options={visitOptions}
        value={term.visits || dict.visits}
        label={t('At any of these visits', {ns: 'dataquery'})}
        searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
        selectLabel={t('Select All', {ns: 'dataquery'})}
        deselectLabel={t('Deselect All', {ns: 'dataquery'})}
        onChange={(chosen) => update((copy) => {
          copy.visits = chosen;
        })}
      />}
      {dict.cardinality === 'many' && <p className="dq-fb-note">
        {t('A candidate can have several values here; the condition '
          + 'holds when at least one of them does.', {ns: 'dataquery'})}
      </p>}
    </div>;
  };

  /**
   * A group of conditions, and the groups inside it
   *
   * @param {QueryGroup} group - the group
   * @param {Path} path - its path
   * @returns {React.ReactElement} - the group
   */
  const groupEditor = (group: QueryGroup, path: Path) => {
    const key = path.join('.');
    const inner = path.length > 0;
    const clearAll = !inner && group.group.length > 0
      && <Tooltip content={t('Remove every condition', {ns: 'dataquery'})}>
        <Button display="quiet"
          aria-label={t('Remove every condition', {ns: 'dataquery'})}
          onClick={() => props.setQuery(new QueryGroup('and'))}>
          <Icon name="reset" />
        </Button>
      </Tooltip>;
    return <div className={inner
      ? 'dq-qp-group inner'
      : 'dq-qp-group rt-panel-card'}>
      <div className={inner
        ? 'dq-qp-group-head'
        : 'dq-qp-group-head rt-record-card-head rt-panel-card-head'}>
        <span>{t('Match', {ns: 'dataquery'})}</span>
        <Select
          appearance="button"
          multiple={false}
          options={{
            and: t('all', {ns: 'dataquery'}),
            or: t('any', {ns: 'dataquery'}),
          }}
          value={[group.operator]}
          onChange={(chosen) => edit((root) => {
            groupAt(root, path).operator = chosen[0] as 'and' | 'or';
          })}
        />
        <span>{t('of these conditions', {ns: 'dataquery'})}</span>
        {inner && <Button display="quiet"
          title={t('Remove this group', {ns: 'dataquery'})}
          aria-label={t('Remove this group', {ns: 'dataquery'})}
          onClick={() => edit((root) => removeAt(root, path))}>
          <Icon name="close" />
        </Button>}
        {clearAll}
      </div>
      {group.group.map((item, i) => <div key={i} className="dq-qp-item">
        {item instanceof QueryGroup
          ? groupEditor(item, [...path, i])
          : condition(item, [...path, i])}
      </div>)}
      {adding === key ? picker(path) : <div className="dq-qp-group-actions">
        <Button display="quiet" onClick={() => {
          setSearch('');
          setAdding(key);
        }}>
          <Icon name="add" />
          {t('Condition', {ns: 'dataquery'})}
        </Button>
        <Button display="quiet"
          onClick={() => {
            // A new group opens with its search, so it never sits empty
            edit((root) => groupAt(root, path).addGroup());
            setSearch('');
            setAdding([...path, group.group.length].join('.'));
          }}>
          <Icon name="add" />
          {t('Group', {ns: 'dataquery'})}
        </Button>
      </div>}
    </div>;
  };

  let countText = '';
  if (props.fields.length === 0) {
    countText = t('Add a field to see how many candidates match.',
      {ns: 'dataquery'});
  } else if (!complete) {
    countText = t('Finish the conditions to see how many candidates match.',
      {ns: 'dataquery'});
  } else if (count === null) {
    countText = t('Counting…', {ns: 'dataquery'});
  } else {
    countText = count === 1
      ? t('1 candidate matches', {ns: 'dataquery'})
      : t('{{count}} candidates match', {ns: 'dataquery', count});
  }

  return <div className="dq-fb dq-qp rt-panel-cards">
    <div className="dq-qp-intro">
      <p className={'dq-qp-count' + (count === null ? ' pending' : '')}
        aria-live="polite">
        {countText}
      </p>
      <p className="rt-panel-note">
        {t('Conditions choose which candidates the query returns. To narrow '
          + 'the rows already shown, use Filters.', {ns: 'dataquery'})}
      </p>
    </div>
    {groupEditor(props.query, [])}
    {importing
      ? <CSVImport
        onImport={(file, how, report) => importCSV(file, how, (error) => {
          if (error === null) {
            setImporting(false);
          } else {
            report(error);
          }
        })}
        onCancel={() => setImporting(false)}
      />
      : <div className="dq-qp-more">
        <Button display="quiet" onClick={() => setImporting(true)}>
          <Icon name="upload" />
          {t('Import candidates from a CSV file', {ns: 'dataquery'})}
        </Button>
      </div>}
    {props.footer && <div className="dq-fb-footer">{props.footer}</div>}
  </div>;
}

/**
 * Reads a CSV file of candidates, or of visits, into a condition
 *
 * @param {object} props - React props
 * @param {function} props.onImport - reads the file, and reports what is
 *                                    wrong with it
 * @param {function} props.onCancel - closes the import
 * @returns {React.ReactElement} - the import
 */
function CSVImport(props: {
  onImport: (
    file: File,
    how: {rows: string, id: string, header: boolean},
    report: (error: string) => void,
  ) => void,
  onCancel: () => void,
}) {
  const {t} = useTranslation('dataquery');
  const [rows, setRows] = useState('candidate');
  const [id, setId] = useState('PSCID');
  const [header, setHeader] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <div className="dq-qp-import">
    <div className="dq-qp-import-head">
      <strong>{t('Import from a CSV file', {ns: 'dataquery'})}</strong>
      <Button display="quiet"
        title={t('Cancel', {ns: 'loris'})}
        aria-label={t('Cancel', {ns: 'loris'})}
        onClick={props.onCancel}>
        <Icon name="close" />
      </Button>
    </div>
    <div className="dq-qp-import-options">
      <Select
        multiple={false}
        options={{
          candidate: t('One candidate per line', {ns: 'dataquery'}),
          session: t('A candidate and a visit per line', {ns: 'dataquery'}),
        }}
        value={[rows]}
        label={t('The file lists', {ns: 'dataquery'})}
        onChange={(chosen) => setRows(chosen[0])}
      />
      <Select
        multiple={false}
        options={{PSCID: 'PSCID', CandID: 'DCCID'}}
        value={[id]}
        label={t('Identified by', {ns: 'dataquery'})}
        onChange={(chosen) => setId(chosen[0])}
      />
    </div>
    <Toggle
      name="csvHeader"
      checked={header}
      onChange={setHeader}
      label={t('The first line is a header', {ns: 'dataquery'})}
    />
    <input
      type="file"
      accept=".csv,text/csv"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) {
          setError(null);
          props.onImport(file, {rows, id, header}, setError);
        }
      }}
    />
    {error && <p className="dq-qp-needs">{error}</p>}
  </div>;
}

export default QueryPanel;
