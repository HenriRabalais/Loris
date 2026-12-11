import React, {useState, useEffect, useRef} from 'react';
import Select from 'jsx/Select';
import Textbox from 'jsx/Textbox';
import '../css/definefields.css';
import getDictionaryDescription from './getdictionarydescription';
import Toggle from 'jsx/Toggle';
import Button from 'jsx/Button';
import {FullDictionary, FieldDictionary, DictionaryCategory} from './types';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import {APIQueryField, VisitOption} from './types';
import {useTranslation} from 'react-i18next';
/**
 * Displays a single field to be selected for querying
 *
 * @param {object} props - react props
 * @param {APIQueryField?} props.selected - the selected field
 * @param {boolean} props.scrollTo - If true, scroll to this element on load.
 * @param {function} props.resetScrollTo - reset the scrollTo effect
 * @param {FieldDictionary} props.value - The dictionary for this field
 * @param {string} props.module - the module containing this field
 * @param {string} props.category - The category of this field
 * @param {string} props.item - The field name
 * @param {function} props.onFieldToggle - callback when the item is clicked
 * @param {function} props.onChangeVisitList - callback when the selected visits are changed for this item.
 * @param {string[]} props.defaultVisits - The default visits when the field is added
 * @param {boolean} props.inheritDefaultVisits - Whether a newly added field starts
 *                                               on the default visits or on all of
 *                                               the visits it has data for
 * @returns {React.ReactElement} - A single field
 */
function QueryField(props: {
    selected: APIQueryField|undefined,
    scrollTo: boolean,
    resetScrollTo: () => void,
    value: FieldDictionary,
    module:string
    category:string
    item: string,
    onFieldToggle: (
        module: string,
        category: string,
        field: string,
        visits: string[]
    ) => void,
    onChangeVisitList: (
        module: string,
        category: string,
        field: string,
        visits: string[]
    ) => void,
    defaultVisits: string[],
    inheritDefaultVisits: boolean,
}) {
  const {t} = useTranslation('dataquery');
  const item=props.item;
  const className = props.selected ?
    'list-group-item active' :
    'list-group-item';
  const value=props.value;
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.scrollTo == true && scrollRef.current !== null) {
      scrollRef.current.scrollIntoView({
        behavior: 'smooth',
      });
      props.resetScrollTo();
    }
  }, [props.scrollTo]);
  let visits;
  let selectedVisits: string[];
  if (value.scope === 'session') {
    const selectOptions: string[] = value.visits || [];
    if (props.selected && (typeof props.selected.visits !== 'undefined')) {
      selectedVisits = props.selected.visits;
    } else if (props.inheritDefaultVisits) {
      selectedVisits = selectOptions.filter((visit: string) => {
        return props.defaultVisits.includes(visit);
      });
    } else {
      selectedVisits = selectOptions;
    }
    if (props.selected) {
      const visitOptions: {[visit: string]: string} = {};
      selectOptions.forEach((visit: string) => {
        visitOptions[visit] = visit;
      });
      visits = <div className="dqt-field-visit-select"
        onClick={(e) => e.stopPropagation()}>
        <Select
          mono
          options={visitOptions}
          value={selectedVisits}
          label={t('Visits', {ns: 'loris'})}
          searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
          selectLabel={t('Select All', {ns: 'dataquery'})}
          deselectLabel={t('Deselect All', {ns: 'dataquery'})}
          emptyMessage={t('No options', {ns: 'loris'})}
          onChange={(newvisits) => props.onChangeVisitList(
            props.module,
            props.category,
            item,
            newvisits,
          )}
        />
      </div>;
    }
  }
  const download = value.type == 'URI' ?
    <i className="fas fa-download" /> : null;
  return (
    <div className={className}
      ref={scrollRef}
      style={{
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '12px',
        marginBottom: '4px',
      }}
      onClick={() => props.onFieldToggle(
        props.module,
        props.category,
        item,
        selectedVisits,
      )}>
      <dl className="dqt-field-text">
        <dt className="dqt-field-name">{item}</dt>
        <dd
          style={{wordBreak: 'break-word'}}
        >{value.description} {download}</dd>
      </dl>
      {visits}
    </div>);
}
/**
 * Render the define fields tab
 *
 * @param {object} props - React props
 * @param {APIQueryField[]} props.selected - The currently selected fields
 * @param {function} props.setSelected - Function to set the currently selected fields
 * @param {function} props.onCategoryChange - Callback when the selected category changes
 * @param {function} props.onFieldToggle - Callback when an item is clicked in the field list
 * @param {function} props.onChangeVisitList - Callback when the visits are changed for a field
 * @param {function} props.onChangeDefaultVisits - Callback when the default visits are changed
 * @param {function} props.onAddAll - Callback when the "Add All" button is clicked
 * @param {function} props.onRemoveAll - Callback when the "Remove All" button is clicked
 * @param {function} props.onClearAll - Callback when the "Clear All" button is clicked
 * @param {string} props.module - The module of the currently selected category
 * @param {string} props.category - The currently selected category
 * @param {FullDictionary} props.fulldictionary - The dictionary of all elements
 * @param {function} props.removeField - callback to remove a single field
 * @param {string[]} props.defaultVisits - The default visits
 * @param {DictionaryCategory} props.displayedFields - The category currently selected to display
 * @param {CategoriesAPIReturn} props.allCategories - all categories that exist
 * @param {string[]} props.allVisits - All (non-phantom) visits for this LORIS instance
 * @param {string} props.layout - 'page' for the picker beside the selected
 *                                fields, 'panel' for the two stacked in a
 *                                side panel
 * @returns {React.ReactElement} - The Define Fields page
 */
function DefineFields(props: {
    layout?: 'page' | 'panel',
    selected: APIQueryField[],
    onCategoryChange: (module: string, category: string) => void,
    setSelected: (newselected: APIQueryField[]) => void,
    fulldictionary: FullDictionary,
    displayedFields: DictionaryCategory,
    removeField: (module: string, item: string, field: string) => void,
    onClearAll: () => void,
    defaultVisits: string[],
    allCategories: CategoriesAPIReturn,
    allVisits: string[],
    onChangeDefaultVisits: (newvisits: readonly VisitOption[]) => void,
    module: string,
    category: string,
    onRemoveAll: (removeelements: APIQueryField[]) => void,
    onAddAll: (elements: APIQueryField[]) => void,
    onChangeVisitList: (
        module: string,
        category: string,
        field: string,
        visits: string[]
    ) => void,
    onFieldToggle: (
        module: string,
        category: string,
        field: string,
        visits: string[]
    ) => void,
}) {
  const {t} = useTranslation('dataquery');
  const [activeFilter, setActiveFilter] = useState('');
  const [inheritVisits, setInheritVisits] = useState<boolean>(true);
  const [zoomTo, setZoomTo] = useState<string|null>(null);
  /**
   * Set every selected field to the default visits it has data for.
   *
   * This acts once, on the fields that are already selected, rather than
   * standing between the default visits and every future change.
   *
   * @returns {void}
   */
  const applyVisitsToSelected = () => {
    let modifiedvisits = false;
    props.selected.forEach( (field: APIQueryField) => {
      // Valid visits according to the dictionary
      const category = props.fulldictionary[field.module][field.category];
      const dict = category[field.field];
      if (dict.scope == 'candidate') {
        return;
      }
      if (typeof dict.visits !== 'undefined') {
        const newvisits = dict.visits.filter((visit) => {
          return props.defaultVisits.includes(visit);
        });
        field.visits = newvisits;
        modifiedvisits = true;
      }
    });
    if (modifiedvisits) {
      props.setSelected([...props.selected]);
    }
  };
  const displayed: string[] = Object.keys(
    props.displayedFields || {}
  ).filter((value) => {
    if (activeFilter === '') {
      // No filter set
      return true;
    }
    // Filter with a case insensitive comparison to either the description or
    // the field name displayed to the user
    const lowerFilter = activeFilter.toLowerCase();
    const desc = props.displayedFields[value].description;
    return (value.toLowerCase().includes(lowerFilter)
        || desc.toLowerCase().includes(lowerFilter));
  });
  const fields = displayed.map((item: string) => {
    /**
     * Return true if this element equals
     * the selected.
     *
     * @param {APIQueryField} element - The element
     * @returns {boolean} - true if equal
     */
    const equalField = (element: APIQueryField) => {
      return (element.module == props.module
              && element.category === props.category
              && element.field == item);
    };
    const selobj = props.selected.find(equalField);
    return <QueryField
      scrollTo={item == zoomTo}
      resetScrollTo={() => setZoomTo(null)}
      key={item}
      item={item}
      value={props.displayedFields[item]}
      selected={selobj}
      module={props.module}
      category={props.category}
      onFieldToggle={props.onFieldToggle}
      onChangeVisitList={props.onChangeVisitList}
      defaultVisits={props.defaultVisits}
      inheritDefaultVisits={inheritVisits}
    />;
  });
  /**
   * Add all items from the selected category to selected fields
   *
   * @returns {void}
   */
  const addAll = () => {
    const toAdd = displayed.map((item) => {
      const dict = props.displayedFields[item];
      const retObj: APIQueryField = {
        module: props.module,
        category: props.category,
        field: item,
      };
      // Only include defined visits which intersect
      // with the default ones, convert to the react-select
      // format used internally.
      if (dict.visits) {
        retObj['visits'] = dict.visits.filter((visit) => {
          return props.defaultVisits.includes(visit);
        });
      }
      return retObj;
    });
    props.onAddAll(toAdd);
  };
  /**
   * Removes all items from the currently selected category
   *
   * @returns {void}
   */
  const removeAll = () => {
    const toRemove = displayed.map((item) => {
      const dict = props.displayedFields[item];
      return {
        module: props.module,
        category: props.category,
        field: item,
        dictionary: dict,
      };
    });
    props.onRemoveAll(toRemove);
  };
  const categoryOptions: {[key: string]: string} = {};
  const categoryGroups: {label: string, options: string[]}[] = [];
  Object.entries(props.allCategories.categories).forEach(
    ([module, categories]) => {
      const keys: string[] = [];
      Object.entries(categories).forEach(([category, label]) => {
        const key = module + '/' + category;
        categoryOptions[key] = label as string;
        keys.push(key);
      });
      if (keys.length > 0) {
        categoryGroups.push({
          label: props.allCategories.modules[module],
          options: keys,
        });
      }
    }
  );

  let fieldList: React.ReactElement = (<>
    <div className="dqt-toolbar-filter">
      <Textbox search value="" disabled
        label={t('Filter', {ns: 'dataquery'})}
        onChange={() => undefined} />
    </div>
    <div className="dqt-toolbar-visits">
      <Select options={{}} value={[]}
        disabled
        label={t('Visits', {ns: 'loris'})}
        onChange={() => undefined} />
    </div>
    <div className="dqt-toolbar-actions">
      <Button display="secondary" disabled>
        {t('Add all', {ns: 'dataquery'})}
      </Button>
      <Button display="secondary" disabled>
        {t('Remove all', {ns: 'dataquery'})}
      </Button>
    </div>
  </>);
  if (props.category) {
    // Put into a short variable name for line length
    const mCategories = props.allCategories.categories[props.module];
    const cname = mCategories[props.category];
    let defaultVisits;
    if (props.defaultVisits) {
      // Visits the fields in this category actually carry data for, so they
      // can be listed ahead of the rest of the instance's visits.
      const categoryVisits: string[] = [];
      Object.values(props.displayedFields || {}).forEach((dict) => {
        if (dict.scope !== 'session' || !dict.visits) {
          return;
        }
        dict.visits.forEach((visit) => {
          if (props.allVisits.includes(visit)
              && !categoryVisits.includes(visit)
          ) {
            categoryVisits.push(visit);
          }
        });
      });
      const groups = categoryVisits.length > 0
        && categoryVisits.length < props.allVisits.length ?
        [
          {
            label: t('In this category', {ns: 'dataquery'}),
            options: categoryVisits,
          },
          {
            label: t('All other visits', {ns: 'dataquery'}),
            options: props.allVisits.filter(
              (visit) => !categoryVisits.includes(visit)
            ),
          },
        ] : undefined;
      const visitOptions: {[visit: string]: string} = {};
      props.allVisits.forEach((visit) => {
        visitOptions[visit] = visit;
      });
      const inheritLabel = t('New fields use these visits',
        {ns: 'dataquery'});
      const sessionFields = props.selected.filter((field) => {
        const dict = props.fulldictionary[field.module][field.category];
        return dict[field.field].scope === 'session';
      }).length;
      defaultVisits = <div className="dqt-toolbar-visits">
        <Select
          mono
          options={visitOptions}
          value={props.defaultVisits}
          groups={groups}
          label={t('Visits', {ns: 'loris'})}
          searchPlaceholder={t('Search visits', {ns: 'dataquery'})}
          selectLabel={t('Select All', {ns: 'dataquery'})}
          deselectLabel={t('Deselect All', {ns: 'dataquery'})}
          emptyMessage={t('No options', {ns: 'loris'})}
          badge={<i
            className={'fas fa-link visit-inherit-badge'
              + (inheritVisits ? ' on' : '')}
            title={inheritLabel} />}
          footer={<div className="visit-controls">
            <Toggle
              name="inheritVisits"
              label={inheritLabel}
              checked={inheritVisits}
              onChange={setInheritVisits} />
            <Button display="secondary"
              disabled={sessionFields === 0}
              onClick={applyVisitsToSelected}>
              {sessionFields === 1 ?
                t('Apply to 1 selected field', {ns: 'dataquery'}) :
                t('Apply to {{count}} selected fields',
                  {ns: 'dataquery', count: sessionFields})}
            </Button>
          </div>}
          onChange={(visits) => props.onChangeDefaultVisits(
            visits.map((visit) => ({value: visit, label: visit}))
          )}
        />
      </div>;
    }
    fieldList = (<>
      <div className="dqt-toolbar-filter">
        <Textbox search value={activeFilter}
          label={t('Filter', {ns: 'dataquery'})}
          placeholder={t('Filter within {{category}}',
            {ns: 'dataquery', category: cname})}
          clearLabel={t('Clear filter', {ns: 'dataquery'})}
          onChange={setActiveFilter} />
      </div>
      {defaultVisits}
      <div className="dqt-toolbar-actions">
        <Button display="secondary" onClick={addAll}>
          {t('Add all', {ns: 'dataquery'})}
        </Button>
        <Button display="secondary" onClick={removeAll}>
          {t('Remove all', {ns: 'dataquery'})}
        </Button>
      </div>
    </>);
  }
  if (props.layout === 'panel') {
    return (
      <div className="dqt-panel">
        <section className="dqt-panel-selected">
          <div className="dqt-panel-heading">
            <h3>
              {t('Selected fields', {ns: 'dataquery'})}
              <span className="dqt-panel-count">{props.selected.length}</span>
            </h3>
            <Button display="quiet" onClick={props.onClearAll}>
              {t('Clear', {ns: 'loris'})}
            </Button>
          </div>
          <div className="dqt-panel-selected-list">
            <SelectedFieldList
              selected={props.selected}
              removeField={props.removeField}
              fulldictionary={props.fulldictionary}
              setSelected={props.setSelected}
              snapToView={
                (module: string, category: string, item: string) => {
                  setZoomTo(item);
                  props.onCategoryChange(module, category);
                }}
            />
          </div>
        </section>
        <section>
          <div className="dqt-toolbar">
            <div className="dqt-toolbar-category">
              <Select
                multiple={false}
                options={categoryOptions}
                value={props.category ?
                  [props.module + '/' + props.category] : []}
                groups={categoryGroups}
                label={t('Category', {ns: 'dataquery'})}
                searchPlaceholder={t('Search categories', {ns: 'dataquery'})}
                emptyMessage={t('No options', {ns: 'loris'})}
                onChange={(chosen) => {
                  if (chosen.length === 0) {
                    return;
                  }
                  const [module, category] = chosen[0].split('/');
                  props.onCategoryChange(module, category);
                }}
              />
            </div>
            {fieldList}
          </div>
          <div className="list-group">{fields}</div>
        </section>
      </div>
    );
  }
  return (
    <div>
      <div style={{display: 'flex', gap: '2rem', width: '100%'}}>
        <div style={{width: 'calc(70% - 2rem/2)'}}>
          <div className="dqt-toolbar">
            <div className="dqt-toolbar-category">
              <Select
                multiple={false}
                options={categoryOptions}
                value={props.category ?
                  [props.module + '/' + props.category] : []}
                groups={categoryGroups}
                label={t('Category', {ns: 'dataquery'})}
                searchPlaceholder={t('Search categories', {ns: 'dataquery'})}
                emptyMessage={t('No options', {ns: 'loris'})}
                onChange={(chosen) => {
                  if (chosen.length === 0) {
                    return;
                  }
                  const [module, category] = chosen[0].split('/');
                  props.onCategoryChange(module, category);
                }}
              />
            </div>
            {fieldList}
          </div>
          <div className="list-group">{fields}</div>
        </div>
        <div className="dqt-divider" />
        <div style={{
          width: 'calc(30% - 2rem/2)',
          position: 'sticky',
          top: 0,
        }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            marginBottom: '1em',
            flexWrap: 'wrap',
          }}>
            <h3 style={{marginTop: 0}}>
              {t('Selected Fields', {ns: 'dataquery'})}
            </h3>
            <Button display="quiet" onClick={props.onClearAll}>
              {t('Clear', {ns: 'loris'})}
            </Button>
          </div>
          <div style={{
            overflowY: 'auto',
            overflowX: 'hidden',
            maxHeight: '80vh',
          }}>
            <SelectedFieldList
              selected={props.selected}
              removeField={props.removeField}
              fulldictionary={props.fulldictionary}
              setSelected={props.setSelected}
              snapToView={
                (module: string, category: string, item: string) => {
                  setZoomTo(item);
                  props.onCategoryChange(module, category);
                }}
            />
          </div>
        </div>
      </div>
    </div>);
}
/**
 * Render the selected fields
 *
 * @param {object} props - React props
 * @param {FullDictionary} props.fulldictionary - The fully loaded data dictionary for known modules
 * @param {function} props.snapToView - Function which will snap the item to the viewport, changing pages if necessary
 * @param {function} props.removeField - Remove a field from selected fields
 * @param {APIQueryField[]} props.selected - The currently selected fields
 * @param {function} props.setSelected - Function to set the currently selected fields
 * @returns {React.ReactElement} - The selected field list
 */
function SelectedFieldList(props: {
    fulldictionary: FullDictionary,
    snapToView: (module: string, item: string, field: string) => void,
    removeField: (module: string, item: string, field: string) => void,
    selected: APIQueryField[],
    setSelected: (newselected: APIQueryField[]) => void,
}) {
  const {t} = useTranslation('dataquery');
  const [removingIdx, setRemovingIdx] = useState<number|null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number|null>(null);
  const [droppingIdx, setDroppingIdx] = useState<number|null>(null);
  /**
   * Move the currently selected item from draggingIdx to
   * droppingIdx.
   *
   * @returns {void}
   */
  const moveSelected = () => {
    if (draggingIdx=== null || droppingIdx === null) {
      return;
    }
    const newSelected: APIQueryField[] = props.selected;
    const removed: APIQueryField = newSelected.splice(draggingIdx, 1)[0];
    const newIdx: number|null = (droppingIdx||0 <= draggingIdx||0)
      ? droppingIdx
      : (droppingIdx - 1);
    if (newIdx == null) {
      return;
    }
    newSelected.splice(
      newIdx,
      0,
      removed,
    );
    props.setSelected([...newSelected]);
    setDroppingIdx(null);
    setDraggingIdx(null);
  };
  const fields = props.selected.map((item, i) => {
    /**
     * Removes an item from the selected
     *
     * @param {APIQueryField} item - The field to remove
     * @returns {void}
     */
    const removeField = (item: APIQueryField) => {
      props.removeField(item.module, item.category, item.field);
    };
    let className = 'dqt-selected-field';
    if (removingIdx === i) {
      className += ' removing';
    }
    if (droppingIdx === i) {
      className += ' dropping';
    }
    if (draggingIdx == i) {
      className += ' dragging';
    }
    let fieldvisits;
    if (item.visits) {
      const dict = props.fulldictionary[item.module]?.[item.category]
        ?.[item.field];
      const every = dict?.visits && dict.visits.length > 0
        && dict.visits.every((v) => item.visits?.includes(v));
      fieldvisits = <dd className="dqt-field-visits">
        {every
          ? t('All ({{count}})', {ns: 'dataquery', count: item.visits.length})
          : item.visits.join(', ')}
      </dd>;
    }
    return (<div key={i} className={className}
      draggable="true"
      onClick={() => {
        props.snapToView(item.module, item.category, item.field);
      }}
      onDragStart={() => {
        setDraggingIdx(i);
      }}
      onDragEnd={() => {
        setDraggingIdx(null);
        setDroppingIdx(null);
      }}
      onDragEnter={() => {
        setDroppingIdx(i);
      }}
      onDragOver ={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
      onDrop={() => moveSelected()}
    >
      <div>
        <dt style={{wordBreak: 'break-word'}}>{item.field}</dt>
        <dd style={{
          marginLeft: 20,
          wordBreak: 'break-word',
        }}>
          {getDictionaryDescription(
            item.module,
            item.category,
            item.field,
            props.fulldictionary
          )}</dd>
        {fieldvisits}
      </div>
      <div
        onMouseEnter={() => setRemovingIdx(i)}
        onMouseLeave={() => setRemovingIdx(null)}>
        <i
          className="fas fa-trash-alt" onClick={(e) => {
            e.stopPropagation();
            removeField(item);
            setRemovingIdx(null);
          }}
          style={{cursor: 'pointer'}} />
      </div>
    </div>);
  });
  if (draggingIdx !== null) {
    // Add a sink after the last element, so that we can drop on
    // the end
    const style: React.CSSProperties = {height: 50};
    const nItems = fields.length;
    if (droppingIdx === nItems) {
      style.borderTop = 'thin solid black' as const;
    }
    fields.push(<div
      key={nItems} style={style}
      onDragEnter={() => setDroppingIdx(nItems) }
      onDragOver ={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
      onDrop={() => moveSelected()}>&nbsp;
    </div>);
  }
  return <div className="list-group">{fields}</div>;
}
export default DefineFields;
