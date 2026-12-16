# Data Query - Test Plan

## Page

1. Ensure the module loads only for a user that has the `dataquery_view` permission. They must also have access to the dictionary module.
2. Assert that: the page opens with `Choose fields` and up to three of your recent queries, with no breadcrumbs and no table. A query that shows as a tab is not listed, nor is an unnamed one with the same conditions and only some of the fields of a later one.
   1. Click one of the recent queries. Assert that: it is loaded and runs.
   2. Reload the page and click `All saved queries`. Assert that: the `Saved queries` panel opens.
   3. Open the page as a user who has run no query. Assert that: only `Choose fields` shows.
3. Click `Choose fields` and add a field. Assert that: the panel stays open, and the table shows the field's column over blank rows with a `Run query` button.
   1. Add a condition with no value. Assert that: `Run query` is hidden until the condition has a value.

## Fields

1. Click `Fields`.
   1. Assert that: the side panel lists one card for each instrument or category, folded.
   2. Assert that: the note `Loading fields` counts the modules until every module has loaded.
2. Open a card with its chevron. Assert that: its fields are listed one row each, the description first and the field name under it.
3. Click a field. Assert that: its row is shaded, the card counts it, and `Fields` on the title line counts it. Click it again and assert that it is removed.
4. Click `Add all` in a card, then the card's reset button. Assert that: only that card's fields are added and removed.
5. Enter `PSCID` in the search bar. Assert that: only the cards with a matching field show, open, listing only the matching fields.
   1. Click `Add all` beside the count of matching fields, then `Remove all`. Assert that: every matching field across the cards is added, then removed.
6. Choose two categories in `Category`. Assert that: only their cards show, open, and clearing the menu brings every card back.
7. Turn on `Show only chosen fields`. Assert that: only the chosen fields show, under their cards.
8. Choose two visits in `Visits for new fields` and add a session field such as `VisitLabel`. Assert that: it gets only those visits. Click `Apply to chosen fields` and assert that every chosen session field now has those visits.
9. Change the visits of one chosen session field, then the visits menu on its card's heading.
   1. Assert that: the field's change applies to that field alone, and the card's change to every chosen field of the card.
   2. Assert that: a visit change shows in the table without running the query again.
   3. Add another field of that card. Assert that: it gets the visits the card's fields share.
10. Choose several fields from two instruments. Assert that: each column has its field's name on one line, and hovering over the name shows its instrument and the field's description.
   1. Add another field of the first instrument. Assert that: its column follows that instrument's other columns.
   2. Drag a column to a new place, also between another instrument's columns. Assert that: it moves there, and the fields follow the new order.
   3. Focus a column's name and press `Alt` with the left or right arrow key. Assert that: it moves one place.
11. After a run, drag a column to a new place and remove a field.
   1. Assert that: the columns follow the new order, and the removed field leaves the table, without running the query again.
   2. Save the query, load it again, and assert that its columns keep the new order.
   3. Drag a column, then open another saved query. Assert that: its columns are in its own order.
12. After a run, add three fields one after the other. Assert that: the rows stay, each field's column shows at once as loading and scrolls into view, and the three fill in together about a second after the last one, from one run.
   1. Assert that: `Update query` is not shown, and `Download CSV` is disabled until the values are in.
   2. Add a field while another one is loading. Assert that: it fills in after the first one.
   3. Change a condition, then add a field. Assert that: the field fills in for the rows shown, and the condition waits for `Update query`.

## Conditions

1. Click `Conditions` with no conditions. Assert that: the count shows how many candidates the query includes.
2. Click `Condition`, search for `Sex` and choose it. Assert that: its row opens, with the operator and the value.
   1. Choose `Female`, then click the row to fold it. Assert that: it reads `is Female` under the description, and the count updates after a moment.
   2. Close and reopen the panel. Assert that: the same count is shown at once.
3. Add a condition, leave its value empty and fold it. Assert that: it shows `Choose a value`, the count asks to finish the conditions, and `Run query` is hidden.
4. Click `Group` and add two conditions to it. Assert that: they are joined by `or`, and the count includes candidates matching either condition.
   1. Change an `or` to `and`. Assert that: every word between the group's conditions changes, and only candidates matching both are counted.
   2. Remove both conditions of the group. Assert that: the group is removed with the last one.
   3. Click `Group`, then the close button beside the search bar. Assert that: the empty group is removed and the count does not change.
5. Add a condition on a field with several values per session (for example `t1_file` in Imaging Browser) with `exists`, then change it to `does not exist`.
   1. Assert that: both queries run.
   2. Assert that: the two counts add up to the count with no condition, also when the condition is restricted to one visit.
6. Click `Import from a CSV file`, and test file import by creating and importing different files with each option of `The file lists` (candidates, or candidates and visits), `Identified by` (PSCID or DCCID) and `The first line is a header`.
   1. Assert that: a file of candidates is added as one condition listing them.
   2. Assert that: a file of candidates and visits is added as a group with one condition per line.
   3. Assert that: a line that does not match the chosen options is named in an error, and nothing is imported.
7. Click the reset button in the panel's head. Assert that: the count is back to every candidate.

## Results

1. Run a query with `PSCID` and a session field. Assert that: a progress bar is shown until the rows are loaded.
2. In `Table settings`, change `One row per candidate` to `One row per visit`, then to `Visits as columns`. Assert that: the table changes at once and keeps its sort. Repeat with `Project` and `CurrentStage` for every visit, then scroll `Visits as columns` in both directions. Assert that: the table keeps up, and each value stays under its own header.
3. Hover over a column header. Assert that: the description of the field is shown. Open a row and assert that the labels in the record panel show the same descriptions.
4. Open `Filters` and set `At least` and `At most` on a numeric field. Assert that: only rows with a value in that range remain, also in `One row per candidate` when a cell lists several visits.
5. Assert that: `Candidates with no data`, at the foot of the `Table settings` menu, is disabled when only candidate fields such as `PSCID` are selected.
   1. Select `t1_file` (Image Acquisitions), run the query and turn off `Candidates with no data`. Assert that: only candidates with a t1 file remain.
6. Change a condition after a run.
   1. Assert that: `Update query` and `Revert` appear.
   2. Assert that: `Revert` puts back the conditions of the last run.
   3. Assert that: `Update query` runs the changed query.
7. Assert that: the `Download CSV` button triggers the file download with the rows shown in the table.
8. Select the `Data availability` fields of `Imaging Browser` and run the query.
   1. Assert that: each visit lists the scan types held, each one once rather than as `name=name`, in every layout.
9. Select a field with labelled answers, such as `auditc_q1`, and run the query. Turn on `Answers as codes` at the foot of the `Table settings` menu.
   1. Assert that: the cells show the stored codes in place of the labels.
   2. Assert that: the downloaded CSV holds the codes too.
10. Select the `Data_entry` and `Validity` fields of an instrument and run the query. Assert that: `Complete` and `Valid` are green, `In Progress` and `Questionable` amber, and `Invalid` red.

## Saved queries

1. Click `Saved queries`. Assert that: `Recent` lists each query that was run once, with its fields and conditions.
2. Enter text in the search bar. Assert that: the list is filtered immediately, by name, field or person.
3. Star a query, share another and rename a third.
   1. Assert that: the starred and shared queries are listed on `Starred` and `Shared`, and their buttons show their state.
   2. Assert that: the renamed query shows its new name.
4. Click a query. Assert that: its fields and conditions are loaded and the query runs.
5. Assert that: the starred queries, and the queries listed on `Study`, show as tabs after the `Saved queries` icon.
   1. Click a tab. Assert that: its query is loaded and runs, and the tab is underlined.
   2. Change a field or a condition. Assert that: the tab is no longer underlined.
   3. Narrow the window until the tabs are cut off, then click the tab at the edge. Assert that: it scrolls into full view.
   4. Unstar the query. Assert that: its tab is gone. With no tabs left, the icon is labelled `Saved queries`.
   5. Click `Save as a tab` after the tabs and enter a name. Assert that: the query is saved and starred, and shows as a new tab.
6. Load a named, shared or pinned query, change its fields and conditions, then run it.
   1. Assert that: the saved query still shows its original fields and conditions.
   2. Assert that: the modified query is a new, unnamed entry in `Recent`.
7. Ensure the pinning icon only appears for users that have the `dataquery_admin` (Data Query Tool: Admin dataquery queries) permission. Users without it should not be able to pin queries.
8. Click the pinning icon on a query.
   1. Assert that: `Pin` stays disabled until the pin has a name and at least one of `Study queries`, `Dashboard` and `Login page` is turned on.
   2. Pin the query with only `Study queries` turned on. Assert that: the query is listed on `Study`, and is **NOT** displayed in the `Study Queries` panel of the LORIS main page.
   3. Pin another query with only `Dashboard` turned on. Assert that: the query is **NOT** listed on `Study`, and is displayed in the `Study Queries` panel of the LORIS main page.
   4. Click the pinned query on the LORIS main page. Assert that: the confirmation message `Loaded query` is displayed and the query is loaded in the data query.
   5. For testing the `Login page` option, check the Login module test plan: `modules/login/test/Login_Statistics_Test_Plan.md`.
9. Assert that: starred queries are listed in the `Starred Queries` panel of the LORIS main page, and clicking one loads it in the data query.
10. Unpin a query on the `Study` tab. Assert that: it is no longer listed on `Study` or on the LORIS main page.
