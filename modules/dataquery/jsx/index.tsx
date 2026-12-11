import {createRoot} from 'react-dom/client';

import {ReactNode, useEffect, useState} from 'react';

import Welcome from './welcome';
import DefineFilters from './definefilters';
import DefineFields from './definefields';
import FieldBrowser from './fieldbrowser';
import QueryPanel from './querypanel';
import QueriesPanel from './queriespanel';
import ViewData from './viewdata';
import QueryWorkspace from './workspace';

import NextSteps from './nextsteps';

import useBreadcrumbs from './hooks/usebreadcrumbs';
import useVisits from './hooks/usevisits';
import useQuery from './hooks/usequery';
import {useSharedQueries, useLoadQueryFromURL} from './hooks/usesharedqueries';
import {useDataDictionary, useCategories} from './hooks/usedatadictionary';
import {ModuleDictionary, DictionaryCategory} from './types';
// @ts-ignore
import i18n from 'I18nSetup';
import {withTranslation} from 'react-i18next';

import hiStrings from '../locale/hi/LC_MESSAGES/dataquery.json';
import jaStrings from '../locale/ja/LC_MESSAGES/dataquery.json';
import frStrings from '../locale/fr/LC_MESSAGES/dataquery.json';
import zhStrings from '../locale/zh/LC_MESSAGES/dataquery.json';

type ActiveCategoryType = {
    module: string,
    category: string,
    currentDictionary: DictionaryCategory,
    changeCategory: (module: string, category: string) => void,
};

/**
 * React hook to manage the selection of an active module and category
 *
 * @param {function} retrieveModuleDictionary - a function that will return a
                         promise to retrieve the module's dictionary
 * @returns {ActiveCategoryType} - an object of the current dictionary and action to change it
 */
function useActiveCategory(
  retrieveModuleDictionary: (module: string) => Promise<ModuleDictionary>
): ActiveCategoryType {
  const [module, setModule] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [moduleDict, setModuleDict] = useState<DictionaryCategory>({});
  /**
   * Change the current category, retrieving the module dictionary from
   * the server if necessary.
   *
   * @param {string} module - the module to become active
   * @param {string} category - the category to become active
   * @returns {void}
   */
  const changeCategory = (module: string, category: string) => {
    retrieveModuleDictionary(module).then( (dict) => {
      setModule(module);
      setCategory(category);
      setModuleDict(dict[category]);
    });
  };
  return {
    module: module,
    category: category,
    currentDictionary: moduleDict,
    changeCategory: changeCategory,
  };
}

/**
 * Return the main page for the DQT
 *
 * @param {object} props - React props
 * @param {any} props.t - useTranslation
 * @param {boolean} props.queryAdmin - true if the current user has permission to administer study queries
 *
 * @returns {React.ReactElement} - The main page of the app
 */
function DataQueryApp(props: {
    t: any,
    queryAdmin: boolean,
}) {
  const [activeTab, setActiveTab] = useState('Query');
  useBreadcrumbs(activeTab, setActiveTab);

  const [queries, reloadQueries, queryActions]
        = useSharedQueries();

  const visits = useVisits();

  const [
    fulldictionary,
    fetchModuleDictionary,
  ] = useDataDictionary();
  const categories = useCategories();

  const activeCategory = useActiveCategory(
    fetchModuleDictionary,
  );

  const [query,
    loadQuery,
    selectedFields,
    fieldActions,
    criteriaActions,
  ] = useQuery();

  useLoadQueryFromURL(loadQuery);

  // Every module's fields load in the background once the page opens, so
  // the field browser can search all of them
  useEffect(() => {
    if (categories) {
      Object.keys(categories.modules).forEach((module) => {
        fetchModuleDictionary(module).catch(() => undefined);
      });
    }
  }, [categories]);

  const {t} = props;
  if (!categories) {
    return <div>{t('Loading...', {ns: 'loris'})}</div>;
  }
  let content;

  /**
   * Maps a module name from the backend name to a human friendly name.
   *
   * @param {string} name - The module name
   * @returns {string} - the human friendly name
   */
  const mapModuleName = (name: string): string => {
    if (categories && categories.modules) {
      return categories.modules[name];
    }
    return name;
  };
    /**
     * Maps a category name from the backend name to a human friendly name.
     *
     * @param {string} module - The module name
     * @param {string} category - The category name within the module
     * @returns {string} - the human friendly name
     */
  const mapCategoryName = (module: string, category: string): string => {
    if (categories && categories.categories
            && categories.categories[module]) {
      return categories.categories[module][category];
    }
    return category;
  };

  /**
   * Function to retrieve a module's data dictionary from the server.
   *
   * @param {string} module - the module whole fields should be retrieved
   * @returns {void}
   */
  const getModuleFields = (module: string): void => {
    fetchModuleDictionary(module);
  };

  /**
   * The field picker, as a page or as a side panel
   *
   * @param {string} layout - 'page' or 'panel'
   * @returns {React.ReactElement} - the picker
   */
  const defineFields = (layout: 'page' | 'panel') => <DefineFields
    layout={layout}
    allCategories={categories}
    displayedFields={activeCategory.currentDictionary}

    defaultVisits={visits.default_}
    onChangeDefaultVisits={visits.modifyDefault}
    allVisits={visits.all}

    module={activeCategory.module}
    category={activeCategory.category}
    onCategoryChange={activeCategory.changeCategory}

    selected={selectedFields}
    setSelected={fieldActions.setFields}

    onFieldToggle={fieldActions.addRemoveField}

    onChangeVisitList={fieldActions.modifyVisits}

    removeField={fieldActions.remove}
    onAddAll={fieldActions.addMany}
    onRemoveAll={fieldActions.removeMany}
    onClearAll={fieldActions.clear}

    fulldictionary={fulldictionary}
  />;

  /**
   * The field browser for the results table's side panel
   *
   * @param {ReactNode} footer - shown below the lists
   * @returns {React.ReactElement} - the browser
   */
  const fieldBrowser = (footer: ReactNode) => <FieldBrowser
    categories={categories}
    fulldictionary={fulldictionary}
    selected={selectedFields}
    setSelected={fieldActions.setFields}
    allVisits={visits.all}
    defaultVisits={visits.default_}
    onChangeDefaultVisits={(chosen) => visits.modifyDefault(
      chosen.map((visit) => ({value: visit, label: visit}))
    )}
    footer={footer}
  />;

  /**
   * The query's conditions for the results table's side panel
   *
   * @param {ReactNode} footer - shown below the conditions
   * @returns {React.ReactElement} - the panel
   */
  const queryPanel = (footer: ReactNode) => <QueryPanel
    query={query}
    setQuery={criteriaActions.setCriteria}
    fields={selectedFields}
    categories={categories}
    fulldictionary={fulldictionary}
    allVisits={visits.all}
    footer={footer}
  />;

  /**
   * The filter editor
   *
   * @returns {React.ReactElement} - the editor
   */
  const defineFilters = () => <DefineFilters
    fields={selectedFields}
    module={activeCategory.module}
    category={activeCategory.category}

    displayedFields={activeCategory.currentDictionary}

    categories={categories}
    onCategoryChange={activeCategory.changeCategory}

    addQueryGroupItem={criteriaActions.addQueryGroupItem}
    removeQueryGroupItem={criteriaActions.removeQueryGroupItem}
    addNewQueryGroup={criteriaActions.addNewQueryGroup}

    query={query}

    setQuery={criteriaActions.setCriteria}

    getModuleFields={getModuleFields}
    fulldictionary={fulldictionary}

    mapModuleName={mapModuleName}
    mapCategoryName={mapCategoryName}
    visitLabels={visits.all}
  />;

  switch (activeTab) {
  case 'Info':
    content = <Welcome
      loadQuery={loadQuery}
      recentQueries={queries.recent}
      sharedQueries={queries.shared}
      topQueries={queries.top}

      starQuery={queryActions.star}
      unstarQuery={queryActions.unstar}
      shareQuery={queryActions.share}
      unshareQuery={queryActions.unshare}

      reloadQueries={reloadQueries}
      // Need dictionary related stuff
      // to display saved queries
      getModuleFields={fetchModuleDictionary}
      mapModuleName={mapModuleName}
      mapCategoryName={mapCategoryName}
      fulldictionary={fulldictionary}
      onContinue={() => setActiveTab('Query')}

      queryAdmin={props.queryAdmin}
    />;
    break;
  case 'DefineFields':
    content = defineFields('page');
    break;
  case 'DefineFilters':
    content = defineFilters();
    break;
  case 'Query':
    content = <QueryWorkspace
      t={props.t}
      fields={selectedFields}
      filters={query}
      fulldictionary={fulldictionary}
      onRun={reloadQueries}
      renderFields={fieldBrowser}
      renderQuery={queryPanel}
      renderQueries={(onLoad) => <QueriesPanel
        queries={queries}
        actions={queryActions}
        reload={reloadQueries}
        queryAdmin={props.queryAdmin}
        fields={selectedFields}
        filters={query}
        onLoad={onLoad}
      />}
      onSetQuery={(fields, filters) => {
        fieldActions.setFields(fields);
        criteriaActions.setCriteria(filters);
      }}
    />;
    break;
  case 'ViewData':
    content = <ViewData
      t={props.t}
      fields={selectedFields}
      filters={query}
      fulldictionary={fulldictionary}
      onRun={reloadQueries}
    />;
    break;
  default:
    content = <div>{t('Invalid tab', {ns: 'dataquery'})}</div>;
  }
  return <div>
    <div>{content}</div>
    {activeTab !== 'Query' && <NextSteps page={activeTab}
      fields={selectedFields}
      filters={query}
      changePage={
        (page) => setActiveTab(page)
      }/>}
  </div>;
}

declare const loris: any;
window.addEventListener('load', () => {
  i18n.addResourceBundle('ja', 'dataquery', jaStrings);
  i18n.addResourceBundle('hi', 'dataquery', hiStrings);
  i18n.addResourceBundle('fr', 'dataquery', frStrings);
  i18n.addResourceBundle('zh', 'dataquery', zhStrings);
  const Index = withTranslation(
    ['dataquery', 'loris']
  )(DataQueryApp);
  const element = document.getElementById('lorisworkspace');
  if (!element) {
    throw new Error('Missing lorisworkspace');
  }
  const root = createRoot(element);
  root.render(
    <Index
      queryAdmin={loris.userHasPermission('dataquery_admin')}
    />,
  );
});

export default DataQueryApp;
