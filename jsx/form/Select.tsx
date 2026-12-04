import React, {useState, useRef, useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {useFieldControl} from 'jsx/form/Field';
import FieldOutline from 'jsx/form/FieldOutline';
import Button from 'jsx/Button';
import useFloatingPanel from 'jsx/useFloatingPanel';
import './Select.css';

type OptionGroup = {
  // The heading above the group's options, none when empty
  label: string;
  // The group's values, in the order they are listed
  options: string[];
};

type SelectProps = {
  // Selectable values, keyed by value, with the label shown for each
  options: {[value: string]: string};
  // The selected values
  value: string[];
  // Called with the new list of selected values
  onChange: (values: string[]) => void;
  // Whether more than one value can be held, true by default. A single
  // selection closes on choosing.
  multiple?: boolean;
  // Ordered groups of options. Options no group names follow them.
  groups?: OptionGroup[];
  // Values that can't be changed
  disabledOptions?: string[];
  // Names the control inside its border, and rises onto the top edge once
  // something is selected
  label?: string;
  // Shown while nothing is selected
  placeholder?: string;
  // "names" (the default) lists the values, "tags" draws them as tags,
  // "count" says how many are selected, and "label" shows the button
  // appearance's label alone
  display?: 'names' | 'tags' | 'count' | 'label';
  // How many values to name before counting the rest, 5 by default
  maxVisible?: number;
  // Placeholder for the search box
  searchPlaceholder?: string;
  // Sets the values in the monospace, for identifiers such as visit labels
  mono?: boolean;
  // Shown at the right of the field, before the caret
  badge?: React.ReactNode;
  // Shown at the foot of the open list
  footer?: React.ReactNode;
  // Shows a control inside the field that clears it once it holds a selection
  clearable?: boolean;
  // Accessible name for the clear control
  clearLabel?: string;
  // "field" (the default), or "button" for a quiet toolbar button naming the
  // label and the selection
  appearance?: 'field' | 'button';
  // Shown before the label in the button appearance
  icon?: React.ReactNode;
  // In the button appearance, shows the icon alone, with the label as its name
  iconOnly?: boolean;
  // Name given to the option inputs, and to the control as data-name
  name?: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  // Whether the control holds an invalid value
  invalid?: boolean;
  'aria-describedby'?: string;
};

// A list this short is read at a glance, so it has no search box.
const SEARCH_MIN = 8;

/**
 * Select React component
 * A dropdown over a list of options, holding one value or several. A long
 * list has a search box, and a multiple selection has buttons to select or
 * deselect everything. Rows can be marked by dragging or shift clicking, which
 * marks the run between them without changing the selection; while a run is
 * marked, the buttons act on it. Inside a Field, it takes its id, required,
 * disabled and invalid state from the Field. Once it holds a selection, its
 * border stays in the primary colour.
 *
 * @param props The props of the component
 * @returns The corresponding React element
 */
function Select(props: SelectProps) {
  const {t} = useTranslation('loris');
  const control = useFieldControl(props);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [filter, setFilter] = useState('');
  const [marked, setMarked] = useState<string[]>([]);
  const anchor = useRef<string|null>(null);
  const dragging = useRef(false);
  const dragged = useRef(false);
  const pointerY = useRef(0);
  const autoScroll = useRef<number|null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const panelBox = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const asButton = props.appearance === 'button';
  const place = useFloatingPanel(
    wrapper, panelBox, open, asButton ? 'end' : 'start'
  );

  /**
   * Close the list and give focus back to the control
   */
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  // The list is hidden until it has been placed, and a hidden field can't take
  // focus, so the search box or first option is focused once it shows.
  const shown = open && place.visibility !== 'hidden';
  useEffect(() => {
    if (shown) {
      (search.current || panelBox.current?.querySelector('input'))?.focus();
    }
  }, [shown]);

  useEffect(() => {
    if (!open) {
      setFilter('');
      setMarked([]);
      anchor.current = null;
      return;
    }
    /**
     * Close the list when a click lands outside of it
     *
     * @param e The click
     */
    const onDocumentClick = (e: MouseEvent) => {
      if (wrapper.current && !wrapper.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    /**
     * Close the list on escape
     *
     * @param e The keypress
     */
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
      }
    };
    /**
     * Stop marking when the pointer is released
     */
    const onMouseUp = () => {
      dragging.current = false;
      if (autoScroll.current !== null) {
        cancelAnimationFrame(autoScroll.current);
        autoScroll.current = null;
      }
    };
    /**
     * Remember where the pointer is, so the list can scroll towards it
     *
     * @param e The movement
     */
    const onMouseMove = (e: MouseEvent) => {
      pointerY.current = e.clientY;
    };
    document.addEventListener('mousedown', onDocumentClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousemove', onMouseMove);
    return () => {
      document.removeEventListener('mousedown', onDocumentClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousemove', onMouseMove);
      onMouseUp();
    };
  }, [open]);

  const all = Object.keys(props.options);
  const selected = new Set(props.value);
  const locked = new Set(props.disabledOptions || []);
  const maxVisible = props.maxVisible ?? 5;
  const multiple = props.multiple !== false;
  const allSelected = multiple && all.length > 0
    && all.every((option) => selected.has(option));

  /**
   * The label shown for an option
   *
   * @param option The option's value
   * @returns Its label, or the value when it has none
   */
  const labelOf = (option: string) => props.options[option] || option;

  /**
   * Apply a new selection, leaving disabled values as they were
   *
   * @param next The values that should now be selected
   */
  const commit = (next: Set<string>) => {
    locked.forEach((option) => {
      if (selected.has(option)) {
        next.add(option);
      } else {
        next.delete(option);
      }
    });
    props.onChange(all.filter((option) => next.has(option)));
  };

  const needle = filter.toLowerCase();
  /**
   * Test an option against the search box
   *
   * @param option The option to test
   * @returns Whether it is listed
   */
  const matches = (option: string) =>
    labelOf(option).toLowerCase().includes(needle)
      || option.toLowerCase().includes(needle);

  const grouped: OptionGroup[] = [];
  const claimed = new Set<string>();
  (props.groups || []).forEach((group) => {
    group.options.forEach((option) => claimed.add(option));
    const options = group.options.filter(matches);
    if (options.length > 0) {
      grouped.push({label: group.label, options});
    }
  });
  const rest = all.filter((option) => !claimed.has(option) && matches(option));
  if (rest.length > 0) {
    grouped.push({label: '', options: rest});
  }

  // The options in the order they are listed, which a marked run follows.
  const listed = grouped.flatMap((group) => group.options);

  /**
   * Mark every row between the anchor and the given one
   *
   * @param option The row the run ends on
   */
  const markRunTo = (option: string) => {
    const from = anchor.current === null ? -1 : listed.indexOf(anchor.current);
    const to = listed.indexOf(option);
    if (from === -1 || to === -1) {
      return;
    }
    const run = listed.slice(Math.min(from, to), Math.max(from, to) + 1);
    setMarked(run.filter((el) => !locked.has(el)));
  };

  /**
   * Handle a click on a row. Shift marks the run and ctrl or command marks the
   * row, neither changing the selection. A plain click toggles it.
   *
   * @param option The row that was clicked
   * @param e The click
   */
  const onRowClick = (option: string, e: React.MouseEvent) => {
    if (!multiple && selected.has(option)) {
      // Choosing the value already held changes nothing, so it only closes.
      close();
      return;
    }
    if (locked.has(option) || !multiple) {
      return;
    }
    if (dragged.current) {
      // The click that ends a drag does not also toggle the last row.
      e.preventDefault();
      dragged.current = false;
      return;
    }
    if (e.shiftKey && anchor.current !== null) {
      e.preventDefault();
      markRunTo(option);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      anchor.current = option;
      setMarked((prev) => prev.includes(option) ?
        prev.filter((el) => el !== option) :
        [...prev, option]);
      return;
    }
    anchor.current = option;
    setMarked([]);
  };

  /**
   * Scroll the list while a drag is held near its top or bottom edge
   */
  const scrollTowardsPointer = () => {
    if (!dragging.current || list.current === null) {
      autoScroll.current = null;
      return;
    }
    const box = list.current.getBoundingClientRect();
    if (pointerY.current > box.bottom - 24) {
      list.current.scrollTop += 12;
    } else if (pointerY.current < box.top + 24) {
      list.current.scrollTop -= 12;
    }
    autoScroll.current = requestAnimationFrame(scrollTowardsPointer);
  };

  /**
   * Begin marking a run by dragging along the list
   *
   * @param option The row the drag started on
   * @param e The mousedown
   */
  const onRowMouseDown = (option: string, e: React.MouseEvent) => {
    if (locked.has(option) || !multiple
        || e.shiftKey || e.ctrlKey || e.metaKey
    ) {
      return;
    }
    dragging.current = true;
    dragged.current = false;
    anchor.current = option;
    pointerY.current = e.clientY;
    if (autoScroll.current === null) {
      autoScroll.current = requestAnimationFrame(scrollTowardsPointer);
    }
  };

  /**
   * Extend the run while the pointer is held down
   *
   * @param option The row the pointer moved onto
   */
  const onRowMouseEnter = (option: string) => {
    if (!dragging.current || locked.has(option)) {
      return;
    }
    if (option !== anchor.current) {
      dragged.current = true;
    }
    markRunTo(option);
  };

  /**
   * Add a value to the selection or take it out
   *
   * @param option The value that was clicked
   */
  const toggle = (option: string) => {
    if (!multiple) {
      props.onChange([option]);
      close();
      return;
    }
    const next = new Set(selected);
    if (next.has(option)) {
      next.delete(option);
    } else {
      next.add(option);
    }
    commit(next);
  };

  /**
   * Select or deselect the marked run, or everything when nothing is marked
   *
   * @param on Whether to select rather than deselect
   */
  const setTarget = (on: boolean) => {
    const next = new Set(selected);
    (marked.length > 0 ? marked : all).forEach(
      (option) => on ? next.add(option) : next.delete(option)
    );
    commit(next);
    setMarked([]);
  };

  /**
   * Render what the control shows for the current selection
   *
   * @returns The selection
   */
  const renderSelection = () => {
    if (selected.size === 0) {
      return <span className="loris-select-placeholder">
        {props.label ? '' : props.placeholder}
      </span>;
    }
    if (allSelected) {
      return <span className="loris-select-count">
        {t('All ({{total}})', {total: all.length})}
      </span>;
    }
    if (props.display === 'count') {
      return <span className="loris-select-count">
        {t('{{selected}} of {{total}}', {
          selected: selected.size, total: all.length,
        })}
      </span>;
    }
    const shown = props.value.slice(0, maxVisible);
    const hidden = selected.size - shown.length;
    if (props.display === 'tags') {
      return <span className="loris-select-tags">
        {shown.map((option) => (
          <span key={option} className="loris-select-tag">
            {labelOf(option)}
          </span>
        ))}
        {hidden > 0 &&
          <span className="loris-select-tag muted">{'+' + hidden}</span>}
      </span>;
    }
    return <span className="loris-select-names">
      {shown.map(labelOf).join(', ')}
      {hidden > 0 && ' ' + t('+{{hidden}} more', {hidden})}
    </span>;
  };

  const markedSet = new Set(marked);
  /**
   * Render one option's row
   *
   * @param option The option to render
   * @returns The row
   */
  const optionRow = (option: string) => {
    const classes = ['loris-select-option'];
    if (locked.has(option)) {
      classes.push('disabled');
    }
    if (markedSet.has(option)) {
      classes.push('marked');
    }
    if (!multiple && selected.has(option)) {
      classes.push('chosen');
    }
    return (
      <label key={option}
        className={classes.join(' ')}
        onMouseDown={(e) => onRowMouseDown(option, e)}
        onMouseEnter={() => onRowMouseEnter(option)}
        onClick={(e) => onRowClick(option, e)}>
        <input type={multiple ? 'checkbox' : 'radio'}
          name={props.name}
          value={option}
          disabled={locked.has(option)}
          checked={selected.has(option)}
          onChange={() => toggle(option)} />
        {labelOf(option)}
      </label>
    );
  };

  // The buttons take the marked run's colour, since they are what acts on it.
  const targeted = marked.length > 0 ? ' targeted' : '';
  const panel = open && (
    <div ref={panelBox}
      className="loris-select-panel"
      style={place}
      role="dialog"
      aria-label={props.label}>
      {all.length > SEARCH_MIN && <input ref={search}
        className="loris-select-search"
        type="text"
        aria-label={t('Search')}
        placeholder={props.searchPlaceholder || t('Search')}
        value={filter}
        onChange={(e) => setFilter(e.target.value)} />}
      <div className="loris-select-list" ref={list}>
        {grouped.length === 0 ?
          <div className="loris-select-empty">{t('No options')}</div> :
          grouped.map((group, i) => (
            <div key={i}>
              {group.label &&
                <div className="loris-select-group">{group.label}</div>}
              {group.options.map(optionRow)}
            </div>
          ))}
      </div>
      {multiple && <div className="loris-select-counts">
        <span>
          {t('{{selected}} of {{total}} selected', {
            selected: selected.size, total: all.length,
          })}
        </span>
        <span>
          <button type="button"
            className={'loris-select-link' + targeted}
            onClick={() => setTarget(true)}>
            {marked.length > 0 ?
              t('Select {{marked}}', {marked: marked.length}) :
              t('Select all')}
          </button>
          <button type="button"
            className={'loris-select-link' + targeted}
            onClick={() => setTarget(false)}>
            {marked.length > 0 ?
              t('Deselect {{marked}}', {marked: marked.length}) :
              t('Deselect all')}
          </button>
        </span>
      </div>}
      {props.footer &&
        <div className="loris-select-footer">{props.footer}</div>}
    </div>
  );

  // The names of everything chosen, for the tooltip. A full selection is
  // already spelled out.
  const chosen = allSelected ? '' : props.value.map(labelOf).join(', ');
  /**
   * Open the list, or close it when it is open
   */
  const flip = () => setOpen(!open);
  const triggerProps = {
    'ref': trigger,
    'id': control.id,
    'disabled': control.disabled,
    'aria-invalid': control['aria-invalid'],
    'aria-describedby': control['aria-describedby'],
    'aria-expanded': open,
    'aria-haspopup': 'dialog' as const,
    'onClick': flip,
  };

  if (asButton) {
    return (
      <div ref={wrapper}
        data-name={props.name}
        className={'loris-select as-button'
          + (props.iconOnly ? ' icon-only' : '')
          + (open ? ' open' : '')}>
        <Button {...triggerProps}
          display="quiet"
          className="loris-select-button"
          title={props.label}>
          {props.icon}
          {props.label &&
            <span className="loris-select-button-label">{props.label}</span>}
          {!props.iconOnly && props.display !== 'label' &&
            <span className="loris-select-button-value">
              {renderSelection()}
            </span>}
          {!props.iconOnly && <span
            className="glyphicon glyphicon-chevron-down loris-select-caret"
            aria-hidden="true" />}
        </Button>
        {panel}
      </div>
    );
  }

  const filled = selected.size > 0;
  const active = focused || open;
  const raised = filled || open;
  const canClear = props.clearable && !control.disabled && filled;
  const classes = ['loris-select'];
  if (props.mono) {
    classes.push('mono');
  }
  if (open) {
    classes.push('open');
  }
  if (filled) {
    classes.push('filled');
  }
  if (canClear) {
    classes.push('has-clear');
  }
  return (
    <div ref={wrapper} data-name={props.name} className={classes.join(' ')}>
      {props.label &&
        <FieldOutline
          label={props.label}
          raised={raised}
          focused={active}
          filled={filled}
          invalid={!!control['aria-invalid']}
        />}
      <button {...triggerProps}
        type="button"
        className="loris-select-trigger"
        title={chosen || undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}>
        {props.label &&
          <span className={'loris-field-label'
            + (raised ? ' raised' : '')
            + (active ? ' focused' : '')}>
            {props.label}
          </span>}
        <span className="loris-select-value">{renderSelection()}</span>
        <span className="loris-select-indicators">
          {props.badge}
          <span
            className="glyphicon glyphicon-chevron-down loris-select-caret"
            aria-hidden="true" />
        </span>
      </button>
      {canClear &&
        <button type="button"
          className="loris-select-clear"
          aria-label={props.clearLabel || t('Clear')}
          title={props.clearLabel || t('Clear')}
          onClick={() => props.onChange([])}>
          <span className="glyphicon glyphicon-remove" aria-hidden="true" />
        </button>}
      {control.required &&
        // Carries the required check a form runs on submit, and hands focus
        // to the control when that check fails.
        <input className="loris-select-required"
          tabIndex={-1}
          aria-hidden="true"
          required
          disabled={control.disabled}
          value={props.value.join(',')}
          onChange={() => undefined}
          onFocus={() => trigger.current?.focus()} />}
      {panel}
    </div>
  );
}

export default Select;
