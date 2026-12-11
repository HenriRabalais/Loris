import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Textbox from 'jsx/Textbox';
import Toggle from 'jsx/Toggle';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import {QueryGroup} from './querydef';
import {APIQueryField, FlattenedQuery} from './types';
import {calcPayload} from './calcpayload';
import {conditionsIn, queryComplete} from './querypanel';
import {shortName} from './getdictionarydescription';
import '../css/fieldbrowser.css';
import '../css/queriespanel.css';

type List = 'recent' | 'saved' | 'starred' | 'shared' | 'study';

/**
 * A saved query's fields and conditions, as the page holds them
 *
 * @param {FlattenedQuery} q - the query
 * @returns {[APIQueryField[], QueryGroup]} - its fields and conditions
 */
function queryParts(q: FlattenedQuery): [APIQueryField[], QueryGroup] {
  return [
    q.fields.map((f) => {
      const field: APIQueryField = {
        module: f.module,
        category: f.category,
        field: f.field,
      };
      if (f.visits) {
        field.visits = f.visits.map((v) => v.value);
      }
      return field;
    }),
    q.criteria ? q.criteria.clone() : new QueryGroup('and'),
  ];
}

/**
 * Saves a query on the server under a name
 *
 * @param {APIQueryField[]} fields - its fields
 * @param {QueryGroup} filters - its conditions
 * @param {string} name - its name
 * @returns {Promise<number | null>} - its ID, or null if it wasn't saved
 */
async function saveQuery(
  fields: APIQueryField[],
  filters: QueryGroup,
  name: string,
): Promise<number | null> {
  const resp = await fetch('/dataquery/queries', {
    method: 'POST',
    credentials: 'same-origin',
    body: JSON.stringify(calcPayload(fields, filters)),
  });
  if (!resp.ok) {
    return null;
  }
  const {QueryID} = await resp.json();
  return await patchQuery(QueryID, 'name=' + encodeURIComponent(name))
    ? QueryID : null;
}

/**
 * Changes a saved query on the server
 *
 * @param {number} id - the query's ID
 * @param {string} params - the change, as URL parameters
 * @returns {Promise<boolean>} - whether the change was made
 */
async function patchQuery(id: number, params: string): Promise<boolean> {
  const resp = await fetch('/dataquery/queries/' + id + '?' + params, {
    method: 'PATCH',
    credentials: 'same-origin',
  });
  return resp.ok;
}

/**
 * The saved queries in the results table's side panel: the ones run
 * recently, starred, shared, and pinned for the study. The server keeps each
 * query once; a name, a star or a share belongs to that stored query, so the
 * query on the page is saved by naming it.
 *
 * @param {object} props - React props
 * @param {object} props.queries - the queries
 * @param {FlattenedQuery[]} props.queries.recent - the user's recent runs
 * @param {FlattenedQuery[]} props.queries.shared - the shared queries
 * @param {FlattenedQuery[]} props.queries.top - the queries pinned for the
 *                                             study
 * @param {FlattenedQuery[]} props.queries.all - every query the user can see
 * @param {object} props.actions - stars and shares a query
 * @param {function} props.actions.star - stars a query
 * @param {function} props.actions.unstar - takes a query's star away
 * @param {function} props.actions.share - shares a query with everyone
 * @param {function} props.actions.unshare - stops sharing a query
 * @param {function} props.reload - fetches the queries again
 * @param {boolean} props.queryAdmin - whether the user can pin queries for
 *                                     the study
 * @param {APIQueryField[]} props.fields - the fields on the page
 * @param {QueryGroup} props.filters - the conditions on the page
 * @param {function} props.onLoad - puts a saved query on the page and runs it
 * @param {function} props.onSaved - runs the query on the page once it is
 *                                   saved, since the server lists only the
 *                                   queries that were run
 * @returns {React.ReactElement} - the panel
 */
function QueriesPanel(props: {
  queries: {
    recent: FlattenedQuery[],
    shared: FlattenedQuery[],
    top: FlattenedQuery[],
    all: FlattenedQuery[],
  },
  actions: {
    star: (id: number) => void,
    unstar: (id: number) => void,
    share: (id: number) => void,
    unshare: (id: number) => void,
  },
  reload: () => void,
  queryAdmin: boolean,
  fields: APIQueryField[],
  filters: QueryGroup,
  onLoad: (fields: APIQueryField[], filters: QueryGroup) => void,
  onSaved: () => void,
}) {
  const {t} = useTranslation('dataquery');
  const [list, setList] = useState<List>('recent');
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [pinning, setPinning] = useState<number | null>(null);
  const [newName, setNewName] = useState('');
  const [pinTo, setPinTo] = useState({top: true, dashboard: false,
    login: false});

  const lists: {[key in List]: FlattenedQuery[]} = {
    recent: props.queries.recent.filter((q, i, all) =>
      all.findIndex((other) => other.QueryID === q.QueryID) === i),
    saved: props.queries.all.filter((q) => q.Name),
    starred: props.queries.all.filter((q) => q.Starred),
    shared: props.queries.shared,
    study: props.queries.top,
  };
  const needle = search.trim().toLowerCase();
  const shown = lists[list].filter((q) => needle === ''
    || (q.Name || '').toLowerCase().includes(needle)
    || (q.AdminName || '').toLowerCase().includes(needle)
    || q.fields.some((f) => f.field.toLowerCase().includes(needle))
    || (q.SharedBy || []).some((s) => s.toLowerCase().includes(needle)));

  /**
   * Saves the query on the page under a name
   *
   * @returns {Promise<void>}
   */
  const saveCurrent = async () => {
    if (await saveQuery(props.fields, props.filters, name) !== null) {
      props.onSaved();
      setSaved(name);
      setName('');
      setList('saved');
      props.reload();
    }
  };

  /**
   * Puts a saved query on the page
   *
   * @param {FlattenedQuery} q - the query
   * @returns {void}
   */
  const load = (q: FlattenedQuery) => props.onLoad(...queryParts(q));

  /**
   * Renames a saved query
   *
   * @param {number} id - the query's ID
   * @returns {Promise<void>}
   */
  const rename = async (id: number) => {
    if (await patchQuery(id, 'name=' + encodeURIComponent(newName))) {
      setRenaming(null);
      props.reload();
    }
  };

  /**
   * Pins a saved query where the admin chose
   *
   * @param {number} id - the query's ID
   * @returns {Promise<void>}
   */
  const pin = async (id: number) => {
    const n = encodeURIComponent(newName);
    const params = [
      pinTo.top ? 'adminname=' + n : '',
      pinTo.dashboard ? 'dashboardname=' + n : '',
      pinTo.login ? 'loginname=' + n : '',
    ].filter((p) => p !== '').join('&');
    if (params !== '' && await patchQuery(id, params)) {
      setPinning(null);
      props.reload();
    }
  };

  const tabs: {[key in List]: string} = {
    recent: t('Recent', {ns: 'dataquery'}),
    saved: t('Saved', {ns: 'dataquery'}),
    starred: t('Starred', {ns: 'dataquery'}),
    shared: t('Shared', {ns: 'dataquery'}),
    study: t('Study', {ns: 'dataquery'}),
  };
  const dates = new Intl.DateTimeFormat(undefined,
    {dateStyle: 'medium', timeStyle: 'short'});

  return <div className="dq-fb dq-qs">
    <div className="dq-qs-save">
      <Textbox
        value={name}
        onChange={(value) => {
          setName(value);
          setSaved(null);
        }}
        label={t('Name the query on the page', {ns: 'dataquery'})}
      />
      <Button display="secondary"
        disabled={name.trim() === '' || props.fields.length === 0
          || !queryComplete(props.filters)}
        onClick={saveCurrent}>
        <Icon name="bookmark" />
        {t('Save', {ns: 'loris'})}
      </Button>
    </div>
    {saved !== null && <p className="dq-fb-note" aria-live="polite">
      {t('Saved as “{{name}}”.', {ns: 'dataquery', name: saved})}
    </p>}
    <div className="dq-fb-tabs" role="tablist">
      {(Object.keys(tabs) as List[]).map((key) => <button
        key={key} type="button" role="tab"
        aria-selected={list === key}
        onClick={() => setList(key)}>
        {tabs[key]}
        <span className="dq-fb-count">{lists[key].length}</span>
      </button>)}
    </div>
    <Textbox search
      value={search}
      onChange={setSearch}
      label={t('Search queries', {ns: 'dataquery'})}
      placeholder={t('Name, field or person', {ns: 'dataquery'})}
    />
    <ul className="dq-fb-list">
      {shown.map((q) => {
        const title = q.Name || q.AdminName
          || t('Unnamed query', {ns: 'dataquery'});
        const conditions = conditionsIn(q.criteria);
        const conditionText = conditions === 1
          ? t('1 condition', {ns: 'dataquery'})
          : t('{{count}} conditions', {ns: 'dataquery', count: conditions});
        const fieldNames = q.fields.slice(0, 3)
          .map((f) => shortName(f.category, f.field))
          .join(', ') + (q.fields.length > 3
          ? ' ' + t('and {{count}} more', {
            ns: 'dataquery', count: q.fields.length - 3,
          })
          : '');
        let when = '';
        if (q.RunTime) {
          when = t('Run {{date}}', {
            ns: 'dataquery', date: dates.format(new Date(q.RunTime)),
          });
        } else if (q.SharedBy && q.SharedBy.length > 0) {
          when = t('Shared by {{people}}',
            {ns: 'dataquery', people: q.SharedBy.join(', ')});
        }
        return <li key={q.QueryID}
          className="dq-qs-query">
          <button type="button" className="dq-fb-field"
            title={t('Put this query on the page and run it',
              {ns: 'dataquery'})}
            onClick={() => load(q)}>
            <span className="dq-fb-text">
              <span className="dq-qs-title">{title}</span>
              <span className="dq-fb-desc">
                {fieldNames}
                {conditions > 0 && ' · ' + conditionText}
              </span>
              {when && <span className="dq-fb-where">{when}</span>}
            </span>
          </button>
          <div className="dq-qs-tools">
            <Button display="quiet"
              aria-pressed={!!q.Starred}
              title={q.Starred
                ? t('Unstar, and take its tab away', {ns: 'dataquery'})
                : t('Star, to show it as a tab', {ns: 'dataquery'})}
              aria-label={t('Star', {ns: 'dataquery'})}
              onClick={() => q.Starred ? props.actions.unstar(q.QueryID)
                : props.actions.star(q.QueryID)}>
              <Icon name="star" className={q.Starred ? 'dq-qs-on' : ''} />
            </Button>
            <Button display="quiet"
              aria-pressed={!!q.Public}
              title={q.Public ? t('Stop sharing', {ns: 'dataquery'})
                : t('Share with everyone', {ns: 'dataquery'})}
              aria-label={t('Share', {ns: 'dataquery'})}
              onClick={() => q.Public ? props.actions.unshare(q.QueryID)
                : props.actions.share(q.QueryID)}>
              <Icon name="share" className={q.Public ? 'dq-qs-on' : ''} />
            </Button>
            <Button display="quiet"
              title={t('Rename', {ns: 'dataquery'})}
              aria-label={t('Rename', {ns: 'dataquery'})}
              onClick={() => {
                setPinning(null);
                setNewName(q.Name || '');
                setRenaming(renaming === q.QueryID ? null : q.QueryID);
              }}>
              <Icon name="rename" />
            </Button>
            {props.queryAdmin && <Button display="quiet"
              title={list === 'study' ? t('Unpin from the study',
                {ns: 'dataquery'}) : t('Pin for the study', {ns: 'dataquery'})}
              aria-label={t('Pin', {ns: 'dataquery'})}
              onClick={() => {
                if (list === 'study') {
                  patchQuery(q.QueryID, 'adminname=').then(props.reload);
                  return;
                }
                setRenaming(null);
                setNewName(q.AdminName || q.Name || '');
                setPinning(pinning === q.QueryID ? null : q.QueryID);
              }}>
              <Icon name="pin"
                className={list === 'study' ? 'dq-qs-on' : ''} />
            </Button>}
          </div>
          {renaming === q.QueryID && <div className="dq-qs-inline">
            <Textbox value={newName} onChange={setNewName}
              label={t('Name', {ns: 'dataquery'})} />
            <Button display="primary" onClick={() => rename(q.QueryID)}>
              {t('Save', {ns: 'loris'})}
            </Button>
          </div>}
          {pinning === q.QueryID && <div className="dq-qs-inline pin">
            <Textbox value={newName} onChange={setNewName}
              label={t('Name shown with the pin', {ns: 'dataquery'})} />
            <Toggle name="pinTop" checked={pinTo.top}
              onChange={(on) => setPinTo({...pinTo, top: on})}
              label={t('Study queries', {ns: 'dataquery'})} />
            <Toggle name="pinDashboard" checked={pinTo.dashboard}
              onChange={(on) => setPinTo({...pinTo, dashboard: on})}
              label={t('Dashboard', {ns: 'dataquery'})} />
            <Toggle name="pinLogin" checked={pinTo.login}
              onChange={(on) => setPinTo({...pinTo, login: on})}
              label={t('Login page', {ns: 'dataquery'})} />
            <Button display="primary"
              disabled={newName.trim() === ''
                || !(pinTo.top || pinTo.dashboard || pinTo.login)}
              onClick={() => pin(q.QueryID)}>
              {t('Pin', {ns: 'dataquery'})}
            </Button>
          </div>}
        </li>;
      })}
    </ul>
    {shown.length === 0 && <p className="dq-fb-note">
      {t('No queries here yet.', {ns: 'dataquery'})}
    </p>}
  </div>;
}

export {queryParts, saveQuery};
export default QueriesPanel;
