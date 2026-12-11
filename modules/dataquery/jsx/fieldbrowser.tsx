import React, {ReactNode, useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import Toggle from 'jsx/Toggle';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import {APIQueryField, FullDictionary, FieldDictionary} from './types';
import {stripHTML, shortName} from './getdictionarydescription';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import '../css/fieldbrowser.css';

// A field from the dictionary, with its module and category
export type DictionaryField = {
  module: string,
  category: string,
  field: string,
  dict: FieldDictionary,
};

/**
 * A field's description, then its name and where it comes from in a
 * smaller line, for a list of fields
 *
 * @param {object} props - React props
 * @param {string} props.description - the field's description
 * @param {string} props.name - the field's name
 * @param {string} props.where - its category, such as its instrument
 * @returns {React.ReactElement} - the text
 */
export function FieldText(props: {
  description: string,
  name: string,
  where?: string,
}) {
  return <span className="dq-fb-text">
    <span className="dq-fb-label">{props.description || props.name}</span>
    <span className="dq-fb-meta">
      <span className="dq-fb-name">{props.name}</span>
      {props.where && <span className="dq-fb-where">{props.where}</span>}
    </span>
  </span>;
}

// The most fields the list shows at once; a search narrows the rest
const SHOWN = 200;

// A field's module, category and name
type FieldKey = {module: string, category: string, field: string};

/**
 * Whether two fields are the same field
 *
 * @param {FieldKey} a - a field
 * @param {FieldKey} b - another field
 * @returns {boolean} - true if they are the same
 */
function sameField(a: FieldKey, b: FieldKey): boolean {
  return a.module === b.module && a.category === b.category
    && a.field === b.field;
}

/**
 * Every field of the modules loaded so far, in category order
 *
 * @param {CategoriesAPIReturn} categories - every module and category
 * @param {FullDictionary} fulldictionary - the modules loaded so far
 * @returns {DictionaryField[]} - the fields
 */
export function useDictionaryFields(
  categories: CategoriesAPIReturn,
  fulldictionary: FullDictionary,
): DictionaryField[] {
  return useMemo(() => {
    const fields: DictionaryField[] = [];
    Object.entries(categories.categories).forEach(([module, cats]) => {
      Object.keys(cats).forEach((cat) => {
        const dict = fulldictionary[module]?.[cat] || {};
        Object.entries(dict).forEach(([field, fieldDict]) => {
          fields.push({module, category: cat, field, dict: fieldDict});
        });
      });
    });
    return fields;
  }, [categories, fulldictionary]);
}

/**
 * The field browser in the results table's side panel. Fields are found by
 * searching every loaded module, or by choosing a category, and are added or
 * removed with one click. The selected fields keep their order and their
 * visits.
 *
 * @param {object} props - React props
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {FullDictionary} props.fulldictionary - the modules loaded so far
 * @param {APIQueryField[]} props.selected - the selected fields
 * @param {string[]} props.allVisits - every visit of the study
 * @param {string[]} props.defaultVisits - the visits new fields get, when
 *                                         they are limited
 * @param {function} props.onChangeDefaultVisits - sets the visits new fields get
 * @param {function} props.setSelected - sets the selected fields
 * @param {ReactNode} props.footer - shown below the lists, such as a button
 *                                   to run the query
 * @returns {React.ReactElement} - the field browser
 */
function FieldBrowser(props: {
  categories: CategoriesAPIReturn,
  fulldictionary: FullDictionary,
  selected: APIQueryField[],
  allVisits: string[],
  defaultVisits: string[],
  onChangeDefaultVisits: (visits: string[]) => void,
  setSelected: (fields: APIQueryField[]) => void,
  footer?: ReactNode,
}) {
  const {t} = useTranslation('dataquery');
  const [tab, setTab] = useState<'add' | 'selected'>('add');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [limitVisits, setLimitVisits] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);

  const modules = Object.keys(props.categories.modules);
  const loaded = modules.filter((m) => props.fulldictionary[m]).length;

  const everyField = useDictionaryFields(
    props.categories,
    props.fulldictionary
  );

  const needle = search.trim().toLowerCase();
  const matches = everyField.filter((f) => {
    if (category !== '' && f.module + '/' + f.category !== category) {
      return false;
    }
    return needle === ''
      || f.field.toLowerCase().includes(needle)
      || f.dict.description.toLowerCase().includes(needle);
  });
  const browsing = needle !== '' || category !== '';

  /**
   * The visits a field gets when it is added
   *
   * @param {FieldDictionary} dict - the field's dictionary
   * @returns {string[]|undefined} - the visits, or none for a candidate field
   */
  const visitsFor = (dict: FieldDictionary): string[] | undefined => {
    if (dict.scope !== 'session' || !dict.visits) {
      return undefined;
    }
    return limitVisits
      ? dict.visits.filter((v) => props.defaultVisits.includes(v))
      : [...dict.visits];
  };

  /**
   * The dictionary of a selected field, if its module has loaded
   *
   * @param {APIQueryField} field - the field
   * @returns {FieldDictionary|null} - its dictionary
   */
  const dictOf = (field: APIQueryField): FieldDictionary | null =>
    props.fulldictionary[field.module]?.[field.category]?.[field.field]
    || null;

  /**
   * Adds a field, or removes it if it is already selected
   *
   * @param {DictionaryField} f - the field
   * @returns {void}
   */
  const toggle = (f: DictionaryField) => {
    if (props.selected.some((s) => sameField(s, f))) {
      props.setSelected(props.selected.filter((s) => !sameField(s, f)));
    } else {
      props.setSelected([...props.selected, {
        module: f.module,
        category: f.category,
        field: f.field,
        visits: visitsFor(f.dict),
      }]);
    }
  };

  /**
   * Adds every field the list shows
   *
   * @returns {void}
   */
  const addShown = () => {
    const toAdd = matches
      .filter((f) => !props.selected.some((s) => sameField(s, f)))
      .map((f) => ({
        module: f.module,
        category: f.category,
        field: f.field,
        visits: visitsFor(f.dict),
      }));
    props.setSelected([...props.selected, ...toAdd]);
  };

  /**
   * Removes every field the list shows
   *
   * @returns {void}
   */
  const removeShown = () => props.setSelected(props.selected.filter(
    (s) => !matches.some((f) => sameField(s, f))
  ));

  /**
   * Gives every selected visit field the visits new fields get
   *
   * @returns {void}
   */
  const applyVisits = () => props.setSelected(props.selected.map((s) => {
    const dict = dictOf(s);
    if (!dict || dict.scope !== 'session' || !dict.visits) {
      return s;
    }
    return {
      ...s,
      visits: dict.visits.filter((v) => props.defaultVisits.includes(v)),
    };
  }));

  /**
   * Sets the visits of one selected field
   *
   * @param {number} i - the field's position
   * @param {string[]} visits - the visits
   * @returns {void}
   */
  const setVisits = (i: number, visits: string[]) => {
    const next = [...props.selected];
    next[i] = {...next[i], visits};
    props.setSelected(next);
  };

  /**
   * Moves the dragged field to a new position
   *
   * @param {number} to - the position it lands on
   * @returns {void}
   */
  const moveTo = (to: number) => {
    if (dragging === null || dragging === to) {
      return;
    }
    const next = [...props.selected];
    const [moved] = next.splice(dragging, 1);
    next.splice(to, 0, moved);
    setDragging(to);
    props.setSelected(next);
  };

  const categoryOptions: {[key: string]: string} = {};
  const categoryGroups: {label: string, options: string[]}[] = [];
  Object.entries(props.categories.categories).forEach(([module, cats]) => {
    const keys = Object.entries(cats).map(([cat, label]) => {
      categoryOptions[module + '/' + cat] = label as string;
      return module + '/' + cat;
    });
    if (keys.length > 0) {
      categoryGroups.push({
        label: props.categories.modules[module],
        options: keys,
      });
    }
  });
  const visitOptions: {[visit: string]: string} = {};
  props.allVisits.forEach((v) => {
    visitOptions[v] = v;
  });
  const sessionSelected = props.selected.filter(
    (s) => dictOf(s)?.scope === 'session'
  ).length;

  const addTab = <div className="dq-fb-add">
    <div className="dq-fb-find">
      <Textbox search
        value={search}
        onChange={setSearch}
        label={t('Search fields', {ns: 'dataquery'})}
        placeholder={t('Name or description', {ns: 'dataquery'})}
        clearLabel={t('Clear search', {ns: 'dataquery'})}
      />
      <Select
        multiple={false}
        options={categoryOptions}
        groups={categoryGroups}
        clearable
        value={category === '' ? [] : [category]}
        label={t('Category', {ns: 'dataquery'})}
        placeholder={t('All categories', {ns: 'dataquery'})}
        searchPlaceholder={t('Search categories', {ns: 'dataquery'})}
        clearLabel={t('All categories', {ns: 'dataquery'})}
        onChange={(chosen) => setCategory(chosen[0] || '')}
      />
    </div>
    <div className="dq-fb-visits">
      <Toggle
        name="limitVisits"
        checked={limitVisits}
        onChange={setLimitVisits}
        label={t('Limit new fields to chosen visits', {ns: 'dataquery'})}
      />
      {limitVisits && <div className="dq-fb-visits-choice">
        <Select
          mono
          options={visitOptions}
          value={props.defaultVisits}
          label={t('Visits for new fields', {ns: 'dataquery'})}
          searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
          selectLabel={t('Select All', {ns: 'dataquery'})}
          deselectLabel={t('Deselect All', {ns: 'dataquery'})}
          onChange={props.onChangeDefaultVisits}
        />
        <Button display="secondary"
          disabled={sessionSelected === 0}
          onClick={applyVisits}>
          {t('Apply to selected fields', {ns: 'dataquery'})}
        </Button>
      </div>}
    </div>
    {loaded < modules.length && <p className="dq-fb-note" aria-live="polite">
      {t('Loading fields: {{loaded}} of {{total}} modules', {
        ns: 'dataquery', loaded, total: modules.length,
      })}
    </p>}
    {browsing ? <>
      <div className="dq-fb-list-head">
        <span>
          {matches.length === 1
            ? t('1 field', {ns: 'dataquery'})
            : t('{{count}} fields', {ns: 'dataquery', count: matches.length})}
        </span>
        <Button display="quiet" onClick={addShown}>
          {t('Add all', {ns: 'dataquery'})}
        </Button>
        <Button display="quiet" onClick={removeShown}>
          {t('Remove all', {ns: 'dataquery'})}
        </Button>
      </div>
      <ul className="dq-fb-list">
        {matches.slice(0, SHOWN).map((f) => {
          const on = props.selected.some((s) => sameField(s, f));
          return <li key={f.module + '/' + f.category + '/' + f.field}>
            <button type="button"
              className={'dq-fb-field' + (on ? ' on' : '')}
              aria-pressed={on}
              onClick={() => toggle(f)}>
              <span className="dq-fb-mark">
                <Icon name={on ? 'check' : 'add'} />
              </span>
              <span className="dq-fb-text">
                <span className="dq-fb-name">
                  {shortName(f.category, f.field)}
                </span>
                <span className="dq-fb-desc">
                  {stripHTML(f.dict.description)}
                </span>
                {category === '' && <span className="dq-fb-where">
                  {categoryOptions[f.module + '/' + f.category]}
                </span>}
              </span>
            </button>
          </li>;
        })}
      </ul>
      {matches.length > SHOWN && <p className="dq-fb-note">
        {t('Showing {{shown}} of {{count}}. Search to narrow the list.', {
          ns: 'dataquery', shown: SHOWN, count: matches.length,
        })}
      </p>}
    </> : <p className="dq-fb-note">
      {t('Search the fields, or choose a category.', {ns: 'dataquery'})}
    </p>}
  </div>;

  const selectedTab = <div className="dq-fb-selected">
    <div className="dq-fb-list-head">
      <span>
        {t('Drag a field to change its column.', {ns: 'dataquery'})}
      </span>
      <Button display="quiet"
        title={t('Remove every field', {ns: 'dataquery'})}
        aria-label={t('Remove every field', {ns: 'dataquery'})}
        disabled={props.selected.length === 0}
        onClick={() => props.setSelected([])}>
        <Icon name="close" />
      </Button>
    </div>
    <ul className="dq-fb-list">
      {props.selected.map((s, i) => {
        const dict = dictOf(s);
        const visits = dict?.scope === 'session' && dict.visits
          ? dict.visits : null;
        const options: {[visit: string]: string} = {};
        (visits || []).forEach((v) => {
          options[v] = v;
        });
        return <li key={s.module + '/' + s.category + '/' + s.field}
          className={'dq-fb-chosen' + (dragging === i ? ' dragging' : '')}
          draggable
          onDragStart={() => setDragging(i)}
          onDragEnter={() => moveTo(i)}
          onDragOver={(e) => e.preventDefault()}
          onDragEnd={() => setDragging(null)}>
          <span className="dq-fb-text">
            <span className="dq-fb-name">
              {shortName(s.category, s.field)}
            </span>
            <span className="dq-fb-desc">
              {stripHTML(dict?.description || '')}
            </span>
            <span className="dq-fb-where">
              {categoryOptions[s.module + '/' + s.category]}
            </span>
          </span>
          <Button display="quiet"
            title={t('Remove {{field}}', {ns: 'dataquery', field: s.field})}
            aria-label={t('Remove {{field}}',
              {ns: 'dataquery', field: s.field})}
            onClick={() => props.setSelected(
              props.selected.filter((_, j) => j !== i)
            )}>
            <Icon name="close" />
          </Button>
          {visits && <div className="dq-fb-chosen-visits">
            <Select
              mono
              options={options}
              value={s.visits || visits}
              label={t('Visits', {ns: 'loris'})}
              searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
              selectLabel={t('Select All', {ns: 'dataquery'})}
              deselectLabel={t('Deselect All', {ns: 'dataquery'})}
              onChange={(chosen) => setVisits(i, chosen)}
            />
          </div>}
        </li>;
      })}
    </ul>
    {props.selected.length === 0 && <p className="dq-fb-note">
      {t('No fields yet.', {ns: 'dataquery'})}
    </p>}
  </div>;

  return <div className="dq-fb">
    <div className="dq-fb-tabs" role="tablist">
      <button type="button" role="tab"
        aria-selected={tab === 'add'}
        onClick={() => setTab('add')}>
        {t('Add fields', {ns: 'dataquery'})}
      </button>
      <button type="button" role="tab"
        aria-selected={tab === 'selected'}
        onClick={() => setTab('selected')}>
        {t('Selected', {ns: 'dataquery'})}
        <span className="dq-fb-count">{props.selected.length}</span>
      </button>
    </div>
    <div className="dq-fb-body" role="tabpanel">
      {tab === 'add' ? addTab : selectedTab}
    </div>
    {props.footer && <div className="dq-fb-footer">{props.footer}</div>}
  </div>;
}

export default FieldBrowser;
