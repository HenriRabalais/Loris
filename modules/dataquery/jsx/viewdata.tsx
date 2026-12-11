import swal from 'sweetalert2';
import {useState, useEffect, useMemo, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';

import fetchDataStream from 'jslib/fetchDataStream';

import DataTable from 'jsx/DataTable';
import RecordTable, {
  Column, ColumnFilter, ColumnType, TableAction,
} from 'jsx/table/RecordTable';
import {SelectElement, CheckboxElement} from 'jsx/Form';
import Select from 'jsx/Select';
import Toggle from 'jsx/Toggle';
import Icon from 'jsx/Icon';
import {APIQueryField, APIQueryObject} from './types';
import {QueryGroup} from './querydef';
import {FullDictionary, FieldDictionary} from './types';
import {calcPayload} from './calcpayload';
import getDictionaryDescription from './getdictionarydescription';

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
 * Renders a single table cell value, converting from JSON string to
 * normal string if necessary.
 *
 * @param {object} props - React props
 * @param {string} props.data - The JSON string to display
 * @returns {React.ReactElement} - the Table Cell
 */
function TableCell(props: {data: string}) {
  return <td>{cellValue(props.data)}</td>;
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

/**
 * Returns the value to display for a field.
 *
 * @param {object} props - React props
 * @param {any} props.value - the value to be formatted
 * @param {FieldDictionary} props.dictionary - The field's dictionary
 * @param {EnumDisplayTypes} props.enumDisplay - The format to display enums
 * @returns {React.ReactElement} - the mapped value
 */
function DisplayValue(props: {
    value: any,
    dictionary: FieldDictionary,
    enumDisplay: EnumDisplayTypes}
) {
  let display = props.value;
  switch (props.enumDisplay) {
  case EnumDisplayTypes.EnumLabel:
    if (props.dictionary.labels && props.dictionary.options) {
      for (let i = 0; i < props.dictionary.options.length; i++) {
        if (props.dictionary.options[i] == props.value) {
          display= props.dictionary.labels[i];
          break;
        }
      }
    }
    break;
  }

  if (props.value === true) {
    return 'True';
  } else if (props.value === false) {
    return 'False';
  }

  if (props.dictionary.type == 'URI') {
    switch (props.dictionary.cardinality) {
    case 'many':
      // Split the string and map to multiple <a> tags
      const urls = String(props.value).split(';');
      display = (
        urls.map((url, i) => (
          <span key={i}>
            <a href={url.trim()}>{url.trim()}</a>
            {i < urls.length - 1 && '; '}
          </span>
        ))
      );
      break;
    default:
      display = (
        <a href={props.value}>
          {display}
        </a>
      );
    }
  }
  return display;
}

/**
 * Display a progress bar.
 *
 * @param {object} props - React props
 * @param {string} props.type - the type of progress being displayed
 * @param {number} props.value - The current value
 * @param {number} props.max - The maximum value
 * @returns {React.ReactElement} - The ProgressBar element
 */
function ProgressBar(props: {type: string, value: number, max: number}) {
  const {t} = useTranslation('dataquery');
  switch (props.type) {
  case 'loading':
    return (<div>
      <label htmlFor="loadingprogress">{t('Loading data:',
        {ns: 'dataquery'})}</label>
      <progress id="loadingprogress"
        value={props.max > 0 ? props.value : undefined}
        max={props.max > 0 ? props.max : undefined}>
        {t('{{value}} of {{max}} candidates',
          {ns: 'dataquery', value: props.value, max: props.max})}
      </progress>
    </div>);
  case 'headers':
    return (<div>
      <label htmlFor="loadingprogress">{t('Organizing headers:',
        {ns: 'dataquery'})}</label>
      <progress id="loadingprogress"
        value={props.value} max={props.max}>
        {t('{{value}} of {{max}} columns', {ns: 'dataquery',
          value: props.value, max: props.max})}
      </progress>
    </div>);
  case 'dataorganization':
    return (<div>
      <label htmlFor="loadingprogress">{t('Organizing data:',
        {ns: 'dataquery'})}</label>
      <progress id="loadingprogress"
        value={props.value} max={props.max}>
        {t('{{value}} of {{max}} columns', {ns: 'dataquery',
          value: props.value, max: props.max})}
      </progress>
    </div>);
  }
  return <h2>{t('Invalid progress type: {{type}}', {ns: 'dataquery',
    type: props.type})}</h2>;
}

type RunQueryType = {
  loading: boolean,
  data: string[][],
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
 * @returns {RunQueryType} - a description of the status of the loading and the loaded values
 */
function useRunQuery(
  fields: APIQueryField[],
  filters: QueryGroup,
  onRun: () => void
): RunQueryType {
  const [expectedResults, setExpectedResults] = useState<number>(0);
  const [resultData, setResultData] = useState<string[][]>([]);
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
            setResultData(resultbuffer);
            setLoading(false);
          },
          'post',
        );
        onRun(); // forces query list to be reloaded
      }
    ).catch(
      (msg) => {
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
    data: resultData,
    received: received,
    totalcount: expectedResults,
  };
}

type DataOrganizationType = {
    headers: string[],
    data: TableRow[],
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
 * @returns {object} - the headers and data re-organised according to the user's selection
 */
function useDataOrganization(
  queryData: RunQueryType,
  visitOrganization: VisitOrgType,
  headerDisplay: HeaderDisplayType,
  fields: APIQueryField[],
  fulldictionary: FullDictionary,
  refreshKey = '',
) : DataOrganizationType {
  const [tableData, setTableData] = useState<TableRow[]>([]);
  const [orgStatus, setOrgStatus]
        = useState<'headers'|'data'|'done'|null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [headers, setHeaders] = useState<string[]>([]);
  const {t} = useTranslation();

  useEffect( () => {
    if (queryData.loading == true) {
      return;
    }
    setOrgStatus('headers');
    organizeHeaders(fields,
      visitOrganization,
      headerDisplay,
      fulldictionary,
      t,
      (i) => setProgress(i),
    ).then( (headers: string[]) => {
      setHeaders(headers);
      setOrgStatus('data');

      organizeData(
        queryData.data,
        visitOrganization,
        fulldictionary,
        fields,
        (i) => setProgress(i),
      ).then((data: TableRow[]) => {
        setTableData(data);
        setOrgStatus('done');
      });
    });
  }, [
    visitOrganization, headerDisplay, queryData.loading, queryData.data,
    refreshKey,
  ]);
  return {
    'headers': headers,
    'data': tableData,

    'status': orgStatus,
    'progress': progress,
  };
}

/**
 * The View Data tab
 *
 * @param {object} props - React props
 * @param {any} props.t - useTranslation
 * @param {APIQueryField[]} props.fields - The selected fields
 * @param {QueryGroup} props.filters - The selected filters
 * @param {object} props.fulldictionary - the data dictionary
 * @param {function} props.onRun - Callback for when the query is run
 * @param {APIQueryField[]} props.queryFields - The fields the query runs on,
 *                                    when the visits shown can differ
 * @param {boolean} props.compact - Whether the results show in the record
 *                                   table, with its layout in the toolbar
 * @param {TableAction[]} props.actions - the record table's own actions
 * @returns {React.ReactElement} - The ViewData tab
 */
function ViewData(props: {
    t: any
    fields: APIQueryField[],
    filters: QueryGroup,
    onRun: () => void
    fulldictionary: FullDictionary,
    queryFields?: APIQueryField[],
    compact?: boolean,
    actions?: TableAction[],
}) {
  const {t} = props;
  const [visitOrganization, setVisitOrganization]
        = useState<VisitOrgType>('inline');
  const [headerDisplay, setHeaderDisplay]
        = useState<HeaderDisplayType>(
          props.compact ? 'fieldname' : 'fieldnamedesc'
        );
  const [enumDisplay, setEnumDisplay]
        = useState<EnumDisplayTypes>(EnumDisplayTypes.EnumLabel);
  const queryData = useRunQuery(
    props.queryFields || props.fields,
    props.filters,
    props.onRun
  );
  const organizedData = useDataOrganization(
    queryData,
    visitOrganization,
    headerDisplay,
    props.fields,
    props.fulldictionary,
    props.queryFields
      ? JSON.stringify(props.fields.map((field) => field.visits))
      : '',
  );
  const [emptyVisits, setEmptyVisits] = useState<boolean>(!props.compact);
  const [showEmptyCandidates, setShowEmptyCandidates]
        = useState<boolean>(!props.compact);
  const [tableStyle, setTableStyle] = useState<'record'|'classic'>('record');

  // Candidate scoped fields are skipped when looking for data, so the filter
  // can only tell rows apart when some other field is selected.
  const hasNonCandidateFields = props.fields.some((field) => {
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

    for (let i = 0; i < props.fields.length; i++) {
      const field = props.fields[i];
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

  if (props.compact) {
    const done = !queryData.loading && organizedData.status === 'done';
    // Fetching the rows takes most of the time, laying them out the rest.
    let progress = 0;
    if (queryData.loading) {
      progress = queryData.totalcount
        ? 90 * queryData.received / queryData.totalcount
        : 0;
    } else if (organizedData.status === 'headers') {
      progress = 90;
    } else if (organizedData.status === 'data' && queryData.data.length) {
      progress = 90 + 10 * organizedData.progress / queryData.data.length;
    }
    let rows: TableRow[] = [];
    if (done) {
      rows = (showEmptyCandidates || !hasNonCandidateFields)
        ? organizedData.data
        : organizedData.data.filter(rowHasData);
    }
    const layouts = {
      inline: t('One row per candidate', {ns: 'dataquery'}),
      crosssection: t('One row per visit', {ns: 'dataquery'}),
      longitudinal: t('Visits as columns', {ns: 'dataquery'}),
    };
    return <ResultsTable
      actions={props.actions}
      visitOrganization={visitOrganization}
      headers={done ? organizedData.headers : []}
      rows={rows}
      fields={props.fields}
      fulldictionary={props.fulldictionary}
      emptyVisits={false}
      enumDisplay={enumDisplay}
      loading={!done}
      progress={done ? undefined : progress}
      emptyMessage={hasNonCandidateFields && !showEmptyCandidates
        ? t('No candidates have data in these fields.', {ns: 'dataquery'})
        : t('No candidates match the query.', {ns: 'dataquery'})}
      controls={<>
        <Select
          appearance="button"
          multiple={false}
          icon={<Icon name="calendar" />}
          options={layouts}
          value={[visitOrganization]}
          onChange={(chosen) => {
            if (chosen.length > 0) {
              setVisitOrganization(chosen[0] as VisitOrgType);
            }
          }}
        />
        <Toggle
          name="emptycandidates"
          checked={showEmptyCandidates || !hasNonCandidateFields}
          disabled={!hasNonCandidateFields}
          onChange={setShowEmptyCandidates}
          label={t('Candidates with no data', {ns: 'dataquery'})}
        />
      </>}
    />;
  }

  let queryTable;
  if (queryData.loading) {
    queryTable = <ProgressBar
      type='loading'
      value={queryData.received}
      max={queryData.totalcount} />;
  } else {
    switch (organizedData['status']) {
    case null:
      return queryTable = <h2>{t('Query not yet run')}</h2>;
    case 'headers':
      queryTable = <ProgressBar
        type='headers'
        value={organizedData.progress}
        max={props.fields.length} />;
      break;
    case 'data':
      queryTable = <ProgressBar
        type='dataorganization'
        value={organizedData.progress}
        max={queryData.data.length} />;
      break;
    case 'done':
      try {
        // Filter out empty candidates if toggle is off. In Cross-sectional
        // mode each row is a single visit, so this also drops empty visits.
        const filteredData = (showEmptyCandidates || !hasNonCandidateFields)
          ? organizedData.data
          : organizedData.data.filter(rowHasData);

        if (filteredData.length === 0) {
          queryTable = (
            <div className='alert alert-info no-result-found-panel'>
              <strong>{t('No result found.', {ns: 'loris'})}</strong>
            </div>
          );
        } else if (tableStyle === 'record' && visitOrganization !== 'raw') {
          queryTable = <ResultsTable
            key={visitOrganization + headerDisplay}
            visitOrganization={visitOrganization}
            headers={organizedData.headers}
            rows={filteredData}
            fields={props.fields}
            fulldictionary={props.fulldictionary}
            emptyVisits={emptyVisits}
            enumDisplay={enumDisplay}
          />;
        } else {
          queryTable = <DataTable
            key={String(showEmptyCandidates)}
            rowNumLabel={t('Row Number')}
            fields={organizedData.headers.map(
              (val: string) => {
                return {show: true, label: val};
              })
            }
            data={filteredData}
            getMappedCell={
              organizedMapper(
                visitOrganization,
                props.fields,
                props.fulldictionary,
              )
            }
            getFormattedCell={
              organizedFormatter(
                queryData.data,
                visitOrganization,
                props.fields,
                props.fulldictionary,
                emptyVisits,
                enumDisplay,
                props.t
              )
            }
            hide={
              {
                rowsPerPage: false,
                defaultColumn: true,
                downloadCSV: visitOrganization == 'inline',
              }
            }
          />;
        }
      } catch (e) {
        // OrganizedMapper/Formatter can throw an error
        // before the loading is complete
        return <div>{t('Loading...', {ns: 'loris'})}</div>;
      }
      break;
    default:
      throw new Error('Unhandled organization status');
    }
  }

  const emptyVisitsCheckbox = visitOrganization === 'inline' ? (
    <CheckboxElement
      name="emptyvisits"
      value={emptyVisits}
      label={t('Display empty visits?', {ns: 'dataquery'})}
      onUserInput={
        (name: string, value: boolean) =>
          setEmptyVisits(value)
      }
    />
  ) : null;

  const emptyCandidatesCheckbox = (
    <CheckboxElement
      name="emptycandidates"
      value={showEmptyCandidates || !hasNonCandidateFields}
      disabled={!hasNonCandidateFields}
      label={t('Show candidates with no data', {ns: 'dataquery'})}
      onUserInput={
        (name: string, value: boolean) =>
          setShowEmptyCandidates(value)
      }
    />
  );
  return <div className="dataquery-view-container">
    <div>
      <SelectElement
        name='tablestyle'
        options={{
          'record': t('Record table (trial)', {ns: 'dataquery'}),
          'classic': t('Classic table', {ns: 'dataquery'}),
        }}
        label={t('Table', {ns: 'dataquery'})}
        value={tableStyle}
        multiple={false}
        emptyOption={false}
        onUserInput={
          (name: string, value: 'record'|'classic') => setTableStyle(value)
        }
        sortByValue={false}
      />
      <SelectElement
        name='headerdisplay'
        options={{
          'fieldname': t('Field Name'),
          'fielddesc': t('Field Description'),
          'fieldnamedesc': t('Field Name: Field Description'),
        }}
        label={t('Header Display Format')}
        value={headerDisplay}
        multiple={false}
        emptyOption={false}
        onUserInput={
          (name: string, value: HeaderDisplayType) =>
            setHeaderDisplay(value)
        }
        sortByValue={false}
      />
      <SelectElement
        name='visitorganization'
        options={{
          'crosssection': t('Rows (Cross-sectional)', {ns: 'dataquery'}),
          'longitudinal': t('Columns (Longitudinal)', {ns: 'dataquery'}),
          'inline': t('Inline values (no download)', {ns: 'dataquery'}),
          'raw': t('Raw JSON (debugging only)', {ns: 'dataquery'}),
        }}
        label={t('Display visits as', {ns: 'dataquery'})}
        value={visitOrganization}
        multiple={false}
        emptyOption={false}
        onUserInput={
          (name: string, value: VisitOrgType) =>
            setVisitOrganization(value)
        }
        sortByValue={false}
      />
      <SelectElement
        name='enumdisplay'
        options={{
          'labels': t('Label', {ns: 'dataquery', count: 99}),
          'values': t('Value', {ns: 'dataquery', count: 99}),
        }}
        label={t('Display options as', {ns: 'dataquery'})}
        value={enumDisplay == EnumDisplayTypes.EnumLabel
          ? 'labels'
          : 'values'}
        multiple={false}
        emptyOption={false}
        onUserInput={
          (name: string, value: string) => {
            if (value == 'labels') {
              setEnumDisplay(EnumDisplayTypes.EnumLabel);
            } else {
              setEnumDisplay(EnumDisplayTypes.EnumValue);
            }
          }
        }
        sortByValue={false}
      />
      {emptyCandidatesCheckbox}
      {emptyVisitsCheckbox}
    </div>
    {queryTable}
  </div>;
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

/**
 * Return a cell formatter specific to the options chosen for a CSV
 *
 * @param {string} visitOrganization - The visit organization
 *                                     option selected
 * @param {array} fields - The fields selected
 * @param {array} dict - The full dictionary
 * @returns {function} - the appropriate column formatter for this data organization
 */
function organizedMapper(
  visitOrganization: VisitOrgType,
  fields: APIQueryField[],
  dict: FullDictionary
) {
  switch (visitOrganization) {
  case 'raw':
    return (fieldlabel: string, value: string|null): string => {
      if (value === null) {
        return '';
      }
      return value;
    };
  case 'crosssection':
    return (fieldlabel: string, value: string|null): string => {
      if (value === null) {
        return '';
      }

      return cellValue(value);
    };
  case 'longitudinal':
    return (label: string,
      value: string|null,
      row: TableRow,
      headers: string[],
      fieldNo: number): (string|null)[]|string|null => {
      if (value === null) {
        return '';
      }
      const cells = expandLongitudinalCells(value, fieldNo, fields, dict);
      if (cells === null) {
        return null;
      }
      return cells.map( (cell: LongitudinalExpansion): string => {
        if (cell.value === null) {
          return '';
        }
        return cellValue(cell.value);
      });
    };
  default: return (): string => 'error';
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

/**
 * Return a cell formatter specific to the options chosen
 *
 * @param {array} resultData - The result of the query
 * @param {string} visitOrganization - The visit organization
 *                                     option selected
 * @param {array} fields - The fields selected
 * @param {array} dict - The full dictionary
 * @param {boolean} displayEmptyVisits -  Whether visits with
 *                                        no data should be displayed
 * @param {EnumDisplayTypes} enumDisplay -  The format to display
 *                                          enum values
 * @param {any} t - useTranslation
 *
 * @returns {function} - the appropriate column formatter for
                         this data organization
 */
function organizedFormatter(
  resultData: string[][],
  visitOrganization: VisitOrgType,
  fields: APIQueryField[],
  dict: FullDictionary,
  displayEmptyVisits: boolean,
  enumDisplay: EnumDisplayTypes,
  t: any,
) {
  let callback;
  switch (visitOrganization) {
  case 'raw':
    /**
     * Callback to return the raw JSON data as returned by the API, in
     * table form for the DataTable
     *
     * @param {string} label - The table header
     * @param {string} cell - The cell value
     * @returns {React.ReactElement} - The table cell
     */
    callback = (label: string, cell: string): ReactNode => {
      return <td>{cell}</td>;
    };
    return callback;
  case 'inline':
    /**
     * Callback to format the data as inline data, with a list for each
     * session inside of a cell for the candidate.
     *
     * @param {string} label - The table header
     * @param {string} cell - The cell value
     * @param {string[]} row - The entire row
     * @param {string[]} headers - The entire row's headers
     * @param {number} fieldNo - the cell index
     * @returns {React.ReactElement} - The table cell
     */
    callback = (
      label: string,
      cell: string,
      row: TableRow,
      headers: string[],
      fieldNo: number
    ): ReactNode => {
      // if candidate -- return directly
      // if session -- get visits from query def, put in <divs>
      const fieldobj = fields[fieldNo];
      const fielddict = getDictionary(fieldobj, dict);
      if (fielddict === null) {
        return null;
      }
      if (fielddict.scope == 'candidate') {
        if (cell === '') {
          return <td><i>{t('(No data)', {ns: 'dataquery'})}</i></td>;
        }
        switch (fielddict.cardinality) {
        case 'many':
          return <td><i>{t('(Not implemented)', {ns: 'dataquery'})}</i></td>;
        case 'single':
        case 'unique':
        case 'optional':
          return <TableCell data={cell} />;
        default:
          return (<td>
            <i>{t('(Internal Error. Unhandled cardinality: {{cardinality}})',
              {ns: 'dataquery', cardinality: fielddict.cardinality})}</i>
          </td>);
        }
      }
      let val: React.ReactNode;
      if (fielddict.scope == 'session') {
        let displayedVisits: string[];
        if (fields[fieldNo] && fields[fieldNo].visits) {
          // need to explicitly tell typescript it's defined otherwise
          // it thinks visits is string[]|undefined
          displayedVisits = fields[fieldNo].visits as string[];
        } else {
          // All visits
          if (fielddict.visits) {
            displayedVisits = fielddict.visits;
          } else {
            displayedVisits = [];
          }
        }
        switch (fielddict.cardinality) {
        case 'many':
          val = displayedVisits.map((visit): React.ReactNode => {
            let hasdata = false;
            /**
             * Map the JSON string from the cell returned by the
             * API to a string to display to the user in the
             * frontend for this visit.
             *
             * @param {string} visit - The visit being displayed
             * @param {string} cell - The raw cell value
             * @returns {string|null} - the display string
             */
            const visitval = (visit: string, cell: string) => {
              if (cell === '') {
                return null;
              }

              try {
                const json = JSON.parse(cell);
                for (const sessionid in json) {
                  if (json[sessionid].VisitLabel == visit) {
                    const values = json[sessionid].values;
                    return (<dl>{
                      Object.keys(values).map(
                        (keyid: string):
                                                  React.ReactNode => {
                          const val = values[keyid];
                          if (val === null) {
                            return;
                          }
                          hasdata = true;
                          // Workarounds for line length
                          const f = fielddict;
                          const e = enumDisplay;
                          const dval = (
                            <DisplayValue
                              value={val}
                              dictionary={f}
                              enumDisplay={e}
                            />
                          );

                          return (
                            <div style={{
                              margin: '1ex',
                            }}>
                              {keyid !== val && <dt>{keyid}</dt>}
                              <dd>{dval}</dd>
                            </div>
                          );
                        })
                    }
                    </dl>);
                  }
                }
                return null;
              } catch (e) {
                console.error(e);
                return <i>({t('Internal error', {ns: 'dataquery'})})</i>;
              }
            };
            let theval = visitval(visit, cell);
            if (!displayEmptyVisits && !hasdata) {
              return null;
            }
            if (theval === null) {
              theval = <i>{t('(No data)', {ns: 'dataquery'})}</i>;
            }
            return (<div key={visit} className="dataquery-session-row">
              <div style={
                {
                  fontWeight: 'bold',
                  padding: '1em',
                }
              }
              >{visit}
              </div>
              <div style={
                {padding: '1em'}
              }>
                {theval}
              </div>
            </div>);
          });
          break;
        default:
          val = displayedVisits.map((visit) => {
            let hasdata = false;
            /**
             * Maps the JSON value from the session to a list of
             * values to display to the user
             *
             * @param {string} visit - The visit label
             * @param {string} cell - The JSON returned by the API
             *                        for this cell
             * @returns {React.ReactElement} - The HTML list react element
             */
            const visitval = (visit: string, cell: string) => {
              if (cell === '') {
                return null;
              }
              try {
                const json = JSON.parse(cell);
                for (const sessionid in json) {
                  if (json[sessionid].VisitLabel == visit) {
                    hasdata = true;
                    return <DisplayValue
                      value={json[sessionid].value}
                      dictionary={fielddict}
                      enumDisplay={enumDisplay} />;
                  }
                }
              } catch (e) {
                return <i>({t('Internal error', {ns: 'dataquery'})})</i>;
              }
              return null;
            };
            let theval = visitval(visit, cell);
            if (!displayEmptyVisits && !hasdata) {
              return null;
            }
            if (theval === null) {
              theval = <i>{t('(No data)', {ns: 'dataquery'})}</i>;
            }
            return (<div key={visit} className="dataquery-session-row">
              <div style={
                {
                  fontWeight: 'bold',
                  padding: '1em',
                }
              }
              >{visit}
              </div>
              <div style={
                {padding: '1em'}
              }>
                {theval}
              </div>
            </div>);
          });
        }
      }
      const value = (<div style={
        {
          display: 'flex',
          flexDirection: 'column',
        }
      } >
        {val}
      </div>);
      return <td>{value}</td>;
    };
    return callback;
  case 'longitudinal':
    /**
     * Callback to organize this data longitudinally
     *
     * @param {string} label - The header label
     * @param {string} cell - the JSON value of the cell
     * @param {string[]} row - the entire row
     * @param {string[]} headers - the headers for the table
     * @param {number} fieldNo - The field number of this cell
     * @returns {React.ReactElement} - The table cell
     */
    callback = (
      label: string,
      cell: string,
      row: TableRow,
      headers: string[],
      fieldNo: number
    ): ReactNode => {
      const cells = expandLongitudinalCells(cell, fieldNo, fields, dict);
      if (cells === null) {
        return null;
      }
      return <>{cells.map((cell: LongitudinalExpansion) => {
        if (cell.value === null) {
          return <td><i>{t('(No data)', {ns: 'dataquery'})}</i></td>;
        }

        return (<td>
          <DisplayValue
            value={cellValue(cell.value)}
            dictionary={cell.dictionary}
            enumDisplay={enumDisplay} />
        </td>);
      })}</>;
    };
    return callback;
  case 'crosssection':
    /**
     * Callback that organizes data cross-sectionally
     *
     * @param {string} label - The header label
     * @param {string} cell - the JSON value of the cell
     * @param {string[]} row - the entire row
     * @param {string[]} headers - the headers for the table
     * @param {number} fieldNo - The field number of this cell
     * @returns {React.ReactElement} - The table cell for this cell.
     */
    callback = (
      label: string,
      cell: string,
      row: TableRow,
      headers: string[],
      fieldNo: number
    ): ReactNode => {
      if (cell === null) {
        return <td><i>{t('No data for visit', {ns: 'dataquery'})}</i></td>;
      }
      if (fieldNo == 0) {
        // automatically added Visit column
        return <TableCell data={cell} />;
      }

      const fieldobj = fields[fieldNo-1];
      const fielddict = getDictionary(fieldobj, dict);

      return fielddict === null
        ? <TableCell data={cell} />
        : (<td>
          <DisplayValue
            value={cellValue(cell)}
            dictionary={fielddict}
            enumDisplay={enumDisplay}
          />
        </td>);
    };
    return callback;
  }
}

type ResultRecord = {key: string|number, cells: unknown[]};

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
    // A field with several values per candidate shows them as text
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

  // Right after the layout changes, one render still carries the headers of
  // the last layout; it waits for the new ones.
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
        columns.push({id: fieldId(field), label: headers[h++], dict});
        continue;
      }
      for (const visit of field.visits || []) {
        const header = headers[h++];
        columns.push({
          id: fieldId(field) + '@' + visit,
          label: visit,
          group: header.slice(0, header.length - visit.length - 2),
          dict,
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
    };
  });
  const records = rows.map((row, key) => ({
    key,
    cells: row.map((cell, n) => {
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
      for (const visit of visits) {
        const session = Object.values(sessions).find(
          (s) => s.VisitLabel === visit
        );
        let shown: string|null = null;
        if (session && dict.cardinality === 'many' && session.values) {
          shown = joinManyValues(session.values, dict);
        } else if (session && session.value !== undefined
            && session.value !== null && session.value !== '') {
          shown = optionDisplay(cellValue(session.value), dict, enumDisplay);
        }
        if (shown !== null || emptyVisits) {
          listed.push(visit + ': ' + (shown ?? '–'));
        }
      }
      return listed;
    }),
  }));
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
 * @param {APIQueryField[]} props.fields - the selected fields
 * @param {FullDictionary} props.fulldictionary - the data dictionary
 * @param {boolean} props.emptyVisits - whether visits with no data are listed
 * @param {EnumDisplayTypes} props.enumDisplay - whether options show as labels
 * @param {boolean} props.loading - whether the rows are still coming
 * @param {number} props.progress - how far the loading is, out of 100
 * @param {ReactNode} props.controls - more controls for the toolbar
 * @param {string} props.emptyMessage - what shows when no row matches
 * @param {TableAction[]} props.actions - the table's own actions
 * @param {boolean} props.idle - whether no query has run yet, so the table
 *                               shows the fields' columns and no rows
 * @returns {React.ReactElement} - the table
 */
function ResultsTable(props: {
  visitOrganization: VisitOrgType,
  headers: string[],
  rows: TableRow[],
  fields: APIQueryField[],
  fulldictionary: FullDictionary,
  emptyVisits: boolean,
  enumDisplay: EnumDisplayTypes,
  loading?: boolean,
  progress?: number,
  controls?: ReactNode,
  emptyMessage?: string,
  actions?: TableAction[],
  idle?: boolean,
}) {
  const {t} = useTranslation('dataquery');
  const laid = useMemo(() => {
    try {
      return layResults(
        props.visitOrganization,
        props.headers,
        props.rows,
        props.fields,
        props.fulldictionary,
        props.emptyVisits,
        props.enumDisplay,
      );
    } catch (e) {
      // The rows can lag a render behind the layout, as the old table's
      // formatter also found
      return {columns: [], records: []};
    }
  }, [
    props.visitOrganization, props.headers, props.rows, props.fields,
    props.fulldictionary, props.emptyVisits, props.enumDisplay,
  ]);
  // Until the rows are laid out, the table shows a column per field
  const waiting = laid.columns.length === 0;
  const columns: ResultColumn[] = waiting
    ? props.fields.map((field) => ({
      id: fieldId(field),
      label: field.field,
      dict: getDictionary(field, props.fulldictionary),
    }))
    : laid.columns;
  const records = waiting ? [] : keyByCandidate(laid.records, columns);

  const tableColumns: Column<ResultRecord>[] = columns.map((col, i) => {
    let kind = columnKind(col.dict, props.enumDisplay);
    if (col.visit) {
      const options: {[visit: string]: string} = {};
      for (const record of records) {
        const visit = record.cells[i];
        if (typeof visit === 'string') {
          options[visit] = visit;
        }
      }
      kind = {type: 'text', filter: {type: 'multiselect', options}};
    } else if (col.inline) {
      kind = {type: 'text', filter: {type: 'text'}};
    }
    const dict = col.dict;
    const isLink = dict !== null && dict.type === 'URI'
      && dict.cardinality !== 'many';
    return {
      name: col.id,
      label: col.label,
      description: col.dict?.description,
      group: col.group,
      type: kind.type,
      filter: kind.filter,
      sticky: i === 0,
      groupable: col.visit,
      /**
       * The record's value in this column
       *
       * @param {ResultRecord} record - the record
       * @returns {any} - the value
       */
      value: (record: ResultRecord) => record.cells[i] ?? null,
      link: isLink
        ? (value: unknown) => value ? String(value) : undefined
        : undefined,
    };
  });

  return <RecordTable
    name="dataqueryResults"
    title={t('Results', {ns: 'dataquery'})}
    records={records}
    columns={tableColumns}
    recordKey={(record) => record.key}
    loading={!props.idle && (waiting || props.loading)}
    progress={props.progress}
    controls={props.controls}
    actions={props.actions}
    emptyMessage={props.emptyMessage}
    viewTabs={false}
    csv={{filename: 'data'}}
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

export {ResultsTable, EnumDisplayTypes};
export default ViewData;
