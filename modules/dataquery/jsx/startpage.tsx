import React from 'react';
import {useTranslation} from 'react-i18next';
import Button from 'jsx/Button';
import Icon from 'jsx/Icon';
import {FlattenedField, FlattenedQuery} from './types';
import {ListRow} from './fieldbrowser';
import {describeQuery} from './queriespanel';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import '../css/fieldbrowser.css';
import '../css/startpage.css';

// The most categories that name a query with no name of its own
const NAMED = 2;

/**
 * What the page shows before a query is started: a button to choose its
 * fields, and the user's recent queries to open again.
 *
 * @param {object} props - React props
 * @param {FlattenedQuery[]|null} props.recent - the recent queries, or null
 *                                               until they load
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {function} props.onChooseFields - opens the field browser
 * @param {function} props.onShowSaved - opens the saved queries
 * @param {function} props.onLoad - puts a query on the page and runs it
 * @returns {React.ReactElement} - the start page
 */
function StartPage(props: {
  recent: FlattenedQuery[] | null,
  categories: CategoriesAPIReturn,
  onChooseFields: () => void,
  onShowSaved: () => void,
  onLoad: (q: FlattenedQuery) => void,
}) {
  const {t} = useTranslation('dataquery');
  const {recent} = props;

  /**
   * The instruments and categories a query's fields come from, the
   * candidate's own last and without the identifiers
   *
   * @param {FlattenedQuery} q - the query
   * @returns {string} - the first of their names, and how many more
   */
  const sources = (q: FlattenedQuery): string => {
    /**
     * Sorts a candidate's own field after the others
     *
     * @param {FlattenedField} f - the field
     * @returns {number} - 1 for a candidate's own field, 0 for another
     */
    const ofCandidate = (f: FlattenedField) =>
      Number(f.module === 'candidate_parameters');
    const names = [...new Set(q.fields
      .filter((f) => f.category !== 'Identifiers')
      .sort((a, b) => ofCandidate(a) - ofCandidate(b))
      .map((f) => props.categories.categories[f.module]?.[f.category]
        || f.category))];
    const more = names.length - NAMED;
    return names.slice(0, NAMED).join(', ') + (more > 0
      ? ' ' + t('and {{count}} more', {ns: 'dataquery', count: more})
      : '');
  };
  return <div className="dq-start">
    <section>
      <h3>{t('Start a new query', {ns: 'dataquery'})}</h3>
      <p>
        {t('Choose the fields you want as columns. Add conditions to narrow '
          + 'the candidates.', {ns: 'dataquery'})}
      </p>
      <Button display="primary" onClick={props.onChooseFields}>
        <Icon name="columns" />
        {t('Choose fields', {ns: 'dataquery'})}
      </Button>
    </section>
    {(recent === null || recent.length > 0) && <section
      className="dq-start-recent" aria-busy={recent === null}>
      <h3>{t('Pick up where you left off', {ns: 'dataquery'})}</h3>
      {recent !== null && <>
        <ul className="dq-rows">
          {recent.map((q) => {
            const {fieldNames, conditions, when} = describeQuery(q, t);
            const fields = q.fields.length > 1
              && t('{{count}} fields', {
                ns: 'dataquery', count: q.fields.length,
              });
            return <ListRow key={q.QueryID}
              title={q.Name || q.AdminName || sources(q) || fieldNames}
              meta={[
                [fields, conditions].filter(Boolean).join(' · '),
                when,
              ]}
              hint={t('Put this query on the page and run it',
                {ns: 'dataquery'})}
              onClick={() => props.onLoad(q)}
            />;
          })}
        </ul>
        <Button display="quiet" onClick={props.onShowSaved}>
          {t('All saved queries', {ns: 'dataquery'})}
        </Button>
      </>}
    </section>}
  </div>;
}

export default StartPage;
