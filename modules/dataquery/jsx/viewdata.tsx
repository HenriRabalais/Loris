import swal from 'sweetalert2';
import {useState, useEffect, useMemo, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';

import fetchDataStream from 'jslib/fetchDataStream';

import RecordTable, {
  Column, ColumnFilter, ColumnType, TableAction,
} from 'jsx/table/RecordTable';
import Select from 'jsx/Select';
import Toggle from 'jsx/Toggle';
import Icon from 'jsx/Icon';
import {TagTone} from 'jsx/Tag';
import {APIQueryField, APIQueryObject} from './types';
import {QueryGroup} from './querydef';
import {FullDictionary, FieldDictionary} from './types';
import {calcPayload} from './calcpayload';
import {CategoriesAPIReturn} from './hooks/usedatadictionary';
import getDictionaryDescription, {stripHTML, shortName}
  from './getdictionarydescription';

type TableRow = (string|null)[];

type SessionRowCell = {
    VisitLabel: string;
    value?: string
    values?: {[keyid: string]: string}
};


/**
 * Convert a piece of data from JSON to the format to be displayed
 * in the cell. Used for either CSV or frontend display.
 *
 * @param {string} data - the raw, unparsed string data.
 * @returns {string} the non-JSON value
 */
function cellValue(data: string) {
  try {
    const parsed = JSON.parse(data);
    if (typeof parsed === 'object') {
      // Can't include objects as react children, if we got here
      // there's probably a bug.
      return data;
    }
    return parsed;
  } catch (e) {
    return data;
  }
}

/**
 * Joins the values of a cardinality many field into a string, each value
 * prefixed with its key unless the field is a URI or the key is the value
 * itself.
 *
 * @param {object} values - The values, keyed by their key
 * @param {FieldDictionary} dictionary - The field's dictionary
 * @returns {string} - The joined values
 */
function joinManyValues(
  values: {[key: string]: any},
  dictionary: FieldDictionary
): string {
  return Object.keys(values)
    .map((key) => {
      if (dictionary.type === 'URI' || key === values[key]) {
        return values[key];
      }
      return key + '=' + values[key];
    })
    .join(';');
}

enum EnumDisplayTypes {
    EnumLabel,
    EnumValue
}

type RunQueryType = {
  loading: boolean,
  data: string[][],
  // The fields and filters the data was returned for, which stay those of the
  // last run until the next one finishes
  fields: APIQueryField[],
  filters: QueryGroup|null,
  // Rows received so far; data holds them only once the run finishes
  received: number,
  totalcount: number,
};
/**
 * React hook to run a given query.
 *
 * @param {APIQueryField[]} fields - The fields selected
 * @param {QueryGroup} filters - The filters selected
 * @param {function} onRun - Callback to call when the query is run
 * @param {function} onEnd - Callback to call when the run ends, with whether
 *                           it returned its rows
 * @returns {RunQueryType} - a description of the status of the loading and the loaded values
 */
function useRunQuery(
  fields: APIQueryField[],
  filters: QueryGroup,
  onRun: () => void,
  onEnd?: (ok: boolean) => void,
): RunQueryType {
  const [expectedResults, setExpectedResults] = useState<number>(0);
  const [result, setResult] = useState<{
    data: string[][],
    fields: APIQueryField[],
    filters: QueryGroup|null,
  }>({data: [], fields: [], filters: null});
  const [loading, setLoading] = useState<boolean>(false);
  const [received, setReceived] = useState<number>(0);

  useEffect(() => {
    // A newer run replaces this one, and this one's late rows are dropped
    let stale = false;
    setLoading(true);
    setReceived(0);
    const payload: APIQueryObject = calcPayload(fields, filters);
    fetch(
      '/dataquery/queries',
      {
        method: 'post',
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      },
    ).then(
      (resp) => {
        if (!resp.ok) {
          throw new Error('Error creating query.');
        }
        return resp.json();
      }
    ).then(
      (data) => {
        const resultbuffer: any[] = [];
        fetch(
          '/dataquery/queries/'
                            + data.QueryID + '/count',
          {
            method: 'GET',
            credentials: 'same-origin',
          }
        ).then((resp) => resp.json()
        ).then( (json) => {
          if (!stale) {
            setExpectedResults(json.count);
          }
        });
        fetchDataStream(
          '/dataquery/queries/' + data.QueryID + '/run',
          (row: any) => {
            resultbuffer.push(row);
          },
          () => {
            if (!stale) {
              setReceived(resultbuffer.length);
            }
          },
          () => {
            if (stale) {
              return;
            }
            setReceived(resultbuffer.length);
            setResult({data: resultbuffer, fields, filters});
            setLoading(false);
            onEnd?.(true);
          },
          'post',
        );
        onRun(); // forces query list to be reloaded
      }
    ).catch(
      (msg) => {
        if (!stale) {
          onEnd?.(false);
        }
        swal.fire({
          type: 'error',
          text: msg,
        });
      }
    );
    return () => {
      stale = true;
    };
  }, [fields, filters]);
  return {
    loading: loading,
    ...result,
    received: received,
    totalcount: expectedResults,
  };
}

// Rows laid out for the table, with the layout, fields and filters they are for
type LaidOut = {
    headers: string[],
    data: TableRow[],
    fields: APIQueryField[],
    filters: QueryGroup|null,
    visitOrganization: VisitOrgType,
}

type DataOrganizationType = {
    // The last rows laid out, which stay until the next ones are ready
    laid: LaidOut|null,
    status: 'headers'|'data'|'done'|null,
    progress: number,
    }
/**
 * Hook to re-organize tabulated data returned from the API into the format selected by the user
 *
 * @param {RunQueryType} queryData - The data returned by the API
 * @param {string} visitOrganization - The type of data organization selected by the user
 * @param {string} headerDisplay - The display to use for the headers
 * @param {APIQueryField[]} fields - The fields that need to be organized
 * @param {FullDictionary} fulldictionary - The full dictionary of all selected modules
 * @param {string} refreshKey - lays the rows out again when it changes, such
 *                              as when the fields' visits change
 * @returns {object} - the last headers and data re-organised according to the user's selection
 */
function useDataOrganization(
  queryData: RunQueryType,
  visitOrganization: VisitOrgType,
  headerDisplay: HeaderDisplayType,
  fields: APIQueryField[],
  fulldictionary: FullDictionary,
  refreshKey = '',
) : DataOrganizationType {
  const [laid, setLaid] = useState<LaidOut|null>(null);
  const [orgStatus, setOrgStatus]
        = useState<'headers'|'data'|'done'|null>(null);
  const [progress, setProgress] = useState<number>(0);
  const {t} = useTranslation();

  useEffect( () => {
    if (queryData.loading == true) {
      return;
    }
    // Newer rows replace these, and these are dropped if they end later
    let stale = false;
    setOrgStatus('headers');
    organizeHeaders(fields,
      visitOrganization,
      headerDisplay,
      fulldictionary,
      t,
      (i) => setProgress(i),
    ).then( (headers: string[]) => {
      if (stale) {
        return;
      }
      setOrgStatus('data');

      organizeData(
        queryData.data,
        visitOrganization,
        fulldictionary,
        fields,
        (i) => setProgress(i),
      ).then((data: TableRow[]) => {
        if (stale) {
          return;
        }
        setLaid({
          headers, data, fields, visitOrganization,
          filters: queryData.filters,
        });
        setOrgStatus('done');
      });
    });
    return () => {
      stale = true;
    };
  }, [
    visitOrganization, headerDisplay, queryData.loading, queryData.data,
    refreshKey,
  ]);
  return {
    'laid': laid,
    'status': orgStatus,
    'progress': progress,
  };
}

/**
 * The View Data tab. While the query runs again with the same filters, the
 * table displays the rows of the last run, and a column that is loading for
 * each field they do not have.
 *
 * @param {object} props - React props
 * @param {any} props.t - useTranslation
 * @param {APIQueryField[]} props.fields - The selected fields
 * @param {QueryGroup} props.filters - The selected filters
 * @param {object} props.fulldictionary - the data dictionary
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {function} props.onRun - Callback for when the query is run
 * @param {function} props.onEnd - Callback for when a run ends, with whether
 *                                 it returned its rows
 * @param {APIQueryField[]} props.queryFields - The fields the query runs on,
 *                                    when the visits shown can differ
 * @param {TableAction[]} props.actions - the record table's own actions
 * @param {ReactNode} props.tabs - tabs shown at the toolbar's start
 * @param {function} props.onReorder - called with the fields in the order
 *                                     the user moved the columns to
 * @returns {React.ReactElement} - The ViewData tab
 */
function ViewData(props: {
    t: any
    fields: APIQueryField[],
    filters: QueryGroup,
    onRun: () => void
    onEnd?: (ok: boolean) => void,
    fulldictionary: FullDictionary,
    categories: CategoriesAPIReturn,
    queryFields?: APIQueryField[],
    actions?: TableAction[],
    tabs?: ReactNode,
    onReorder?: (fields: APIQueryField[]) => void,
}) {
  const {t} = props;
  const [visitOrganization, setVisitOrganization]
        = useState<VisitOrgType>('inline');
  const headerDisplay: HeaderDisplayType = 'fieldname';
  const [enumDisplay, setEnumDisplay]
        = useState<EnumDisplayTypes>(EnumDisplayTypes.EnumLabel);
  const ranData = useRunQuery(
    props.queryFields || props.fields,
    props.filters,
    props.onRun,
    props.onEnd,
  );
  const adding = ranData.loading && ranData.filters === props.filters;
  // The rows hold the query's fields in the order it ran with; the table
  // shows them in the order the fields are in now.
  const ran = ranData.fields;
  /**
   * Where a field is in the rows
   *
   * @param {APIQueryField} field - the field
   * @returns {number} - its position, or -1 when the rows do not have it
   */
  const positionOf = (field: APIQueryField) => ran.findIndex((r) =>
    r.module === field.module && r.category === field.category
    && r.field === field.field);
  const ranFields = props.fields.filter((field) => positionOf(field) !== -1);
  const order = ranFields.map(positionOf);
  const reordered = order.length !== ran.length
    || order.some((from, to) => from !== to);
  const orderKey = order.join(',');
  const data = useMemo(() => reordered
    ? ranData.data.map((row) => order.map((from) => row[from]))
    : ranData.data,
  [ranData.data, orderKey]);
  const queryData = {...ranData, data, loading: ranData.loading && !adding};
  const organizedData = useDataOrganization(
    queryData,
    visitOrganization,
    headerDisplay,
    ranFields,
    props.fulldictionary,
    JSON.stringify(ranFields.map((field) => field.visits)),
  );
  // Rows laid out for other filters or another layout are not shown
  const laid = organizedData.laid !== null
    && organizedData.laid.filters === props.filters
    && organizedData.laid.visitOrganization === visitOrganization
    ? organizedData.laid : null;
  const [showEmptyCandidates, setShowEmptyCandidates]
        = useState<boolean>(false);

  // Candidate scoped fields are skipped when looking for data, so the filter
  // can only tell rows apart when some other field is selected.
  const laidFields = laid?.fields || [];
  const hasNonCandidateFields = laidFields.some((field) => {
    const dict = getDictionary(field, props.fulldictionary);
    return !dict || dict.scope !== 'candidate';
  });

  /**
   * Whether a row has data in any field that is not candidate scoped
   *
   * @param row - The row to check
   * @returns - true if row has data
   */
  const rowHasData = (row: TableRow): boolean => {
    // Cross-sectional mode prepends a 'Visit' column, so field indices are offset by 1
    const offset = visitOrganization === 'crosssection' ? 1 : 0;

    for (let i = 0; i < laidFields.length; i++) {
      const field = laidFields[i];
      const dict = getDictionary(field, props.fulldictionary);

      if (dict && dict.scope === 'candidate') {
        continue;
      }

      // Check if this field has any data (accounting for offset)
      const rowIndex = i + offset;
      if (rowIndex < row.length) {
        const cellValue = row[rowIndex];

        // Basic null/empty check
        if (cellValue === null || cellValue === '') {
          continue;
        }

        // Outside Cross-sectional mode, a session scoped cell holds
        // every visit as JSON
        if (dict && dict.scope === 'session' &&
            visitOrganization !== 'crosssection') {
          try {
            const visits: unknown[] = Object.values(
              JSON.parse(cellValue)
            );
            const hasData = visits.some((visit) => {
              if (typeof visit !== 'object' || visit === null) {
                return false;
              }
              const cell = visit as SessionRowCell;

              if (cell.value !== undefined
                  && cell.value !== null
                  && cell.value !== '') {
                return true;
              }

              // Fields with cardinality many hold 'values'
              if (cell.values !== undefined && cell.values !== null) {
                const valueKeys = Object.keys(cell.values);
                if (valueKeys.length > 0) {
                  return true;
                }
              }

              return false;
            });

            if (hasData) {
              return true; // Has actual session data
            }
          } catch (e) {
            // If parsing fails, treat as no data
            continue;
          }
        } else {
          return true;
        }
      }
    }
    return false;
  };

  const done = laid !== null;
  // Fetching the rows takes most of the time, so it fills the first 90% of
  // the progress bar and laying them out fills the rest.
  let progress: number|undefined = undefined;
  if (ranData.loading) {
    progress = ranData.totalcount
      ? Math.min(90, 90 * ranData.received / ranData.totalcount)
      : 0;
  } else if (!done) {
    progress = organizedData.status === 'data' && queryData.data.length
      ? 90 + 10 * organizedData.progress / queryData.data.length
      : 90;
  }
  const rows = useMemo(() => {
    if (laid === null) {
      return [];
    }
    return showEmptyCandidates || !hasNonCandidateFields
      ? laid.data
      : laid.data.filter(rowHasData);
  }, [laid, showEmptyCandidates, props.fulldictionary]);
  const layouts = {
    inline: t('One row per candidate', {ns: 'dataquery'}),
    crosssection: t('One row per visit', {ns: 'dataquery'}),
    longitudinal: t('Visits as columns', {ns: 'dataquery'}),
  };
  /**
   * Puts the fields in the order of the columns the user moved
   *
   * @param {string[]} order - the columns' names in their new order
   * @returns {void}
   */
  const onColumnMove = (order: string[]) =>
    props.onReorder?.(inColumnOrder(props.fields, order));
  return <ResultsTable
    actions={props.actions}
    tabs={props.tabs}
    onColumnMove={onColumnMove}
    visitOrganization={visitOrganization}
    headers={laid?.headers || NO_HEADERS}
    rows={rows}
    fields={props.fields}
    laidFields={laid?.fields}
    categories={props.categories}
    fulldictionary={props.fulldictionary}
    emptyVisits={false}
    enumDisplay={enumDisplay}
    loading={!done}
    progress={progress}
    emptyMessage={hasNonCandidateFields && !showEmptyCandidates
      ? t('No candidates have data in these fields.', {ns: 'dataquery'})
      : t('No candidates match the query.', {ns: 'dataquery'})}
    controls={<>
      <Select
        appearance="button"
        multiple={false}
        icon={<Icon name="settings" />}
        iconOnly
        label={t('Table settings', {ns: 'dataquery'})}
        options={layouts}
        value={[visitOrganization]}
        onChange={(chosen) => {
          if (chosen.length > 0) {
            setVisitOrganization(chosen[0] as VisitOrgType);
          }
        }}
        footer={<div className="dq-view-options">
          <Toggle
            name="answercodes"
            checked={enumDisplay === EnumDisplayTypes.EnumValue}
            onChange={(codes) => setEnumDisplay(codes
              ? EnumDisplayTypes.EnumValue
              : EnumDisplayTypes.EnumLabel)}
            label={t('Answers as codes', {ns: 'dataquery'})}
          />
          <Toggle
            name="emptycandidates"
            checked={showEmptyCandidates || !hasNonCandidateFields}
            disabled={!hasNonCandidateFields}
            onChange={setShowEmptyCandidates}
            label={t('Candidates with no data', {ns: 'dataquery'})}
          />
        </div>}
      />
    </>}
  />;
}

/**
 * Organize the session data into tabular data based on
 * the visit organization settings
 *
 * @param {array} resultData - The result of the query as returned by the API
 * @param {string} visitOrganization - The visit organization
 *                                     option selected
 * @param {FullDictionary} fulldict - the full data dictionary
 * @param {APIQueryField[]} fields - the selected fields from the query.
 * @param {function} onProgress - Callback to update progress status display.
 * @returns {string[][]} - The data organized into a tabulated form
 *    such that the result matches the visual table shown by the
 *    frontend cell-for-cell. This may involve adding rows or columns
 *    for the sessions or headers.
 */
function organizeData(
  resultData: string[][],
  visitOrganization: VisitOrgType,
  fulldict: FullDictionary,
  fields: APIQueryField[],
  onProgress: (i: number) => void
) : Promise<TableRow[]> {
  switch (visitOrganization) {
  case 'raw':
    return Promise.resolve(resultData);
  case 'inline':
    // Organize with flexbox within the cell by the
    // formatter
    return Promise.resolve(resultData);
  case 'longitudinal':
    // the formatter splits into multiple cells
    return Promise.resolve(resultData);
  case 'crosssection':
    return new Promise((resolve) => {
      let rowNum = 0;
      const promises: Promise<TableRow[]>[] = [];
      for (const candidaterow of resultData) {
        promises.push(new Promise<TableRow[]>((resolve) => {
          // Collect list of visits for this candidate
          setTimeout( () => {
            const candidatevisits: {[visit: string]: boolean} = {};
            for (const i in candidaterow) {
              if (!candidaterow.hasOwnProperty(i)) {
                continue;
              }
              const dictionary = getDictionary(fields[i], fulldict);
              if (dictionary && dictionary.scope == 'session') {
                if (candidaterow[i] === null
                                || candidaterow[i] == '') {
                  continue;
                }
                const cellobj: any = JSON.parse(candidaterow[i]);
                for (const session in cellobj) {
                  if (!cellobj.hasOwnProperty(session)
                                   || session === 'keytype') {
                    continue;
                  }
                  const vl: string = cellobj[session].VisitLabel;
                  candidatevisits[vl] = true;
                }
              }
            }

            const dataRows: TableRow[] = [];
            for (const visit in candidatevisits) {
              if (!candidatevisits.hasOwnProperty(visit)) {
                continue;
              }
              const dataRow: TableRow = [];
              dataRow.push(visit);
              for (let i = 0; i < candidaterow.length; i++) {
                const dictionary = getDictionary(fields[i], fulldict);
                if (dictionary && dictionary.scope == 'session') {
                  if (candidaterow[i] === null
                                || candidaterow[i] == '') {
                    dataRow.push(null);
                    continue;
                  }
                  const allCells: SessionRowCell[] = Object.values(
                    JSON.parse(candidaterow[i]));
                  const values: SessionRowCell[] = allCells.filter(
                    (sessionval: SessionRowCell) => {
                      return sessionval.VisitLabel == visit;
                    }
                  );
                  switch (values.length) {
                  case 0:
                    dataRow.push(null);
                    break;
                  case 1:
                    switch (dictionary.cardinality) {
                    case 'many':
                      if (typeof values[0].values === 'undefined') {
                        dataRow.push(null);
                      } else {
                        const thevalues = values[0].values;
                        // I don't think this if statement should be required because of the
                        // above if statement, but without it typescript gives an error
                        // about Object.keys on possible type undefined.
                        if (!thevalues) {
                          dataRow.push(null);
                        } else {
                          dataRow.push(joinManyValues(thevalues, dictionary));
                        }
                      }
                      break;
                    default:
                      if (typeof values[0].value === 'undefined') {
                        dataRow.push(null);
                      } else {
                        dataRow.push(values[0].value);
                      }
                      break;
                    }
                    break;
                  default:
                    throw new Error('Too many visit values');
                  }
                } else {
                  dataRow.push(candidaterow[i]);
                }
              }
              dataRows.push(dataRow);
            }
            onProgress(rowNum++);
            resolve(dataRows);
          });
        }));
      }

      Promise.all(promises).then((values: TableRow[][]) => {
        const mappedData: TableRow[] = [];
        for (const row of values) {
          mappedData.push(...row);
        }
        resolve(mappedData);
      });
    });
  default: throw new Error('Unhandled visit organization');
  }
}

type LongitudinalExpansion = {
    value: string|null,
    dictionary: FieldDictionary
}
/**
 * Takes a longitudinal cell with n visits and convert it to
 * n cells to be displayed in the longitudinal display, for either
 * CSV or display.
 *
 * @param {string|null} value - The raw cell value
 * @param {number} fieldNo - the raw index of the field
 * @param {array} fields - The fields selected
 * @param {array} dict - The full dictionary
 * @returns {(LongitudinalExpansion)|null} - Expanded array of cells mapped
 *     to display value. Null in an array of LongitudinalExpansion[] implies
 *     the cell has no data. null being returned directly implies that
 *     there are no table cells to be added based on this data.
 */
function expandLongitudinalCells(
  value: string|null,
  fieldNo: number,
  fields: APIQueryField[],
  dict: FullDictionary
): LongitudinalExpansion[]|null {
  // We added num fields * num visits headers, but
  // resultData only has numFields rows. For each row
  // we add multiple table cells for the number of visits
  // for that fieldNo. ie. we treat cellPos as fieldNo.
  // This means we need to bail once we've passed the
  // number of fields we have in resultData.
  if (fieldNo >= fields.length) {
    return null;
  }
  // if candidate -- return directly
  // if session -- get visits from query def, put in <divs>
  const fieldobj = fields[fieldNo];
  const fielddict = getDictionary(fieldobj, dict);
  if (fielddict === null) {
    return null;
  }
  switch (fielddict.scope) {
  case 'candidate':
    if (fielddict.cardinality == 'many') {
      throw new Error('Candidate cardinality many not implemented');
    }
    return [{value: value, dictionary: fielddict}];
  case 'session':
    let displayedVisits: string[];
    if (fieldobj.visits) {
      displayedVisits = fieldobj.visits;
    } else {
      // All visits
      if (fielddict.visits) {
        displayedVisits = fielddict.visits;
      } else {
        displayedVisits = [];
      }
    }
    if (!displayedVisits) {
      displayedVisits = [];
    }
    let celldata: {[sessionid: string]: SessionRowCell};
    try {
      celldata = JSON.parse(value || '{}');
    } catch (e) {
      // This can sometimes happen when we go between Cross-Sectional
      // and Longitudinal and the data is in an inconsistent state
      // between renders, so instead of throwing an error (which crashes
      // the whole app), we just log to the console and return null.
      console.error('Internal error parsing: "' + value + '"');
      return null;
    }
    const values = displayedVisits.map((visit): LongitudinalExpansion => {
      if (!value) {
        return {value: null, dictionary: fielddict};
      }
      for (const session in celldata) {
        if (celldata[session].VisitLabel == visit) {
          const thissession: SessionRowCell = celldata[session];
          switch (fielddict.cardinality) {
          case 'many':
            if (thissession.values === undefined) {
              return {value: null, dictionary: fielddict};
            }
            return {
              value: joinManyValues(thissession.values, fielddict),
              dictionary: fielddict,
            };
          default:
            if (thissession.value !== undefined) {
              return {
                value: thissession.value,
                dictionary: fielddict,
              };
            }
            throw new Error('Value was undefined');
          }
        }
      }
      return {value: null, dictionary: fielddict};
    });
    return values;
  }
}

type ResultRecord = {
  key: string|number,
  cells: unknown[],
  // For a cell that lists its visits, the values without the visits' labels
  listed?: {[column: number]: unknown[]},
};

type ResultColumn = {
  // Names the column for the table's sort, filters and URL, the same in
  // every run
  id: string,
  label: string,
  group?: string,
  dict: FieldDictionary|null,
  // The visit label column added by the cross-sectional layout
  visit?: boolean,
  // A session field in the inline layout, one value per visit
  inline?: boolean,
  field?: APIQueryField,
  // The position of its value in a record's cells, or none while the query
  // has not returned the field yet
  cell?: number,
};

const NO_HEADERS: string[] = [];

// The tones of an instrument's own status fields
const STATUS_TONES: {[field: string]: {[value: string]: TagTone}} = {
  Administration: {All: 'success', Partial: 'warning'},
  Data_entry: {'Complete': 'success', 'In Progress': 'warning'},
  Validity: {Valid: 'success', Questionable: 'warning', Invalid: 'danger'},
};

/**
 * The name a field's column takes in the record table
 *
 * @param {APIQueryField} field - the field
 * @returns {string} - the name
 */
function fieldId(field: APIQueryField): string {
  return field.module + '.' + field.category + '.' + field.field;
}


/**
 * The value of an option as the user chose to see it, its label or its value
 *
 * @param {any} value - the stored value
 * @param {FieldDictionary} dict - the field's dictionary
 * @param {EnumDisplayTypes} enumDisplay - whether options show as labels
 * @returns {string} - the value to show
 */
function optionDisplay(
  value: unknown,
  dict: FieldDictionary,
  enumDisplay: EnumDisplayTypes,
): string {
  if (enumDisplay === EnumDisplayTypes.EnumLabel
      && dict.options && dict.labels) {
    const i = dict.options.indexOf(String(value));
    if (i !== -1) {
      return dict.labels[i];
    }
  }
  return String(value);
}

/**
 * The column type and filter that suit a field
 *
 * @param {FieldDictionary|null} dict - the field's dictionary
 * @param {EnumDisplayTypes} enumDisplay - whether options show as labels
 * @returns {object} - the column's type and filter
 */
function columnKind(
  dict: FieldDictionary|null,
  enumDisplay: EnumDisplayTypes,
): {type: ColumnType, filter: ColumnFilter} {
  if (dict === null) {
    return {type: 'text', filter: {type: 'text'}};
  }
  if (dict.cardinality === 'unique') {
    return {type: 'id', filter: {type: 'text'}};
  }
  switch (dict.type) {
  case 'integer':
  case 'decimal':
    // A field with several values in a cell shows them as text
    return dict.cardinality === 'many'
      ? {type: 'text', filter: {type: 'text'}}
      : {type: 'number', filter: {type: 'number-range'}};
  case 'date':
    return {type: 'date', filter: {type: 'date-range'}};
  case 'enumeration': {
    const options: {[value: string]: string} = {};
    for (const option of dict.options || []) {
      options[option] = optionDisplay(option, dict, enumDisplay);
    }
    return {type: 'text', filter: {type: 'multiselect', options}};
  }
  default:
    return {type: 'text', filter: {type: 'text'}};
  }
}

/**
 * Lays the query's rows out as records with one value per column, for the
 * visit layout the user chose
 *
 * @param {VisitOrgType} org - the visit layout
 * @param {string[]} headers - the headers organizeHeaders made
 * @param {TableRow[]} rows - the rows organizeData made
 * @param {APIQueryField[]} fields - the selected fields
 * @param {FullDictionary} fulldict - the data dictionary
 * @param {boolean} emptyVisits - whether visits with no data are listed
 * @param {EnumDisplayTypes} enumDisplay - whether options show as labels
 * @returns {object} - the columns and the records
 */
function layResults(
  org: VisitOrgType,
  headers: string[],
  rows: TableRow[],
  fields: APIQueryField[],
  fulldict: FullDictionary,
  emptyVisits: boolean,
  enumDisplay: EnumDisplayTypes,
): {columns: ResultColumn[], records: ResultRecord[]} {
  /**
   * A cell's value, or null when it is empty
   *
   * @param {string|null} cell - the cell as the API returned it
   * @returns {any} - the value
   */
  const plain = (cell: string|null) =>
    cell === null || cell === '' ? null : cellValue(cell);

  // Right after the layout changes, one render still has the headers of the
  // last layout, so nothing is laid out until the new headers arrive.
  let expected = fields.length;
  if (org === 'crosssection') {
    expected = fields.length + 1;
  } else if (org === 'longitudinal') {
    expected = fields.reduce((sum, field) => {
      const dict = getDictionary(field, fulldict);
      if (dict === null || dict.scope === 'candidate') {
        return sum + 1;
      }
      return sum + (field.visits || []).length;
    }, 0);
  }
  if (headers.length !== expected) {
    return {columns: [], records: []};
  }

  if (org === 'crosssection') {
    return {
      columns: [
        {id: 'visit', label: headers[0], dict: null, visit: true},
        ...fields.map((field, i) => ({
          id: fieldId(field),
          label: headers[i + 1],
          dict: getDictionary(field, fulldict),
          field,
        })),
      ],
      // A session field shows only the visits chosen for it
      records: rows.map((row, key) => ({
        key,
        cells: row.map((cell, n) => {
          const field = fields[n - 1];
          const dict = n === 0 ? null : getDictionary(field, fulldict);
          if (dict && dict.scope === 'session' && field.visits
              && !field.visits.includes(String(row[0]))) {
            return null;
          }
          return plain(cell);
        }),
      })),
    };
  }

  if (org === 'longitudinal') {
    const columns: ResultColumn[] = [];
    let h = 0;
    for (const field of fields) {
      const dict = getDictionary(field, fulldict);
      if (dict === null) {
        h++;
        continue;
      }
      if (dict.scope === 'candidate') {
        columns.push({id: fieldId(field), label: headers[h++], dict, field});
        continue;
      }
      for (const visit of field.visits || []) {
        const header = headers[h++];
        columns.push({
          id: fieldId(field) + '@' + visit,
          label: visit,
          group: header.slice(0, header.length - visit.length - 2),
          dict,
          field,
        });
      }
    }
    const records = rows.map((row, key) => ({
      key,
      cells: fields.flatMap((field, n) => {
        const dict = getDictionary(field, fulldict);
        if (dict === null || (dict.scope === 'session' && !field.visits)) {
          return [];
        }
        const cells = expandLongitudinalCells(row[n], n, fields, fulldict);
        return (cells || []).map((c) => plain(c.value));
      }),
    }));
    return {columns, records};
  }

  // Inline: one column per field, and a session field lists its visits
  const columns = fields.map((field, i) => {
    const dict = getDictionary(field, fulldict);
    return {
      id: fieldId(field),
      label: headers[i],
      dict,
      inline: dict !== null && dict.scope === 'session',
      field,
    };
  });
  const records = rows.map((row, key) => {
    const values: {[column: number]: unknown[]} = {};
    const cells = row.map((cell, n) => {
      const dict = columns[n]?.dict;
      if (!dict || dict.scope !== 'session') {
        return plain(cell);
      }
      const visits = fields[n].visits || dict.visits || [];
      let sessions: {[id: string]: SessionRowCell} = {};
      try {
        sessions = cell ? JSON.parse(cell) : {};
      } catch (e) {
        return null;
      }
      const listed: string[] = [];
      values[n] = [];
      for (const visit of visits) {
        const session = Object.values(sessions).find(
          (s) => s.VisitLabel === visit
        );
        let shown: string|null = null;
        if (session && dict.cardinality === 'many' && session.values) {
          shown = joinManyValues(session.values, dict);
          values[n].push(...Object.values(session.values));
        } else if (session && session.value !== undefined
            && session.value !== null && session.value !== '') {
          shown = optionDisplay(cellValue(session.value), dict, enumDisplay);
          values[n].push(cellValue(session.value));
        }
        // A field with one visit shows its value alone, so the CSV holds
        // the value
        if (visits.length === 1) {
          return shown;
        }
        if (shown !== null || emptyVisits) {
          listed.push(visit + ': ' + (shown ?? '–'));
        }
      }
      return listed;
    });
    return {key, cells, listed: values};
  });
  return {columns, records};
}

/**
 * Keys each record by its candidate's identifier, and its visit in the one row
 * per visit layout, when an identifier such as the PSCID is among the fields,
 * so a record keeps its key when the rows are laid out again. Otherwise the
 * records keep their position as their key.
 *
 * @param {ResultRecord[]} records - the records, keyed by position
 * @param {ResultColumn[]} columns - the columns
 * @returns {ResultRecord[]} - the records with their keys
 */
function keyByCandidate(
  records: ResultRecord[],
  columns: ResultColumn[],
): ResultRecord[] {
  const id = columns.findIndex((col) => col.dict?.cardinality === 'unique');
  if (id === -1) {
    return records;
  }
  const visit = columns.findIndex((col) => col.visit);
  const keys = records.map((record) => String(record.cells[id])
    + (visit === -1 ? '' : '@' + String(record.cells[visit])));
  if (new Set(keys).size !== keys.length) {
    return records;
  }
  return records.map((record, i) => ({...record, key: keys[i]}));
}

/**
 * The query's results in the record table, laid out by visit as the user
 * chose
 *
 * @param {object} props - React props
 * @param {VisitOrgType} props.visitOrganization - the visit layout
 * @param {string[]} props.headers - the headers organizeHeaders made
 * @param {TableRow[]} props.rows - the rows to show
 * @param {APIQueryField[]} props.fields - the selected fields, in the order
 *                                         of their columns
 * @param {APIQueryField[]} props.laidFields - the fields the rows hold, when
 *                                    some selected ones are still loading
 * @param {CategoriesAPIReturn} props.categories - every module and category
 * @param {FullDictionary} props.fulldictionary - the data dictionary
 * @param {boolean} props.emptyVisits - whether visits with no data are listed
 * @param {EnumDisplayTypes} props.enumDisplay - whether options show as labels
 * @param {boolean} props.loading - whether the rows are still coming
 * @param {number} props.progress - how far the loading is, out of 100
 * @param {ReactNode} props.controls - more controls for the toolbar
 * @param {string} props.emptyMessage - what shows when no row matches
 * @param {function} props.start - what shows in place of the table, given
 *                                 what opens an action's panel
 * @param {ReactNode} props.waiting - what shows over blank rows until the
 *                                    query runs
 * @param {TableAction[]} props.actions - the table's own actions
 * @param {ReactNode} props.tabs - tabs shown at the toolbar's start
 * @param {boolean} props.idle - whether no query has run yet, so the table
 *                               shows the fields' columns and no rows
 * @param {function} props.onColumnMove - called with the columns' names when
 *                                        the user moves one
 * @returns {React.ReactElement} - the table
 */
function ResultsTable(props: {
  visitOrganization: VisitOrgType,
  headers: string[],
  rows: TableRow[],
  fields: APIQueryField[],
  laidFields?: APIQueryField[],
  categories: CategoriesAPIReturn,
  fulldictionary: FullDictionary,
  emptyVisits: boolean,
  enumDisplay: EnumDisplayTypes,
  loading?: boolean,
  progress?: number,
  controls?: ReactNode,
  emptyMessage?: string,
  start?: (open: (action: string) => void) => ReactNode,
  waiting?: ReactNode,
  actions?: TableAction[],
  tabs?: ReactNode,
  idle?: boolean,
  onColumnMove?: (order: string[]) => void,
}) {
  const {t} = useTranslation('dataquery');
  const laidFields = props.laidFields || props.fields;
  const laid = useMemo(() => {
    try {
      return layResults(
        props.visitOrganization,
        props.headers,
        props.rows,
        laidFields,
        props.fulldictionary,
        props.emptyVisits,
        props.enumDisplay,
      );
    } catch (e) {
      // The rows can lag a render behind the layout, so the table waits
      // for the next render.
      return {columns: [], records: []};
    }
  }, [
    props.visitOrganization, props.headers, props.rows, laidFields,
    props.fulldictionary, props.emptyVisits, props.enumDisplay,
  ]);
  // Until the rows are laid out, the table shows a column per field
  const waiting = laid.columns.length === 0;
  const records = useMemo(
    () => waiting ? [] : keyByCandidate(laid.records, laid.columns),
    [laid, waiting]
  );
  const columns = useMemo(() => {
    const laidColumns = laid.columns.map((col, cell) => ({...col, cell}));
    return [
      ...laidColumns.filter((col) => !col.field),
      ...props.fields.flatMap((field): ResultColumn[] => {
        const id = fieldId(field);
        if (!waiting && laidFields.some((f) => fieldId(f) === id)) {
          return laidColumns.filter(
            (col) => col.field && fieldId(col.field) === id
          );
        }
        return [{
          id,
          label: field.field,
          dict: getDictionary(field, props.fulldictionary),
          field,
        }];
      }),
    ];
  }, [laid, waiting, laidFields, props.fields, props.fulldictionary]);

  const tableColumns: Column<ResultRecord>[] = useMemo(() => columns.map((
    col, i
  ) => {
    const cell = col.cell ?? -1;
    let kind = columnKind(col.dict, props.enumDisplay);
    if (col.visit) {
      const options: {[visit: string]: string} = {};
      for (const record of records) {
        const visit = record.cells[cell];
        if (typeof visit === 'string') {
          options[visit] = visit;
        }
      }
      kind = {type: 'text', filter: {type: 'multiselect', options}};
    } else if (col.inline) {
      // The cell is text, and its filter is the field's own
      kind = {type: 'text', filter: kind.filter};
    }
    const dict = col.dict;
    const isLink = dict !== null && dict.type === 'URI'
      && dict.cardinality !== 'many';
    // A field shows by its short name, with its instrument in the tooltip,
    // and the CSV keeps its full name
    let label = col.label;
    let group = col.group;
    if (col.field) {
      const short = shortName(col.field.category, col.field.field);
      label = col.group ? short + ' · ' + col.label : short;
      group = props.categories.categories[col.field.module]
        ?.[col.field.category] || col.field.category;
    }
    const tones = col.field?.module === 'instruments'
      ? STATUS_TONES[shortName(col.field.category, col.field.field)]
      : undefined;
    return {
      name: col.id,
      label,
      exportLabel: col.group ? col.group + ': ' + col.label : col.label,
      description: col.dict ? stripHTML(col.dict.description) : undefined,
      group,
      type: kind.type,
      filter: kind.filter,
      sticky: i === 0,
      pending: !waiting && col.cell === undefined,
      groupable: col.visit,
      /**
       * The record's value in this column
       *
       * @param {ResultRecord} record - the record
       * @returns {any} - the value
       */
      value: (record: ResultRecord) => record.cells[cell] ?? null,
      filterValue: col.inline && kind.filter.type !== 'text'
        ? (record: ResultRecord) => record.listed?.[cell] ?? null
        : undefined,
      // A cell that lists its visits puts each one's label before its value
      tag: tones && ((value: string) =>
        tones[value.slice(value.lastIndexOf(': ') + 1).trim()]),
      link: isLink
        ? (value: unknown) => value ? String(value) : undefined
        : undefined,
    };
  }), [columns, records, waiting, props.categories, props.enumDisplay]);

  // The record panel and the filters show each instrument's fields together,
  // under the candidate's identifier
  const idColumn = columns.find((col) => col.dict?.cardinality === 'unique');
  const sections: {label: string, fields: string[]}[] = [];
  for (const column of tableColumns) {
    if (column.group && column.name !== idColumn?.id) {
      const section = sections.find((s) => s.label === column.group);
      if (section) {
        section.fields.push(column.name);
      } else {
        sections.push({label: column.group, fields: [column.name]});
      }
    }
  }
  return <RecordTable
    name="dataqueryResults"
    title={t('Data Query Tool', {ns: 'dataquery'})}
    records={records}
    columns={tableColumns}
    recordKey={(record) => record.key}
    loading={!props.idle && (waiting || props.loading)}
    progress={props.progress}
    controls={props.controls}
    actions={props.actions}
    tabs={props.tabs}
    onColumnMove={props.onColumnMove}
    emptyMessage={props.emptyMessage}
    start={props.start}
    waiting={props.waiting}
    filtersNote={t('Filters narrow the rows already shown, without running '
      + 'the query again. To choose which candidates the query returns, use '
      + 'Conditions.', {ns: 'dataquery'})}
    viewTabs={false}
    recordLayout={{title: idColumn?.id, sections}}
    csv={{filename: 'data'}}
    fill
  />;
}

/**
 * Get the data dictionary for a specific field
 *
 * @param {APIQueryField} fieldobj - The field in the format of props.fields
 * @param {FullDictionary} dict - the full data dictionary
 * @returns {FieldDictionary?} - The field dictionary for this field
 */
function getDictionary(
  fieldobj: APIQueryField,
  dict: FullDictionary,
): FieldDictionary|null {
  if (!dict || !fieldobj
        || !dict[fieldobj.module]
        || !dict[fieldobj.module][fieldobj.category]
        || !dict[fieldobj.module][fieldobj.category][fieldobj.field]
  ) {
    return null;
  }
  return dict[fieldobj.module][fieldobj.category][fieldobj.field];
}

type VisitOrgType = 'raw' | 'inline' | 'longitudinal' | 'crosssection';
type HeaderDisplayType = 'fieldname' | 'fielddesc' | 'fieldnamedesc';
/**
 * Generate the appropriate table headers based on the visit
 * organization
 *
 * @param {array} fields - the selected fields
 * @param {string} org - the visit organization
 * @param {string} display - the header display format
 * @param {object} fulldict - the data dictionary
 * @param {any} t - useTranslation
 * @param {function} onProgress - Callback to indicate progress in processing
 * @returns {array} - A promise which resolves to the array of headers to display
 *                    in the frontend table
 */
function organizeHeaders(
  fields: APIQueryField[],
  org: VisitOrgType,
  display: HeaderDisplayType,
  fulldict: FullDictionary,
  t: any,
  onProgress: (i: number) => void): Promise<string[]> {
  /**
   * Format a header according to the selected display type
   *
   * @param {APIQueryField} header - The header to format
   * @returns {string} - The string to display to the user
   */
  const formatHeader = (header: APIQueryField): string => {
    switch (display) {
    case 'fieldname': return header.field;
    case 'fielddesc': return getDictionaryDescription(
      header.module,
      header.category,
      header.field,
      fulldict
    );
    case 'fieldnamedesc': return header.field +
                ': ' + getDictionaryDescription(
      header.module,
      header.category,
      header.field,
      fulldict
    );
    default:
      throw new Error('Unhandled field display type');
    }
  };
  switch (org) {
  case 'raw':
    return Promise.resolve(fields.map((val, i) => {
      onProgress(i);
      return formatHeader(val);
    }));
  case 'inline':
    return Promise.resolve(fields.map((val, i) => {
      onProgress(i);
      return formatHeader(val);
    }));
  case 'longitudinal':
    const headers: string[] = [];
    let i = 0;
    for (const field of fields) {
      i++;
      const dict = getDictionary(field, fulldict);

      if (dict === null) {
        headers.push(t('Internal error', {ns: 'dataquery'}));
      } else if (dict.scope == 'candidate') {
        headers.push(formatHeader(field));
      } else {
        if (typeof field.visits !== 'undefined') {
          for (const visit of field.visits) {
            headers.push(formatHeader(field) + ': ' + visit);
          }
        }
      }
      onProgress(i);
    }
    // Split session level selections into multiple headers
    return Promise.resolve(headers);
  case 'crosssection':
    return new Promise( (resolve) => {
      setTimeout( () => {
        resolve(['Visit Label',
          ...fields.map((val, i) => {
            onProgress(i);
            return formatHeader(val);
          }),
        ]);
      });
    });
  default: throw new Error('Unhandled visit organization');
  }
}

/**
 * The fields sorted into the order of their columns
 *
 * @param {APIQueryField[]} fields - the fields
 * @param {string[]} order - the columns' names, in order
 * @returns {APIQueryField[]} - the fields in that order
 */
function inColumnOrder(fields: APIQueryField[], order: string[]) {
  /**
   * Where a field's first column is. A field's columns are named after
   * it, one for each visit when the visits are columns.
   *
   * @param {APIQueryField} field - the field
   * @returns {number} - the column's position
   */
  const at = (field: APIQueryField) => order.findIndex((name) =>
    name === fieldId(field) || name.startsWith(fieldId(field) + '@'));
  return [...fields].sort((a, b) => at(a) - at(b));
}

export {ResultsTable, EnumDisplayTypes, inColumnOrder};
export default ViewData;
