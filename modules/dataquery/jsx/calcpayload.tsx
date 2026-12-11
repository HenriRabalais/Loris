import {QueryTerm, QueryGroup} from './querydef';
import {
  APIQueryObject,
  APIQueryField,
  APIQueryGroupField,
  APIQueryCriteriaGroup,
} from './types';
/**
 * A group of conditions as the API takes it, leaving out the groups in it
 * that hold no condition, which would match no candidate
 *
 * @param {QueryGroup} group - the group
 * @returns {APIQueryCriteriaGroup} - the group for the API
 */
function criteriaOf(group: QueryGroup): APIQueryCriteriaGroup {
  const terms: (APIQueryGroupField | APIQueryCriteriaGroup)[] = [];
  group.group.forEach((val) => {
    if (val instanceof QueryTerm) {
      terms.push(val as APIQueryGroupField);
    } else if (val instanceof QueryGroup) {
      const inner = criteriaOf(val);
      if (inner.group.length > 0) {
        terms.push(inner);
      }
    } else {
      throw new Error('Invalid query');
    }
  });
  return {operator: group.operator, group: terms};
}

/**
 * Calculates the payload to submit to the search endpoint
 * to run the query.
 *
 * @param {APIQueryField[]} fields - the fields to query
 * @param {QueryGroup} filters - the root of the filters
 * @returns {APIQueryObject} - The query to send to the API
 */
export function calcPayload(
  fields: APIQueryField[],
  filters: QueryGroup
): APIQueryObject {
  const payload: APIQueryObject = {
    type: 'candidates',
    fields: fields.map((val: APIQueryField) => {
      const fieldpayload: APIQueryField = {
        module: val.module,
        category: val.category,
        field: val.field,
      };
      if (val.visits) {
        fieldpayload.visits = val.visits;
      }
      return fieldpayload;
    },
    ),
  };
  const criteria = criteriaOf(filters);
  if (criteria.group.length > 0) {
    payload.criteria = criteria;
  }
  return payload;
}

