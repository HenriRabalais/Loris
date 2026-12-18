import React, {ReactNode, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import Papa from 'papaparse';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import Toggle from 'jsx/Toggle';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import {QueryGroup, QueryTerm} from './querydef';
import {APIQueryField, FullDictionary, FieldDictionary} from './types';
import {stripHTML, shortName} from './getdictionarydescription';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import {calcPayload} from './calcpayload';
import {
  useDictionaryFields, DictionaryField, ListRow,
} from './fieldbrowser';
import '../css/fieldbrowser.css';
import '../css/querypanel.css';

// The path to an item in the query: its position in each group above it
type Path = number[];

// Operators that compare against nothing
const NO_VALUE = ['isnull', 'isnotnull', 'exists', 'notexists'];

// The most fields the condition picker shows at once
const SHOWN = 50;

// The most values or visits a condition names in its row
const NAMED = 3;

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
  const is = {
    eq: t('is', {ns: 'dataquery'}),
    neq: t('is not', {ns: 'dataquery'}),
  };
  if (['date', 'time'].includes(dict.type)) {
    options = {
      ...is,
      lt: t('is before', {ns: 'dataquery'}),
      lte: t('is no later than', {ns: 'dataquery'}),
      gte: t('is no earlier than', {ns: 'dataquery'}),
      gt: t('is after', {ns: 'dataquery'}),
    };
  } else if (['integer', 'interval', 'decimal'].includes(dict.type)) {
    options = {
      ...is,
      lt: t('is less than', {ns: 'dataquery'}),
      lte: t('is at most', {ns: 'dataquery'}),
      gte: t('is at least', {ns: 'dataquery'}),
      gt: t('is more than', {ns: 'dataquery'}),
    };
  } else if (dict.type === 'enumeration') {
    options = {
      ...is,
      in: t('is one of', {ns: 'dataquery'}),
    };
  } else if (dict.type === 'string' || dict.type === 'URI') {
    options = {
      ...is,
      startsWith: t('starts with', {ns: 'dataquery'}),
      contains: t('contains', {ns: 'dataquery'}),
      endsWith: t('ends with', {ns: 'dataquery'}),
    };
  } else {
    options = is;
  }
  if (dict.cardinality === 'optional') {
    options.isnotnull = t('has data', {ns: 'dataquery'});
    options.isnull = t('has no data', {ns: 'dataquery'});
  } else if (dict.cardinality === 'many') {
    options.exists = t('exists', {ns: 'dataquery'});
    options.notexists = t('does not exist', {ns: 'dataquery'});
    // No criteria counts the values of a field, so "number of" is not
    // offered. The query engines don't report which operators they
    // support, so the operators come from the field's type and cardinality.
  }
  return options;
}

/**
 * A list in words, naming the first few items and counting the rest
 *
 * @param {string[]} items - the items
 * @param {any} t - useTranslation
 * @returns {string} - the list
 */
function inWords(items: string[], t: any): string {
  const more = items.length - NAMED;
  return items.slice(0, NAMED).join(', ') + (more > 0
    ? ' ' + t('and {{count}} more', {ns: 'dataquery', count: more})
    : '');
}

/**
 * The names of a condition's values
 *
 * @param {QueryTerm} term - the condition
 * @param {FieldDictionary} dict - its field's dictionary
 * @param {any} t - useTranslation
 * @returns {string[]} - the names
 */
function valueNames(term: QueryTerm, dict: FieldDictionary, t: any): string[] {
  const values = Array.isArray(term.value) ? term.value : [term.value];
  return values.map((value) => {
    if (dict.type === 'boolean' && term.op !== 'numberof') {
      return String(value) === 'true'
        ? t('True', {ns: 'loris'})
        : t('False', {ns: 'loris'});
    }
    const i = (dict.options || []).indexOf(String(value));
    return dict.labels?.[i] || String(value);
  });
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
 * The query's conditions in the results table's side panel. Each condition
 * is a row that opens to be edited, and applies as it changes. The word
 * between two rows says whether a group matches when all or any of its
 * conditions do.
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
  // The group the picker adds to, and the open condition, as their paths
  const [adding, setAdding] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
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

  // Recount once the conditions stop changing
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
    const last = groupAt(props.query, path).group.length;
    edit((root) => groupAt(root, path).addTerm(term));
    setOpened([...path, last].join('.'));
    setAdding(null);
    setSearch('');
  };

  /**
   * Removes a condition or a group
   *
   * @param {Path} path - its path
   * @returns {void}
   */
  const remove = (path: Path) => {
    edit((root) => removeAt(root, path));
    // The paths after the removed one have changed
    setOpened(null);
    setAdding(null);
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
          label={t('Search fields', {ns: 'dataquery'})}
          placeholder={t('Name or description', {ns: 'dataquery'})}
        />
        <Button display="quiet"
          title={t('Cancel', {ns: 'loris'})}
          aria-label={t('Cancel', {ns: 'loris'})}
          onClick={() => {
            // A group made only to hold this condition goes with it
            if (path.length > 0
              && groupAt(props.query, path).group.length === 0) {
              remove(path);
            }
            setAdding(null);
          }}>
          <Icon name="close" />
        </Button>
      </div>
      {matches.length > 0 && <ul className="dq-rows">
        {matches.slice(0, SHOWN).map((f) => <ListRow
          key={f.module + '/' + f.category + '/' + f.field}
          title={stripHTML(f.dict.description) || f.field}
          name={shortName(f.category, f.field)}
          meta={[categoryName(f.module, f.category)]}
          onClick={() => addCondition(path, f)}
        />)}
      </ul>}
      {matches.length > SHOWN && <p className="dq-fb-note">
        {t('Showing {{shown}} of {{count}}. Search to narrow the list.', {
          ns: 'dataquery', shown: SHOWN, count: matches.length,
        })}
      </p>}
    </div>;
  };

  /**
   * One condition: a row that says what it asks for, and opens to change it
   *
   * @param {QueryTerm} term - the condition
   * @param {Path} path - its path
   * @returns {React.ReactElement} - the condition
   */
  const condition = (term: QueryTerm, path: Path) => {
    const dict = dictOf(term);
    const key = path.join('.');
    const open = opened === key;
    const name = shortName(term.category, term.fieldname);
    const tools = <Button display="quiet"
      title={t('Remove this condition', {ns: 'dataquery'})}
      aria-label={t('Remove this condition', {ns: 'dataquery'})}
      onClick={() => remove(path)}>
      <Icon name="close" />
    </Button>;
    if (!dict) {
      return <ListRow key={key}
        title={name}
        meta={[t('Loading the field…', {ns: 'dataquery'})]}
        onClick={() => setOpened(key)}
        tools={tools}
      />;
    }
    const operators = operatorsFor(dict, t);
    if (!operators[term.op]) {
      operators[term.op] = term.op === 'in'
        ? t('is one of', {ns: 'dataquery'})
        : term.op;
    }
    const visits = dict.scope === 'session' ? dict.visits || [] : [];
    const chosenVisits = term.visits || visits;
    let meta: ReactNode[];
    if (open) {
      meta = [categoryName(term.module, term.category)];
    } else if (!termComplete(term)) {
      meta = [<span key="needs" className="dq-qp-needs">
        {t('Choose a value', {ns: 'dataquery'})}
      </span>];
    } else {
      meta = [
        operators[term.op] + (NO_VALUE.includes(term.op)
          ? ''
          : ' ' + inWords(valueNames(term, dict, t), t)),
        chosenVisits.length < visits.length && t('at {{visits}}', {
          ns: 'dataquery', visits: inWords(chosenVisits, t),
        }),
      ];
    }
    /**
     * Changes this condition
     *
     * @param {function} change - changes a copy of the condition
     * @returns {void}
     */
    const update = (change: (copy: QueryTerm) => void) => edit((root) => {
      const group = groupAt(root, path.slice(0, -1));
      const index = path[path.length - 1];
      const copy = (group.group[index] as QueryTerm).clone();
      change(copy);
      group.group[index] = copy;
    });
    return <ListRow key={key}
      title={stripHTML(dict.description) || name}
      name={open ? name : undefined}
      meta={meta}
      expanded={open}
      onClick={() => setOpened(open ? null : key)}
      tools={tools}>
      {open && <div className="dq-qp-edit">
        <div className="dq-qp-test">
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
        {visits.length > 1 && <Select
          options={Object.fromEntries(visits.map((v) => [v, v]))}
          value={chosenVisits}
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
      </div>}
    </ListRow>;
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
    return <div className={'dq-qp-group '
      + (inner ? 'inner' : 'rt-panel-card')}>
      {group.group.length > 0 && <ul className="dq-rows">
        {group.group.map((item, i) => <React.Fragment key={i}>
          {i > 0 && <li className="dq-qp-join">
            <Select
              appearance="button"
              multiple={false}
              options={{
                and: t('and', {ns: 'dataquery'}),
                or: t('or', {ns: 'dataquery'}),
              }}
              value={[group.operator]}
              onChange={(chosen) => edit((root) => {
                groupAt(root, path).operator = chosen[0] as 'and' | 'or';
              })}
            />
          </li>}
          {item instanceof QueryGroup
            ? <li>{groupEditor(item, [...path, i])}</li>
            : condition(item, [...path, i])}
        </React.Fragment>)}
      </ul>}
      {adding === key ? picker(path) : <div className="dq-qp-actions">
        <Button display="quiet" onClick={() => {
          setSearch('');
          setOpened(null);
          setAdding(key);
        }}>
          <Icon name="add" />
          {t('Condition', {ns: 'dataquery'})}
        </Button>
        {!inner && <Button display="quiet"
          onClick={() => {
            // Open a new group's field search
            edit((root) => root.addGroup());
            setSearch('');
            setOpened(null);
            setAdding(String(group.group.length));
          }}>
          <Icon name="add" />
          {t('Group', {ns: 'dataquery'})}
        </Button>}
        {inner && group.group.length !== 1 && <Button display="quiet"
          onClick={() => remove(path)}>
          {t('Remove this group', {ns: 'dataquery'})}
        </Button>}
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
