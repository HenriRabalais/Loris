import {FullDictionary} from './types';

/**
 * Parses string to remove HTML tags and return raw text
 *
 * @param {string} html - input string
 * @returns {string} - parsed string
 */
function stripHTML(html: string): string {
  if (!html) return '';

  if (!/<[^>]+>/.test(html)) {
    return html;
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body.textContent || html.replace(/<\/?[a-zA-Z][^>]*>?/gm, '');
}

/**
 * A field's name without its instrument's name in front, for where the
 * instrument shows beside it
 *
 * @param {string} category - the field's category, such as its instrument
 * @param {string} field - the field's name
 * @returns {string} - the short name
 */
function shortName(category: string, field: string): string {
  const prefix = category + '_';
  return field.startsWith(prefix) && field.length > prefix.length
    ? field.slice(prefix.length) : field;
}

/**
 * Get the dictionary for a given term
 *
 * @param {string} module - the module
 * @param {string} category - the category
 * @param {string} fieldname - the field
 * @param {FullDictionary} dict - all loaded dictionaries
 * @returns {string} - the description if available, otherwise the fieldname
 */
function getDictionaryDescription(
  module: string,
  category: string,
  fieldname: string,
  dict: FullDictionary,
): string {
  if (!dict
        || !dict[module]
        || !dict[module][category]
        || !dict[module][category][fieldname]
  ) {
    return fieldname;
  }

  const desc = dict[module][category][fieldname].description;
  return stripHTML(desc);
}

export {stripHTML, shortName};
export default getDictionaryDescription;
