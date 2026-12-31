/**
 * RxPOS: refresh the daily stock sheet every 15 minutes, and a "Refresh now" menu.
 *
 * Google Sheets re-reads an =IMPORTDATA link only about once an hour. This script nudges the formula in the RxPos tab
 * (it adds a changing &r= to the link, which the RxPOS cloud ignores) so the figures are at most 15 minutes old, and
 * writes the time of the last refresh next to the figures. The cloud keeps a ready copy, so a refresh that finds
 * nothing new is quick and costs nothing.
 *
 * Install once per spreadsheet: Extensions -> Apps Script, paste this file, Save, then run installRefresh once and
 * allow access. Reopen the sheet to see the RxPOS menu (RxPOS -> Refresh now).
 */
const RXPOS_TAB = 'RxPos', RXPOS_TZ = 'Africa/Kampala';
const STAMP_LABEL = 'R1', STAMP_CELL = 'S1'; // right of the 16 columns the sheet brings in (A to P)

function refreshRxPOS() {
  const sh = SpreadsheetApp.getActive().getSheetByName(RXPOS_TAB);
  if (!sh) throw new Error('Needs a tab named ' + RXPOS_TAB + ' with the =IMPORTDATA formula from RxPOS in A1');
  const f = sh.getRange('A1').getFormula();
  const m = /IMPORTDATA\("([^"]+)"\)/i.exec(f);
  if (!m) throw new Error('A1 of ' + RXPOS_TAB + ' has no =IMPORTDATA("...") formula: copy it from RxPOS -> Settings -> Data & backup');
  const url = m[1].replace(/([?&])r=\d+&?/, '$1').replace(/[?&]$/, '');
  const next = url + (url.indexOf('?') < 0 ? '?' : '&') + 'r=' + Date.now();
  sh.getRange('A1').setFormula('=IMPORTDATA("' + next + '")');
  sh.getRange(STAMP_LABEL).setValue('Last updated');
  sh.getRange(STAMP_CELL).setValue(Utilities.formatDate(new Date(), RXPOS_TZ, 'd MMM yyyy HH:mm'));
}

/** Run once: refresh every 15 minutes from now on (and remove an older copy of this timer). */
function installRefresh() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'refreshRxPOS').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refreshRxPOS').timeBased().everyMinutes(15).create();
  refreshRxPOS();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('RxPOS').addItem('Refresh now', 'refreshRxPOS').addToUi();
}
