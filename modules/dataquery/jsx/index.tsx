import {createRoot} from 'react-dom/client';

import {ReactNode, useEffect} from 'react';

import FieldBrowser from './fieldbrowser';
import QueryPanel from './querypanel';
import QueriesPanel, {saveQuery} from './queriespanel';
import QueryWorkspace from './workspace';


import useBreadcrumbs from './hooks/usebreadcrumbs';
import useVisits from './hooks/usevisits';
import useQuery from './hooks/usequery';
import {useSharedQueries, useLoadQueryFromURL} from './hooks/usesharedqueries';
import {useDataDictionary, useCategories} from './hooks/usedatadictionary';
// @ts-ignore
import i18n from 'I18nSetup';
import {withTranslation} from 'react-i18next';

import hiStrings from '../locale/hi/LC_MESSAGES/dataquery.json';
import jaStrings from '../locale/ja/LC_MESSAGES/dataquery.json';
import frStrings from '../locale/fr/LC_MESSAGES/dataquery.json';
import zhStrings from '../locale/zh/LC_MESSAGES/dataquery.json';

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
  useBreadcrumbs();

  const [queries, reloadQueries, queryActions]
        = useSharedQueries();

  const visits = useVisits();

  const [
    fulldictionary,
    fetchModuleDictionary,
  ] = useDataDictionary();
  const categories = useCategories();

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

  // Queries pinned for the study, then the user's starred ones
  const tabQueries = [
    ...queries.top,
    ...queries.all.filter((q) => q.Starred
      && !queries.top.some((top) => top.QueryID === q.QueryID)),
  ];

  return <QueryWorkspace
    t={props.t}
    tabs={queries.loaded ? tabQueries : null}
    recent={queries.recentLoaded ? queries.recent : null}
    onSaveTab={async (name) => {
      const id = await saveQuery(selectedFields, query, name)
        .catch(() => null);
      if (id === null) {
        return false;
      }
      queryActions.star(id);
      return true;
    }}
    categories={categories}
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
      onLoad={onLoad}
    />}
    onSetQuery={(fields, filters) => {
      fieldActions.setFields(fields);
      criteriaActions.setCriteria(filters);
    }}
  />;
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
