import React, {ReactNode, useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import Toggle from 'jsx/Toggle';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import Tooltip from 'jsx/Tooltip';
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

/**
 * A row in one of the side panels' lists of fields or queries
 *
 * The row is a button showing what the item is, with its name and a few
 * details under it, and the item's tools at the end. A row that adds or
 * removes an item is shaded while the item is chosen.
 *
 * @param {object} props - React props
 * @param {ReactNode} props.title - what the item is
 * @param {string} props.name - the item's name in the data, if it has one
 * @param {ReactNode[]} props.meta - details shown after the name
 * @param {boolean} props.selected - whether the item is chosen, for a row
 *                                   that adds or removes it
 * @param {string} props.hint - what clicking the row does
 * @param {function} props.onClick - callback to call when the row is clicked
 * @param {ReactNode} props.tools - buttons and menus at the row's end
 * @param {ReactNode} props.children - shown under the row, across its width
 * @returns {React.ReactElement} - the row
 */
export function ListRow(props: {
  title: ReactNode,
  name?: string,
  meta?: ReactNode[],
  selected?: boolean,
  hint?: string,
  onClick: () => void,
  tools?: ReactNode,
  children?: ReactNode,
}) {
  const meta = (props.meta || []).filter((m) => !!m);
  return <li className={'dq-row' + (props.selected ? ' selected' : '')}>
    <button type="button" className="dq-row-main"
      title={props.hint}
      aria-pressed={props.selected}
      onClick={props.onClick}>
      <span className="dq-fb-text">
        <span className="dq-fb-label">{props.title}</span>
        {(props.name || meta.length > 0) && <span className="dq-fb-meta">
          {props.name && <span className="dq-fb-name">{props.name}</span>}
          {meta.map((m, i) => <span key={i}>{m}</span>)}
        </span>}
      </span>
    </button>
    {props.tools && <div className="dq-row-tools">{props.tools}</div>}
    {props.children}
  </li>;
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
 * The field browser in the results table's side panel: one card for each
 * category, such as an instrument, that opens to list its fields with a
 * checkbox each. A search or the chosen-only switch narrows every card at
 * once. Each chosen visit field has its own visits, and a card can set the
 * visits of all its chosen fields together. New fields can be limited to
 * chosen visits for the whole panel.
 *
 * @param {object} props - React props
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {FullDictionary} props.fulldictionary - the modules loaded so far
 * @param {APIQueryField[]} props.selected - the selected fields
 * @param {function} props.setSelected - sets the selected fields
 * @param {string[]} props.allVisits - every visit of the study
 * @param {string[]} props.defaultVisits - the visits new fields get
 * @param {function} props.onChangeDefaultVisits - sets the visits new
 *                                                 fields get
 * @param {ReactNode} props.footer - shown below the cards, such as a button
 *                                   to run the query
 * @returns {React.ReactElement} - the field browser
 */
function FieldBrowser(props: {
  categories: CategoriesAPIReturn,
  fulldictionary: FullDictionary,
  selected: APIQueryField[],
  setSelected: (fields: APIQueryField[]) => void,
  allVisits: string[],
  defaultVisits: string[],
  onChangeDefaultVisits: (visits: string[]) => void,
  footer?: ReactNode,
}) {
  const {t} = useTranslation('dataquery');
  const [search, setSearch] = useState('');
  const [onlyChosen, setOnlyChosen] = useState(false);
  // The cards chosen in the category menu, as module/category
  const [shownCards, setShownCards] = useState<string[]>([]);
  // The cards opened by hand
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const modules = Object.keys(props.categories.modules);
  const loaded = modules.filter((m) => props.fulldictionary[m]).length;

  const everyField = useDictionaryFields(
    props.categories,
    props.fulldictionary
  );
  const byCard = useMemo(() => {
    const cards = new Map<string, DictionaryField[]>();
    everyField.forEach((f) => {
      const key = f.module + '/' + f.category;
      cards.set(key, [...(cards.get(key) || []), f]);
    });
    return cards;
  }, [everyField]);

  const needle = search.trim().toLowerCase();
  const narrowing = needle !== '' || onlyChosen;

  /**
   * Whether a field is selected
   *
   * @param {FieldKey} f - the field
   * @returns {boolean} - true if it is
   */
  const isChosen = (f: FieldKey) => props.selected.some((s) => sameField(s, f));

  /**
   * Whether the search and the chosen-only switch leave a field in its card
   *
   * @param {DictionaryField} f - the field
   * @returns {boolean} - true if it stays
   */
  const shows = (f: DictionaryField) => (!onlyChosen || isChosen(f))
    && (needle === ''
      || f.field.toLowerCase().includes(needle)
      || f.dict.description.toLowerCase().includes(needle));

  /**
   * The dictionary of a selected field, if its module has loaded
   *
   * @param {APIQueryField} field - the field
   * @returns {FieldDictionary|null} - its dictionary
   */
  const dictOf = (field: APIQueryField): FieldDictionary | null =>
    props.fulldictionary[field.module]?.[field.category]?.[field.field]
    || null;

  // Whether new fields are limited to some of the study's visits
  const limited = props.allVisits.some(
    (v) => !props.defaultVisits.includes(v)
  );

  /**
   * The visits a field gets when it is added: the visits for new fields
   * when they are limited, or else those its card's chosen fields share,
   * or else every visit
   *
   * @param {DictionaryField} f - the field
   * @returns {string[]|undefined} - the visits, or none for a candidate field
   */
  const visitsFor = (f: DictionaryField): string[] | undefined => {
    if (f.dict.scope !== 'session' || !f.dict.visits) {
      return undefined;
    }
    if (limited) {
      const kept = f.dict.visits.filter(
        (v) => props.defaultVisits.includes(v)
      );
      // A field with none of the chosen visits keeps all of its own
      return kept.length > 0 ? kept : [...f.dict.visits];
    }
    const kept = props.selected
      .filter((s) => s.module === f.module && s.category === f.category
        && s.visits)
      .map((s) => JSON.stringify(s.visits));
    if (kept.length > 0 && kept.every((v) => v === kept[0])) {
      const shared: string[] = JSON.parse(kept[0]);
      return f.dict.visits.filter((v) => shared.includes(v));
    }
    return [...f.dict.visits];
  };

  /**
   * Adds fields that are not selected yet
   *
   * @param {DictionaryField[]} fields - the fields
   * @returns {void}
   */
  const add = (fields: DictionaryField[]) => props.setSelected([
    ...props.selected,
    ...fields.filter((f) => !isChosen(f)).map((f) => ({
      module: f.module,
      category: f.category,
      field: f.field,
      visits: visitsFor(f),
    })),
  ]);

  /**
   * Adds a field, or removes it if it is already selected
   *
   * @param {DictionaryField} f - the field
   * @returns {void}
   */
  const toggle = (f: DictionaryField) => {
    if (isChosen(f)) {
      props.setSelected(props.selected.filter((s) => !sameField(s, f)));
    } else {
      add([f]);
    }
  };

  /**
   * Sets the visits of selected fields, each keeping only the visits it has
   *
   * @param {function} which - picks the fields to change
   * @param {string[]} visits - the visits
   * @returns {void}
   */
  const setVisits = (
    which: (field: APIQueryField) => boolean,
    visits: string[],
  ) => props.setSelected(props.selected.map((s) => {
    const dict = dictOf(s);
    if (!which(s) || !dict || dict.scope !== 'session' || !dict.visits) {
      return s;
    }
    return {...s, visits: dict.visits.filter((v) => visits.includes(v))};
  }));

  /**
   * Opens or folds a card
   *
   * @param {string} key - the card's module and category
   * @returns {void}
   */
  const toggleCard = (key: string) => setOpened((was) => {
    const now = new Set(was);
    if (now.has(key)) {
      now.delete(key);
    } else {
      now.add(key);
    }
    return now;
  });

  /**
   * The menu that sets the visits of one field, or of a card's fields
   *
   * @param {string[]} options - the visits to choose from
   * @param {string[]} value - the visits chosen
   * @param {function} onChange - called with the visits chosen
   * @returns {React.ReactElement} - the menu
   */
  const visitsMenu = (
    options: string[],
    value: string[],
    onChange: (visits: string[]) => void,
  ) => <Select
    appearance="button"
    display="count"
    options={Object.fromEntries(options.map((v) => [v, v]))}
    value={value}
    label={t('Visits', {ns: 'loris'})}
    searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
    selectLabel={t('Select All', {ns: 'dataquery'})}
    deselectLabel={t('Deselect All', {ns: 'dataquery'})}
    onChange={onChange}
  />;

  /**
   * A category's card, with its fields when it is open
   *
   * @param {string} module - the category's module
   * @param {string} category - the category
   * @param {string} label - the category's name
   * @returns {React.ReactElement|null} - the card
   */
  const card = (module: string, category: string, label: string) => {
    const key = module + '/' + category;
    if (shownCards.length > 0 && !shownCards.includes(key)) {
      return null;
    }
    const fields = byCard.get(key) || [];
    const shown = fields.filter(shows);
    if (narrowing && shown.length === 0) {
      return null;
    }
    const open = narrowing || opened.has(key);
    /**
     * Whether a selected field is one of this card's
     *
     * @param {APIQueryField} s - the field
     * @returns {boolean} - true if it is
     */
    const inCard = (s: APIQueryField) => s.module === module
      && s.category === category;
    const chosen = props.selected.filter(inCard);
    const visitDicts = chosen.map(dictOf).filter((d): d is FieldDictionary =>
      !!d && d.scope === 'session' && !!d.visits);
    const cardVisits = Array.from(new Set(
      visitDicts.flatMap((d) => d.visits || [])));
    const cardChosenVisits = Array.from(new Set(chosen.flatMap((s) => {
      const dict = dictOf(s);
      return dict?.scope === 'session' ? (s.visits || dict.visits || []) : [];
    })));
    return <section key={key} className="rt-panel-card">
      <div className="rt-record-card-head rt-panel-card-head">
        <h4 className="rt-panel-card-title">{label}</h4>
        {chosen.length > 0 && <span className="rt-record-card-count">
          {fields.length > 0
            ? t('{{chosen}} of {{total}}',
              {ns: 'dataquery', chosen: chosen.length, total: fields.length})
            : chosen.length}
        </span>}
        {chosen.length > 0 && <Tooltip
          content={t('Remove these fields', {ns: 'dataquery'})}>
          <Button display="quiet"
            aria-label={t('Remove the fields of {{label}}',
              {ns: 'dataquery', label})}
            onClick={() => props.setSelected(
              props.selected.filter((s) => !inCard(s)))}>
            <Icon name="reset" />
          </Button>
        </Tooltip>}
        {!narrowing && <Button display="quiet"
          aria-label={open
            ? t('Hide {{label}}', {ns: 'loris', label})
            : t('Show {{label}}', {ns: 'loris', label})}
          aria-expanded={open}
          onClick={() => toggleCard(key)}>
          <Icon name={open ? 'chevronUp' : 'chevronDown'} />
        </Button>}
      </div>
      {open && (fields.length === 0
        ? <p className="dq-fb-note dq-fb-card-note">
          {t('Loading the fields…', {ns: 'dataquery'})}
        </p>
        : <div className="dq-fb-card-body">
          {(cardVisits.length > 1
            || (needle === '' && shown.some((f) => !isChosen(f))))
            && <div className="dq-fb-card-tools">
              {cardVisits.length > 1 && visitsMenu(cardVisits,
                cardChosenVisits, (visits) => setVisits(inCard, visits))}
              {needle === '' && shown.some((f) => !isChosen(f)) && <Button
                display="quiet"
                onClick={() => add(shown)}>
                {t('Add all', {ns: 'dataquery'})}
              </Button>}
            </div>}
          <ul className="dq-rows">
            {shown.slice(0, SHOWN).map((f) => {
              const on = isChosen(f);
              const s = on
                ? props.selected.find((field) => sameField(field, f))
                : undefined;
              // A field with a single visit has no visits to choose from
              const visits = f.dict.scope === 'session'
                && (f.dict.visits || []).length > 1 ? f.dict.visits : null;
              const name = shortName(f.category, f.field);
              return <ListRow key={f.field}
                title={stripHTML(f.dict.description) || name}
                name={name}
                selected={on}
                onClick={() => toggle(f)}
                tools={s && visits && visitsMenu(visits, s.visits || visits,
                  (chosenVisits) => setVisits(
                    (field) => sameField(field, f), chosenVisits))}
              />;
            })}
          </ul>
          {shown.length > SHOWN && <p className="dq-fb-note">
            {t('Showing {{shown}} of {{count}}. Search to narrow the list.', {
              ns: 'dataquery', shown: SHOWN, count: shown.length,
            })}
          </p>}
        </div>)}
    </section>;
  };

  const cards = Object.entries(props.categories.categories).flatMap(
    ([module, cats]) => Object.entries(cats).map(
      ([category, label]) => card(module, category, label as string)
    )
  ).filter((c) => c !== null);

  // The fields the search and the category menu leave
  const matches = everyField.filter((f) => shows(f) && (shownCards.length === 0
    || shownCards.includes(f.module + '/' + f.category)));
  const chosenVisitFields = props.selected.filter((s) => {
    const dict = dictOf(s);
    return dict && dict.scope === 'session' && dict.visits;
  }).length;

  const categoryOptions: {[key: string]: string} = {};
  const categoryGroups: {label: string, options: string[]}[] = [];
  Object.entries(props.categories.categories).forEach(([module, cats]) => {
    const keys = Object.entries(cats).map(([category, label]) => {
      categoryOptions[module + '/' + category] = label as string;
      return module + '/' + category;
    });
    if (keys.length > 0) {
      categoryGroups.push({
        label: props.categories.modules[module],
        options: keys,
      });
    }
  });

  return <div className="dq-fb rt-panel-cards">
    <div className="dq-fb-find">
      <div className="dq-fb-search">
        <Textbox search
          value={search}
          onChange={setSearch}
          label={t('Search fields', {ns: 'dataquery'})}
          placeholder={t('Name or description', {ns: 'dataquery'})}
          clearLabel={t('Clear search', {ns: 'dataquery'})}
        />
        <Select
          options={categoryOptions}
          groups={categoryGroups}
          clearable
          value={shownCards}
          label={t('Category', {ns: 'dataquery'})}
          placeholder={t('All categories', {ns: 'dataquery'})}
          searchPlaceholder={t('Search categories', {ns: 'dataquery'})}
          selectLabel={t('Select All', {ns: 'dataquery'})}
          deselectLabel={t('Deselect All', {ns: 'dataquery'})}
          clearLabel={t('All categories', {ns: 'dataquery'})}
          onChange={(chosen) => {
            // A card picked from the menu opens
            setOpened(new Set([...opened,
              ...chosen.filter((key) => !shownCards.includes(key))]));
            setShownCards(chosen);
          }}
        />
      </div>
      <div className="dq-fb-tools">
        <Toggle
          name="onlyChosen"
          checked={onlyChosen}
          onChange={setOnlyChosen}
          label={t('Show only chosen fields', {ns: 'dataquery'})}
        />
        {props.selected.length > 0 && <Tooltip
          content={t('Remove every field', {ns: 'dataquery'})}>
          <Button display="quiet"
            aria-label={t('Remove every field', {ns: 'dataquery'})}
            onClick={() => props.setSelected([])}>
            <Icon name="reset" />
          </Button>
        </Tooltip>}
      </div>
      <div className="dq-fb-tools">
        <Select
          appearance="button"
          display="count"
          options={Object.fromEntries(props.allVisits.map((v) => [v, v]))}
          value={props.defaultVisits}
          label={t('Visits for new fields', {ns: 'dataquery'})}
          searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
          selectLabel={t('Select All', {ns: 'dataquery'})}
          deselectLabel={t('Deselect All', {ns: 'dataquery'})}
          onChange={props.onChangeDefaultVisits}
        />
        {chosenVisitFields > 0 && <Button display="quiet"
          onClick={() => setVisits(() => true, props.defaultVisits)}>
          {t('Apply to chosen fields', {ns: 'dataquery'})}
        </Button>}
      </div>
      {needle !== '' && <div className="dq-fb-tools">
        <span className="dq-fb-note">
          {matches.length === 1
            ? t('1 field', {ns: 'dataquery'})
            : t('{{count}} fields', {ns: 'dataquery', count: matches.length})}
        </span>
        <span>
          {matches.some((f) => !isChosen(f)) && <Button display="quiet"
            onClick={() => add(matches)}>
            {t('Add all', {ns: 'dataquery'})}
          </Button>}
          {matches.some(isChosen) && <Button display="quiet"
            onClick={() => props.setSelected(props.selected.filter(
              (s) => !matches.some((f) => sameField(f, s))))}>
            {t('Remove all', {ns: 'dataquery'})}
          </Button>}
        </span>
      </div>}
      {loaded < modules.length && <p className="dq-fb-note" aria-live="polite">
        {t('Loading fields: {{loaded}} of {{total}} modules', {
          ns: 'dataquery', loaded, total: modules.length,
        })}
      </p>}
    </div>
    {cards}
    {(narrowing || shownCards.length > 0) && cards.length === 0
      && <p className="rt-panel-note">
        {onlyChosen && needle === ''
          ? t('No fields yet.', {ns: 'dataquery'})
          : t('No fields match.', {ns: 'dataquery'})}
      </p>}
    {props.footer && <div className="dq-fb-footer">{props.footer}</div>}
  </div>;
}

export default FieldBrowser;
