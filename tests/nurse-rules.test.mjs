import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const htmlPath = path.resolve(import.meta.dirname, '../index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const m = html.match(/\/\* NURSE_RULES_START \*\/([\s\S]*?)\/\* NURSE_RULES_END \*\//);
assert.ok(m, 'NURSE_RULES block must exist in index.html');

// Also load role + custom-frequency grid helpers so we verify real frontend parsing & BDFT exclusion directly.
const helperSnips = [
  html.match(/function normRole\(r\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/const NON_RESIDENT_ROLES=[\s\S]*?function isResidentRosterRole\(r\)\{[\s\S]*?\n\}/)?.[0],
  `const MED_FREQ_CUSTOM_MAX=400;`,
  `const MED_FREQ_REGULAR=[["OD","OD"],["ODCM","ODCM"],["BD","BD"],["TDS","TDS"],["QID","QID"],["HS","HS"],["weekly","Weekly"],["monthly","Monthly"]];`,
  html.match(/function freqCustomClean\(t\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function freqParts\(f\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function freqCompose\(p\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function freqGridTokenNorm\(v\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function freqGridParse\(raw\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function freqEmptyGridRow\(\)\{[^\n]+\}/)?.[0],
  html.match(/function freqGridHasAny\(rows\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function freqGridAnalyze\(rows,legacyText\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftCanonBed\(code\)\s*\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftToWardBedNo\(code\)\s*\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftActiveBedLookup\(extraBeds\)\s*\{[\s\S]*?\n\}/)?.[0],
  html.match(/function parseBedCode\(code\)\s*\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftMatchBed\(b,\s*q,\s*sections\)\s*\{[\s\S]*?\n\}/)?.[0],
  html.match(/\/\* BDFT_TRANSLATOR_START[\s\S]*?\/\* BDFT_TRANSLATOR_END \*\//)?.[0],
  html.match(/function bdftNormDoctorName\(name\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftDocInitials\(name\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftCanonicalBatch\(value\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftGetResidentBatch\(r\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftGetResidentShort\(r\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/const esc=s=>[^\n]+/)?.[0],
  html.match(/const isDateOnly=v=>[^\n]+/)?.[0],
  html.match(/const dateOnlyLocal=v=>[^\n]+/)?.[0],
  html.match(/const fmt=iso=>[^\n]+/)?.[0],
  html.match(/const stampTime=iso=>\{[\s\S]*?\n\};/)?.[0],
  html.match(/function recHistorySort\(items\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function recSkipEventTitle\(title\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function recSkipEvent\(e\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function recDateTimeParts\(it\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function recAdmissionParts\(raw\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function recAdmissionSheetHtml\(it\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/const PDF_HELV_W=[\s\S]*?function buildRecordPdf\(meta,items\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/\/\* OA_CERT_RULES_START \*\/([\s\S]*?)\/\* OA_CERT_RULES_END \*\//)?.[1],
  html.match(/\/\* DIS_WIZ_RULES_START \*\/([\s\S]*?)\/\* DIS_WIZ_RULES_END \*\//)?.[1],
  html.match(/\/\* LAB_RAD_RULES_START \*\/([\s\S]*?)\/\* LAB_RAD_RULES_END \*\//)?.[1],
  html.match(/const escAttr=s=>[^\n]+/)?.[0],
  html.match(/function readMedRows\(prefix,list\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function disWizErrBannerHtml\(errs\)\{[\s\S]*?\n\}/)?.[0],
  `function labDef(){return null}`,
  html.match(/function labEval\(code,raw,sex,row\)\{[\s\S]*?\n\}/)?.[0]
];
assert.ok(helperSnips.every(Boolean), 'All role and custom-frequency helpers must be extractable from index.html');

const ctx = { Date, Math, Set, Map, Array, Object, String, Number, Boolean, RegExp, Uint8Array, Error, TextEncoder, btoa, atob };
vm.createContext(ctx);
vm.runInContext(m[1] + '\n' + helperSnips.join('\n') + '\nObject.assign(this, { LAB_RAD_MAX_LEN, LAB_RAD_MODALITIES, escAttr });', ctx);

const {
  nurseIstDay,
  nurseIstSlotNow,
  nurseFreqParts,
  nurseParseCustomDosing,
  nurseOrderSlots,
  nurseSlotDoseId,
  nurseFindSlotDose,
  nurseOralNpoCheck,
  nurseSafetySummary,
  nurseBuildPatientRound,
  nurseEventPatient,
  isResidentRosterRole,
  freqGridParse,
  freqGridAnalyze,
  bdftCanonBed,
  bdftToWardBedNo,
  bdftActiveBedLookup,
  bdftBuildTranslatorCatalog,
  bdftFormatStructuralBedCode,
  bdftResolveBedToken,
  bdftTranslateBedCode,
  bdftParseSpaceSeparatedBeds,
  bdftTokenAtCursor,
  bdftSuggestBeds,
  bdftNormDoctorName,
  bdftDocInitials,
  bdftCanonicalBatch,
  bdftGetResidentBatch,
  bdftGetResidentShort,
  recHistorySort,
  recSkipEventTitle,
  recSkipEvent,
  recDateTimeParts,
  recAdmissionParts,
  recAdmissionSheetHtml,
  buildRecordPdf,
  oaCertBytesToB64,
  oaCertB64ToBytes,
  oaCertStatusMeta,
  oaCertFilterRows,
  DIS_WIZ_STEPS,
  disWizClampStep,
  disDraftBuildKeep,
  disDraftToCensusPatch,
  disDraftMergeChoice,
  disWizCollectErrors,
  disBuildPreviewPatient,
  disWizErrBannerHtml,
  escAttr,
  readMedRows,
  LAB_RAD_MAX_LEN,
  LAB_RAD_MODALITIES,
  labRadModality,
  labIsRadCode,
  labIsRadRow,
  labRadBuildCode,
  labRadDisplayName,
  labRadSplitName,
  labEval
} = ctx;

test('IST date and default slot boundaries', () => {
  // 2026-12-07 02:30 UTC == 08:00 IST (Morning)
  assert.equal(nurseIstDay('2026-12-07T02:30:00Z'), '2026-12-07');
  assert.equal(nurseIstSlotNow('2026-12-07T02:30:00Z'), 'am');
  // 2026-12-07 08:30 UTC == 14:00 IST (Noon)
  assert.equal(nurseIstSlotNow('2026-12-07T08:30:00Z'), 'pm');
  // 2026-12-07 12:30 UTC == 18:00 IST (Evening)
  assert.equal(nurseIstSlotNow('2026-12-07T12:30:00Z'), 'eve');
  // 2026-12-07 16:30 UTC == 22:00 IST (Night / HS)
  assert.equal(nurseIstSlotNow('2026-12-07T16:30:00Z'), 'hs');
  // 2026-12-07 20:00 UTC == 2026-12-08 01:30 IST (next IST calendar day!)
  assert.equal(nurseIstDay('2026-12-07T20:00:00Z'), '2026-12-08');
  assert.equal(nurseIstSlotNow('2026-12-07T20:00:00Z'), 'am');
});

test('BD maps strictly to Morning + Evening; TDS to Morning + Noon + Night', () => {
  const bd = nurseOrderSlots({ id: 'o1', freq: 'BD', start: '2026-12-01' }, '2026-12-07', []);
  assert.deepEqual(Array.from(bd.slots), ['am', 'eve']);

  const tds = nurseOrderSlots({ id: 'o2', freq: 'TDS', start: '2026-12-01' }, '2026-12-07', []);
  assert.deepEqual(Array.from(tds.slots), ['am', 'pm', 'hs']);

  const qid = nurseOrderSlots({ id: 'o3', freq: 'QID', start: '2026-12-01' }, '2026-12-07', []);
  assert.deepEqual(Array.from(qid.slots), ['am', 'pm', 'eve', 'hs']);

  const hs = nurseOrderSlots({ id: 'o4', freq: 'HS', start: '2026-12-01' }, '2026-12-07', []);
  assert.deepEqual(Array.from(hs.slots), ['hs']);

  const odEve = nurseOrderSlots({ id: 'o5', freq: 'OD', time: '18:00', start: '2026-12-01' }, '2026-12-07', []);
  assert.deepEqual(Array.from(odEve.slots), ['eve']);
  const odCm = nurseOrderSlots({ id: 'o5b', freq: 'ODCM', start: '2026-12-01' }, '2026-12-07', []);
  assert.deepEqual(Array.from(odCm.slots), ['am']);
});

test('Custom 3-slot dosing classifies cleanly as BD / TDS / HS / ODCM while preserving pure prose', () => {
  const bdDash = nurseParseCustomDosing('1-x-2');
  assert.equal(bdDash.code, 'BD');
  assert.deepEqual(Array.from(bdDash.slots), ['am', 'eve']);
  assert.equal(bdDash.slotQty.am, '1');
  assert.equal(bdDash.slotQty.eve, '2');

  const bdZero = nurseParseCustomDosing('1-0-2');
  assert.equal(bdZero.code, 'BD');
  assert.deepEqual(Array.from(bdZero.slots), ['am', 'eve']);

  const halfTab = nurseParseCustomDosing('1/2 tab morning-x- 1 tab');
  assert.equal(halfTab.code, 'BD');
  assert.deepEqual(Array.from(halfTab.slots), ['am', 'eve']);
  assert.equal(halfTab.slotQty.am, '1/2 tab');
  assert.equal(halfTab.slotQty.eve, '1 tab');

  const hsOnly = nurseParseCustomDosing('0-0-1');
  assert.equal(hsOnly.code, 'HS');
  assert.deepEqual(Array.from(hsOnly.slots), ['hs']);

  const odcmOnly = nurseParseCustomDosing('1-0-0');
  assert.equal(odcmOnly.code, 'ODCM');
  assert.deepEqual(Array.from(odcmOnly.slots), ['am']);

  // Active during first 2 days; falls back to unscheduled custom after day 2 because "then taper" is open-ended prose.
  const taperActive = nurseOrderSlots({ id: 'o6', freq: '2-1-2 for 2 days, then taper+SOS', start: '2026-12-06' }, '2026-12-07', []);
  assert.equal(taperActive.isCustom, true);
  assert.equal(taperActive.hasSos, true);
  assert.equal(taperActive.customCode, 'TDS');
  assert.deepEqual(Array.from(taperActive.slots), ['am', 'pm', 'hs']);
  assert.equal(taperActive.slotQty.am, '2');
  assert.equal(taperActive.slotQty.pm, '1');
  assert.equal(taperActive.slotQty.hs, '2');
  assert.equal(taperActive.customText, '2-1-2 for 2 days, then taper');

  const taperAfter = nurseOrderSlots({ id: 'o6', freq: '2-1-2 for 2 days, then taper+SOS', start: '2026-12-01' }, '2026-12-07', []);
  assert.equal(taperAfter.isCustom, true);
  assert.deepEqual(Array.from(taperAfter.slots), []);
  assert.equal(taperAfter.customCompleted, false);

  const prose = nurseOrderSlots({ id: 'o6b', freq: 'Alternate days+SOS', start: '2026-12-01' }, '2026-12-07', []);
  assert.equal(prose.isCustom, true);
  assert.equal(prose.hasSos, true);
  assert.deepEqual(Array.from(prose.slots), []);
  assert.equal(prose.customText, 'Alternate days');

  const bdSosOrder = { id: 'o7', pid: 'p1', drug: 'Lorazepam', dose: '1 mg', route: 'PO', freq: 'BD+SOS', start: '2026-12-01', status: 'active' };
  const sosOnlyDose = { id: 'd_sos_1', oid: 'o7', pid: 'p1', at: '2026-12-07T03:00:00Z', status: 'given' };
  const amCheck = nurseFindSlotDose(bdSosOrder, '2026-12-07', 'am', [sosOnlyDose], []);
  assert.equal(amCheck.status, 'pending');
  assert.equal(amCheck.id, nurseSlotDoseId('o7', '2026-12-07', 'am'));
});

test('Multi-step custom titration/taper schedules advance accurately by day and mark completion', () => {
  const ord = {
    id: 'o_taper',
    pid: 'p1',
    drug: 'Tab. Chlordiazepoxide',
    dose: '10mg',
    route: 'PO',
    freq: '1-2-3 for 3 days, 1-1-3 for 3 days, 1-0-3 for 3 days',
    start: '2026-12-01',
    status: 'active'
  };

  // Days 1-3 -> 1-2-3 (TDS: AM 1, Noon 2, HS 3)
  const d1 = nurseOrderSlots(ord, '2026-12-01', []);
  assert.equal(d1.customCode, 'TDS');
  assert.deepEqual(Array.from(d1.slots), ['am', 'pm', 'hs']);
  assert.equal(d1.slotQty.am, '1');
  assert.equal(d1.slotQty.pm, '2');
  assert.equal(d1.slotQty.hs, '3');
  assert.equal(d1.customStepIndex, 0);
  assert.equal(d1.customDayInStep, 1);

  const d3 = nurseOrderSlots(ord, '2026-12-03', []);
  assert.equal(d3.customCode, 'TDS');
  assert.equal(d3.customStepIndex, 0);
  assert.equal(d3.customDayInStep, 3);

  // Days 4-6 -> 1-1-3 (TDS: AM 1, Noon 1, HS 3)
  const d4 = nurseOrderSlots(ord, '2026-12-04', []);
  assert.equal(d4.customCode, 'TDS');
  assert.deepEqual(Array.from(d4.slots), ['am', 'pm', 'hs']);
  assert.equal(d4.slotQty.pm, '1');
  assert.equal(d4.customStepIndex, 1);
  assert.equal(d4.customDayInStep, 1);

  // Days 7-9 -> 1-0-3 (BD: AM 1, Eve 3)
  const d7 = nurseOrderSlots(ord, '2026-12-07', []);
  assert.equal(d7.customCode, 'BD');
  assert.deepEqual(Array.from(d7.slots), ['am', 'eve']);
  assert.equal(d7.slotQty.am, '1');
  assert.equal(d7.slotQty.eve, '3');
  assert.equal(d7.customStepIndex, 2);

  // Day 10 -> course completed cleanly (no pending slots and no stray Log dose button)
  const d10 = nurseOrderSlots(ord, '2026-12-10', []);
  assert.deepEqual(Array.from(d10.slots), []);
  assert.equal(d10.customCompleted, true);
  assert.equal(d10.customTotalDays, 9);
  const roundD10 = nurseBuildPatientRound({ id: 'p1', name: 'A' }, { no: 'D-01' }, [ord], [], [], { npo: false }, { today: '2026-12-10', slot: 'all' });
  assert.equal(roundD10.dueItems.length, 0);
  assert.equal(roundD10.customOrders.length, 0);

  // Real DB production patterns with Unicode ×, f/b, newlines, no-space days:
  const u1 = nurseOrderSlots({ id: 'ou1', freq: '1-×-1 for 3days then ×-×-1 for 3 days then sos', start: '2026-12-01' }, '2026-12-04', []);
  assert.equal(u1.customCode, 'HS');
  assert.deepEqual(Array.from(u1.slots), ['hs']);
  assert.equal(u1.slotQty.hs, '1');

  const fb = nurseOrderSlots({ id: 'ou2', freq: '1-x-2 for 2 days, f/b x-x-2 for 2 days, f/b x-x-1 for 2 days', start: '2026-12-01' }, '2026-12-05', []);
  assert.equal(fb.customCode, 'HS');
  assert.equal(fb.slotQty.hs, '1');

  const nl = nurseOrderSlots({ id: 'ou3', freq: '2-1-2 x 3 days\n1-1-2 x 3 days\n1-0-2 x 2 days', start: '2026-12-01' }, '2026-12-07', []);
  assert.equal(nl.customCode, 'BD');
  assert.deepEqual(Array.from(nl.slots), ['am', 'eve']);
  assert.equal(nl.slotQty.am, '1');
  assert.equal(nl.slotQty.eve, '2');
});

test('Custom frequency 4-box multi-row form parses, validates, and serializes cleanly', () => {
  // Single ongoing row with blank Noon normalizes to 1-0-2 (BD)
  const r1 = freqGridAnalyze([{ am: '1', pm: '', hs: '2', days: '' }], '');
  assert.equal(r1.ok, true);
  assert.equal(r1.custom, '1-0-2');

  // Multi-row taper (Morn, Noon, Night, Days) + injection units
  const rMulti = freqGridAnalyze([
    { am: '1', pm: '2', hs: '3', days: '3' },
    { am: '1', pm: '1', hs: '3', days: '3' },
    { am: '1', pm: '0', hs: '3', days: '3' }
  ], '');
  assert.equal(rMulti.ok, true);
  assert.equal(rMulti.custom, '1-2-3 for 3 days, 1-1-3 for 3 days, 1-0-3 for 3 days');

  const parsedBack = freqGridParse(rMulti.custom);
  assert.equal(parsedBack.length, 3);
  assert.deepEqual(Array.from(parsedBack.map(x => `${x.am}-${x.pm}-${x.hs}:${x.days}`)), ['1-2-3:3', '1-1-3:3', '1-0-3:3']);

  const rInj = freqGridAnalyze([{ am: '1 amp', pm: '', hs: '1 amp', days: '5' }], '');
  assert.equal(rInj.ok, true);
  assert.equal(rInj.custom, '1 amp-0-1 amp for 5 days');

  // Validation: intermediate row missing Days is rejected cleanly
  const rMissingDays = freqGridAnalyze([
    { am: '1', pm: '2', hs: '3', days: '' },
    { am: '1', pm: '0', hs: '3', days: '3' }
  ], '');
  assert.equal(rMissingDays.ok, false);
  assert.match(rMissingDays.err, /Step 1/);

  // Validation: all-zero row rejected
  const rZero = freqGridAnalyze([{ am: '0', pm: '', hs: '0', days: '3' }], '');
  assert.equal(rZero.ok, false);

  // Legacy prose preserved if untouched
  const rLegacy = freqGridAnalyze([{ am: '', pm: '', hs: '', days: '' }], 'Alternate days');
  assert.equal(rLegacy.ok, true);
  assert.equal(rLegacy.custom, 'Alternate days');
});

test('Weekly / monthly depot orders are due at start and after 7 / 28 days', () => {
  const wk = { id: 'o8', freq: 'weekly', start: '2026-12-01', status: 'active' };
  assert.deepEqual(Array.from(nurseOrderSlots(wk, '2026-12-01', []).slots), ['am']);
  assert.deepEqual(Array.from(nurseOrderSlots(wk, '2026-12-05', [{ id: 'dose_o8_2026-12-01_am', oid: 'o8', status: 'given', givenAt: '2026-12-01T08:00:00+05:30' }]).slots), []);
  assert.deepEqual(Array.from(nurseOrderSlots(wk, '2026-12-08', [{ id: 'dose_o8_2026-12-01_am', oid: 'o8', status: 'given', givenAt: '2026-12-01T08:00:00+05:30' }]).slots), ['am']);
});

test('Paused orders and NPO oral checks behave safely', () => {
  const patient = { id: 'p1', name: 'Test Patient', status: 'admitted' };
  const ect = [{ pid: 'p1', nextAt: '2026-12-07T08:30:00+05:30', npo: true, status: 'planned' }];
  const safety = nurseSafetySummary(patient, { tags: [] }, ect, null, [], '2026-12-07');
  assert.equal(safety.ectToday, true);
  assert.equal(safety.npo, true);

  const poOrder = { id: 'o9', pid: 'p1', drug: 'Risperidone', dose: '2 mg', route: 'PO', freq: 'BD', start: '2026-12-01', status: 'active' };
  const imOrder = { id: 'o10', pid: 'p1', drug: 'Haloperidol', dose: '5 mg', route: 'IM', freq: 'OD', start: '2026-12-01', status: 'held' };
  assert.equal(nurseOralNpoCheck(safety, poOrder), true);
  assert.equal(nurseOralNpoCheck(safety, imOrder), false);

  const round = nurseBuildPatientRound(patient, { no: 'M-01' }, [poOrder, imOrder], [], [], safety, { today: '2026-12-07', slot: 'am' });
  assert.equal(round.dueItems.length, 1);
  assert.equal(round.dueItems[0].npoOralWarn, true);
  assert.equal(round.pausedOrders.length, 1);
});

test('Superseded and stopped orders never appear as due', () => {
  const patient = { id: 'p1', name: 'Test Patient', status: 'admitted' };
  const oldOrd = { id: 'o11', pid: 'p1', drug: 'Olanzapine', dose: '5 mg', route: 'PO', freq: 'HS', start: '2026-12-01', stop: '2026-12-06', status: 'stopped' };
  const newOrd = { id: 'o12', pid: 'p1', drug: 'Olanzapine', dose: '10 mg', route: 'PO', freq: 'HS', start: '2026-12-06', supersedes: 'o11', status: 'active' };
  const round = nurseBuildPatientRound(patient, { no: 'M-02' }, [oldOrd, newOrd], [], [], { npo: false }, { today: '2026-12-07', slot: 'hs' });
  assert.equal(round.dueItems.length, 1);
  assert.equal(round.dueItems[0].order.id, 'o12');
});

test('Nurses and other non-resident roles are excluded from resident roster and BDFT helpers', () => {
  assert.equal(isResidentRosterRole({ id: 'r1', role: 'resident', active: true }), true);
  assert.equal(isResidentRosterRole({ id: 'r2', role: 'admin', active: true }), true);
  assert.equal(isResidentRosterRole({ id: 'r3', role: 'SR', active: true }), true);
  assert.equal(isResidentRosterRole({ id: 'n1', role: 'nurse', active: true }), false);
  assert.equal(isResidentRosterRole({ id: 'n2', role: 'Nurse', active: true }), false);
  assert.equal(isResidentRosterRole({ id: 'i1', role: 'intern', active: true }), false);
  assert.equal(isResidentRosterRole({ id: 'c1', role: 'consultant', active: true }), false);
  assert.equal(isResidentRosterRole({ id: 'o1', role: 'office_admin', active: true }), false);
  assert.equal(isResidentRosterRole({ id: 'v1', role: 'viewer', active: true }), false);
  assert.equal(isResidentRosterRole({ id: 'r4', role: 'resident', active: false }), false);
});

test('nurseEventPatient resolves bed number and patient name from synced or local events', () => {
  const pts = [
    { id: 'p1', name: 'Biplab Chutia', status: 'admitted' },
    { id: 'p2', name: 'Obs Patient', status: 'observation' },
    { id: 'p3', name: 'Discharged Patient', status: 'discharged' }
  ];
  const beds = [{ id: 'b1', no: 'D-02', patientId: 'p1' }];

  const fromServer = nurseEventPatient({ id: 'e1', pid: 'p1', title: 'Given IVF' }, pts, beds);
  assert.equal(fromServer.bed, 'D-02');
  assert.equal(fromServer.name, 'Biplab Chutia');
  assert.equal(fromServer.patient.id, 'p1');

  const obs = nurseEventPatient({ id: 'e2', patient_id: 'p2', bed: '\u2014' }, pts, beds);
  assert.equal(obs.bed, 'OBS');
  assert.equal(obs.name, 'Obs Patient');

  const disch = nurseEventPatient({ id: 'e3', pid: 'p3' }, pts, beds, pid => (pid === 'p3' ? { no: 'M-07' } : null));
  assert.equal(disch.bed, 'M-07');
  assert.equal(disch.name, 'Discharged Patient');

  const cached = nurseEventPatient({ id: 'e4', pid: 'missing', bed: 'F-21', patientName: 'Ashma Begum' }, pts, beds);
  assert.equal(cached.bed, 'F-21');
  assert.equal(cached.name, 'Ashma Begum');
  assert.equal(cached.patient, null);

  const unlinked = nurseEventPatient({ id: 'e5', pid: null, title: 'Ward sync' }, pts, beds);
  assert.equal(unlinked.bed, '');
  assert.equal(unlinked.name, '');
});

test('BDFT batch & short helpers strip Dr titles consistently and avoid single-word DS collisions', () => {
  ctx.configuration = {
    batches: [
      { id: 'batch-1', name: '2nd Year', doctors: [{ name: 'Dr. Shabnam', abbreviation: 'SHA' }] },
      { id: 'batch-2', name: '1st Year', doctors: [] }
    ]
  };
  assert.equal(bdftCanonicalBatch('2nd year'), '2nd Year');
  assert.equal(bdftGetResidentBatch({ displayName: 'Dr Shabnam', bdft_batch: '2nd Year' }), '2nd Year');
  assert.equal(bdftGetResidentBatch({ displayName: 'Dr Shabnam', bdft_batch: '' }), '2nd Year');
  assert.equal(bdftGetResidentShort({ displayName: 'Dr Shabnam', bdft_short: '' }), 'SHA');
  assert.equal(bdftGetResidentShort({ displayName: 'Dr Siddeeq', bdft_short: '' }), 'SID');
  assert.equal(bdftGetResidentShort({ displayName: 'Dr Akaash', bdft_short: '' }), 'AKA');
});

test('bdftActiveBedLookup and bdftToWardBedNo skip inactive duplicate bed records', () => {
  ctx.S = {
    beds: [
      { id: 'bed_4p275l', no: 'Iso-26', active: true },
      { id: 'bed_h0sttb', no: 'ISO-26', active: false },
      { id: 'bed_9l7d2f', no: 'Iso-27', active: true },
      { id: 'bed_d18lsf', no: 'ISO-27', active: false }
    ]
  };
  const lookup = bdftActiveBedLookup([
    { id: 'bed_4p275l', label: 'Iso-26' },
    { id: 'bed_9l7d2f', label: 'Iso-27' }
  ]);
  assert.equal(lookup.get(bdftCanonBed('Iso-26')), 'bed_4p275l');
  assert.equal(lookup.get(bdftCanonBed('Iso-27')), 'bed_9l7d2f');
  assert.equal(lookup.has('bed_h0sttb'), false);
  assert.equal(bdftToWardBedNo('ISO-26'), 'Iso-26');
});

test('recHistorySort orders entries newest-first and breaks same-minute ties in causal reverse', () => {
  const input = [
    { kind: 'admit', title: 'Admitted to M-04', at: '2026-12-09T09:00:00Z' },
    { kind: 'med', title: 'Medications started', at: '2026-12-09T09:00:20Z' },
    { kind: 'lab', title: 'Investigations · CBC', at: '2026-12-08T06:30:00Z' },
    { kind: 'mse', title: 'Mental status examination', at: '2026-12-11T10:15:00Z' },
    { kind: 'dis', title: 'Discharged', at: '2026-12-12T12:00:00Z' }
  ];
  const sorted = recHistorySort(input);
  assert.deepEqual(
    sorted.map(x => x.title),
    ['Discharged', 'Mental status examination', 'Medications started', 'Admitted to M-04', 'Investigations · CBC']
  );
  // Original array must not be mutated (keeps PDF export and discharge summary order intact).
  assert.equal(input[0].title, 'Admitted to M-04');
});

test('recDateTimeParts separates date and time accurately for timed, shift, date-only, and lab entries', () => {
  ctx.labIstMins = t => {
    const d = new Date(t + 330 * 60000);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  };
  const timed = recDateTimeParts({ kind: 'mse', at: '2026-12-12T09:05:00Z' });
  assert.equal(timed.date, '12 Dec 2026');
  assert.equal(timed.time, '14:35');

  const dateOnly = recDateTimeParts({ kind: 'note', at: '2026-12-10' });
  assert.equal(dateOnly.date, '10 Dec 2026');
  assert.equal(dateOnly.time, '');

  const medShift = recDateTimeParts({
    kind: 'med',
    medShift: true,
    title: 'Medication changes · Morning shift',
    at: '2026-12-12T02:45:00Z',
    atLabel: '12 Dec 2026, 08:15–10:30'
  });
  assert.equal(medShift.date, '12 Dec 2026');
  assert.equal(medShift.time, '08:15–10:30');

  const dateOnlyLab = recDateTimeParts({
    kind: 'lab',
    at: '2026-12-11T06:30:00Z',
    atLabel: '11 Dec 2026',
    report: { reportedAt: '2026-12-11' }
  });
  assert.equal(dateOnlyLab.date, '11 Dec 2026');
  assert.equal(dateOnlyLab.time, '');
});

test('recAdmissionSheetHtml strips pinned summary duplicates and formats admission details cleanly', () => {
  const htmlOut = recAdmissionSheetHtml({
    kind: 'admit',
    body: [
      'Hospital no: 26/11482',
      'MRD No: MRD-4410',
      'Primary diagnosis: Alcohol dependence',
      'Secondary diagnosis: Hypertension',
      'Comorbidities: T2DM',
      'Consultant: Dr. S. Ghosh',
      'Source of referral: Emergency',
      'Reason: Acute withdrawal tremors',
      'Medications:',
      'Tab. Thiamine 100 mg · PO · TDS'
    ].join('\n')
  });
  assert.equal(htmlOut.includes('26/11482'), false);
  assert.equal(htmlOut.includes('MRD-4410'), false);
  assert.equal(htmlOut.includes('Alcohol dependence'), false);
  assert.equal(htmlOut.includes('Emergency'), true);
  assert.equal(htmlOut.includes('Acute withdrawal tremors'), true);
  assert.equal(htmlOut.includes('Tab. Thiamine 100 mg · PO · TDS'), true);
});

test('buildRecordPdf renders single-sheet layout with pinned summary and preserves chronological order', () => {
  const bytes = buildRecordPdf(
    {
      name: 'Sanjib Chouhan',
      ageSex: '26M',
      bedLabel: 'Bed E-29',
      legal: ['JAIL'],
      version: 'R2.0.30',
      dept: 'Department of Psychiatry - AMCH Dibrugarh',
      dxMain: 'Psychosis NOS',
      dxExtra: 'Comorbidities: Alcohol dependence',
      entryCount: 3,
      line: 'Hosp No: 20260346553 · Consultant: Dr S Ghosh',
      gen: 'Generated 12 Dec 2026, 21:00',
      genShort: '12 Dec 2026, 21:00'
    },
    [
      {
        kind: 'admit',
        kindLabel: 'ADMISSION',
        date: '01 Dec 2026',
        time: '14:47',
        actor: 'Dr T. Alom',
        title: 'Admitted to E-29',
        kv: [{ k: 'Source of referral', v: 'Central Jail' }, { k: 'Reason', v: 'Observation' }],
        admitMeds: ['Tab. Olanzapine · 10mg · PO · HS']
      },
      {
        kind: 'med',
        kindLabel: 'MEDICATION',
        date: '03 Dec 2026',
        time: '09:15–10:00',
        actor: 'Dr T. Alom',
        title: 'Medication changes · Morning shift',
        summary: 'Started 1 · Changed 1',
        meds: [
          { text: 'Tab. Lorazepam · 2mg · PO · BD', isNew: true, startedThis: true },
          { text: 'Tab. Olanzapine · 15mg · PO · HS', changed: true, change: '10mg → 15mg' }
        ]
      },
      {
        kind: 'mse',
        kindLabel: 'MSE',
        date: '05 Dec 2026',
        time: '11:20',
        actor: 'Dr S. Roy',
        urgent: true,
        pill: 'High risk',
        title: 'Mental status examination',
        msx: [{ lb: 'Mood', v: ['Feels guarded'] }]
      }
    ]
  );
  const pdf = Buffer.from(bytes).toString('latin1');
  assert.equal(pdf.startsWith('%PDF-1.4'), true);
  assert.equal(pdf.trimEnd().endsWith('%%EOF'), true);
  assert.equal(pdf.includes('(Psychosis NOS)'), true);
  assert.equal(pdf.includes('(JAIL)'), true);
  assert.equal(pdf.includes('(Central Jail)'), true);
  assert.equal(pdf.includes('(Started)'), true);
  assert.equal(pdf.includes('(High risk)'), true);
  // Chronological oldest-to-newest order must be preserved (Admission before Med changes before MSE).
  const idxAdmit = pdf.indexOf('(Admitted to E-29)');
  const idxMed = pdf.indexOf('(Medication changes');
  const idxMse = pdf.indexOf('(Mental status examination)');
  assert.ok(idxAdmit > 0 && idxMed > idxAdmit && idxMse > idxMed, 'PDF entries must stay chronological');
});

test('recSkipEvent excludes discharge certificate events from clinical history while keeping clinical events', () => {
  assert.equal(recSkipEventTitle('Discharge certificate printed · v1'), true);
  assert.equal(recSkipEvent({ id: 'dcert-123', title: 'Discharge certificate re-printed · v2', kind: 'note' }), true);
  assert.equal(recSkipEvent({ id: 'ev-9', title: 'Printed summary', kind: 'dcert' }), true);
  assert.equal(recSkipEvent({
    id: 'dedit-1',
    title: 'Discharge record edited · edit 1',
    kind: 'note',
    detail: 'Reason: typo\nCertificate wording / page 2: A -> B'
  }), true);
  assert.equal(recSkipEvent({
    id: 'dedit-2',
    title: 'Discharge record edited · edit 2',
    kind: 'note',
    detail: 'Reason: updated meds\nMedications on discharge: Old -> New'
  }), false);
  assert.equal(recSkipEvent({ id: 'ev-10', title: 'Status updated', kind: 'note', detail: 'Calm today' }), false);
});

test('Bed number shorthand translator handles ward codes, aliases, and inactive beds', () => {
  const sampleBeds = [
    { id: 'b_e28', no: 'E-28', sectionId: 'sec_e', sectionName: 'E Ward', sectionSort: 0, active: true },
    { id: 'b_m01', no: 'M-01', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_m02', no: 'M-02', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_m12', no: 'M-12', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_mx01', no: 'MX-01', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_mx05_inact', no: 'MX-05', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: false },
    { id: 'b_f18', no: 'F-18', sectionId: 'sec_f', sectionName: 'Female', sectionSort: 2, active: true },
    { id: 'b_iso26_inact', no: 'ISO-26', sectionId: 'sec_i', sectionName: 'Isolation', sectionSort: 3, active: false },
    { id: 'b_iso26', no: 'Iso-26', sectionId: 'sec_i', sectionName: 'Isolation', sectionSort: 3, active: true },
    { id: 'b_pc01', no: 'PC-01', sectionId: 'sec_pc', sectionName: 'Paying Cabin', sectionSort: 4, active: true },
    { id: 'b_d03', no: 'D-03', sectionId: 'sec_d', sectionName: 'De-addiction', sectionSort: 5, active: true },
    { id: 'b_d08', no: 'D-08', sectionId: 'sec_d', sectionName: 'De-addiction', sectionSort: 5, active: true },
    { id: 'b_ddc_inact', no: 'DDC-03', sectionId: 'sec_d', sectionName: 'De-addiction', sectionSort: 5, active: false }
  ];
  const cat = bdftBuildTranslatorCatalog(sampleBeds);

  // User example + common shorthand translations
  assert.equal(bdftTranslateBedCode('M2', cat), 'M-02');
  assert.equal(bdftTranslateBedCode('m 02', cat), 'M-02');
  assert.equal(bdftTranslateBedCode('m12', cat), 'M-12');
  assert.equal(bdftTranslateBedCode('pc1', cat), 'PC-01');
  assert.equal(bdftTranslateBedCode('p1', cat), 'PC-01');
  assert.equal(bdftTranslateBedCode('mx1', cat), 'MX-01');
  assert.equal(bdftTranslateBedCode('e28', cat), 'E-28');
  assert.equal(bdftTranslateBedCode('iso26', cat), 'Iso-26');
  assert.equal(bdftTranslateBedCode('i26', cat), 'Iso-26');
  assert.equal(bdftTranslateBedCode('ddc3', cat), 'D-03');
  assert.equal(bdftTranslateBedCode('male2', cat), 'M-02');
  // Standalone structural formatting without a loaded catalog
  assert.equal(bdftTranslateBedCode('M2'), 'M-02');
  assert.equal(bdftTranslateBedCode('iso26'), 'Iso-26');

  // Direct active label must beat alias fallback if P-01 exists alongside PC-01
  const catWithDirectP = bdftBuildTranslatorCatalog([
    ...sampleBeds,
    { id: 'b_p01', no: 'P-01', sectionId: 'sec_pc', sectionName: 'Paying Cabin', sectionSort: 4, active: true }
  ]);
  assert.equal(bdftTranslateBedCode('p1', catWithDirectP), 'P-01');

  // Inactive and unknown tokens must be flagged cleanly instead of resolving silently
  const inact = bdftResolveBedToken('mx5', cat);
  assert.equal(inact.ok, false);
  assert.equal(inact.reason, 'inactive');
  assert.equal(inact.inactiveCode, 'MX-05');

  const unknown = bdftResolveBedToken('Z99', cat);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, 'unknown');
  assert.equal(bdftTranslateBedCode('Z99', cat), 'Z99');

  // Space-separated parser translates, deduplicates, and reports unknown tokens
  const parsed = bdftParseSpaceSeparatedBeds('M2 d8, F-18; M-02 mx5 Z99', cat);
  assert.equal(parsed.formatted, 'M-02 D-08 F-18');
  assert.deepEqual(Array.from(parsed.duplicates), ['M-02']);
  assert.deepEqual(Array.from(parsed.unknown.map(u => u.raw)), ['mx5', 'Z99']);
});

test('Bed suggestion dropdown ranks exact shorthand matches, cursor tokens, and owner availability', () => {
  const cat = bdftBuildTranslatorCatalog([
    { id: 'b_m01', no: 'M-01', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_m02', no: 'M-02', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_m10', no: 'M-10', sectionId: 'sec_m', sectionName: 'Male', sectionSort: 1, active: true },
    { id: 'b_d03', no: 'D-03', sectionId: 'sec_d', sectionName: 'De-addiction', sectionSort: 5, active: true }
  ]);

  const tokMid = bdftTokenAtCursor('M-01 d3 F-18', 6);
  assert.equal(tokMid.token, 'd3');
  assert.equal(tokMid.before, 'M-01 ');
  assert.equal(tokMid.after, ' F-18');

  const tokTrail = bdftTokenAtCursor('M-01 ', 5);
  assert.equal(tokTrail.token, '');

  const ownerByBedId = new Map([
    ['b_m01', { residentId: 'res_b', displayName: 'Dr B', short: 'DB' }]
  ]);
  const sM1 = bdftSuggestBeds('M1', cat, {
    currentResidentId: 'res_a',
    ownerByBedId,
    inDraftBedIds: new Set()
  });
  assert.equal(sM1[0].code, 'M-01');
  assert.equal(sM1[0].exactFromQuery, true);
  assert.equal(sM1[0].owner.displayName, 'Dr B');
  assert.equal(sM1.some(s => s.code === 'M-10'), true);

  // When query is empty, available beds appear ahead of claimed beds
  const sAll = bdftSuggestBeds('', cat, {
    currentResidentId: 'res_a',
    ownerByBedId,
    inDraftBedIds: new Set()
  });
  assert.notEqual(sAll[0].code, 'M-01');
  assert.equal(sAll[sAll.length - 1].code, 'M-01');
});

test('Office Admin discharge PDF codec round-trips multi-chunk binary PDFs and tracks revisions', () => {
  // Larger than the 32 KB (0x8000) chunk size to exercise multi-chunk encoding cleanly
  const largePdf = new Uint8Array(68000);
  largePdf.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a], 0);
  for (let i = 15; i < largePdf.length; i++) largePdf[i] = (i * 131 + 17) & 0xff;
  const b64 = oaCertBytesToB64(largePdf);
  assert.ok(b64.length > 0);
  const decoded = oaCertB64ToBytes(b64);
  assert.equal(decoded.length, largePdf.length);
  assert.deepEqual(Array.from(decoded.slice(0, 32)), Array.from(largePdf.slice(0, 32)));
  assert.deepEqual(Array.from(decoded.slice(-32)), Array.from(largePdf.slice(-32)));
  assert.equal(oaCertBytesToB64(new Uint8Array(0)), '');
  assert.throws(() => oaCertB64ToBytes('   '), /Empty PDF payload/);

  // Built-in PDF generator bytes also round-trip identically
  const built = buildRecordPdf(
    {
      name: 'Test Patient',
      ageSex: '29M',
      bedLabel: 'Bed M-02',
      version: 'R2.0.34',
      dept: 'Department of Psychiatry - AMCH',
      entryCount: 0,
      gen: '15 Dec 2026, 18:00',
      genShort: '15 Dec 2026, 18:00'
    },
    []
  );
  const rebuilt = oaCertB64ToBytes(oaCertBytesToB64(built));
  assert.equal(rebuilt.length, built.length);
  assert.equal(String.fromCharCode(...rebuilt.slice(0, 5)), '%PDF-');

  // Revision / print / download status badges update cleanly as updates replace prior PDFs
  assert.deepEqual({ ...oaCertStatusMeta({ revision: 1, downloaded_revision: 0, printed_revision: 0 }) }, {
    label: 'New v1 · awaiting print',
    tone: 'new',
    needsAction: true
  });
  assert.deepEqual({ ...oaCertStatusMeta({ revision: 1, downloaded_revision: 1, printed_revision: 0 }) }, {
    label: 'Downloaded v1 · print ready',
    tone: 'info',
    needsAction: true
  });
  assert.deepEqual({ ...oaCertStatusMeta({ revision: 1, downloaded_revision: 1, printed_revision: 1 }) }, {
    label: 'Printed v1',
    tone: 'ok',
    needsAction: false
  });
  // After an edit overwrites revision 1 with revision 2 in place:
  assert.deepEqual({ ...oaCertStatusMeta({ revision: 2, downloaded_revision: 1, printed_revision: 1 }) }, {
    label: 'Updated v2 · re-print',
    tone: 'warn',
    needsAction: true
  });

  const sampleList = [
    { cert_id: 'c1', patient_name: 'Asha Devi', hospital_no: 'H-101', mrd_no: 'MRD-9', sent_by_name: 'Dr K', discharge_mode: 'advice', revision: 2, printed_revision: 1 },
    { cert_id: 'c2', patient_name: 'Ramesh Rao', hospital_no: 'H-102', mrd_no: 'MRD-10', sent_by_name: 'Dr M', discharge_mode: 'request', revision: 1, printed_revision: 1 }
  ];
  assert.deepEqual(oaCertFilterRows(sampleList, '', 'unprinted').map(x => x.cert_id), ['c1']);
  assert.deepEqual(oaCertFilterRows(sampleList, '', 'updated').map(x => x.cert_id), ['c1']);
  assert.deepEqual(oaCertFilterRows(sampleList, 'mrd-10', 'all').map(x => x.cert_id), ['c2']);
});

test('5-step discharge wizard validates per-step rules, conditional modes, drafts, and merge precedence', () => {
  const mkCtx = (opts = {}) => ({
    nowMs: Date.parse('2026-12-15T12:00:00Z'),
    normMrdFn: v => String(v == null ? '' : v).trim(),
    mrdOwnerFn: opts.mrdOwnerFn || (() => null),
    mrdDupMsgFn: o => 'MRD No. already belongs to ' + ((o && o.name) || 'another patient'),
    disNeedsMrdFn: p => !!p && !String(p.mrdNo || '').trim(),
    disReqNormFn: (list, mode) => (Array.isArray(list) ? list : []).filter(k => k !== 'self' || mode !== 'dama'),
    disCertModeFn: m => ['advice', 'request', 'dama'].includes(m || 'advice'),
    disTransferDeptStateFn: d => ({ choice: (d && d.transferDeptChoice) || '', other: (d && d.transferDeptOther) || '' }),
    disTransferDeptValFn: d => ((d && d.transferDeptChoice) === 'Other' ? String((d && d.transferDeptOther) || '').trim() : String((d && (d.transferDeptChoice || d.transferDept)) || '').trim()),
    dmCountFn: dm => Object.keys((dm && dm.sel) || {}).filter(k => dm.sel[k]).length + ((dm && dm.add) || []).filter(m => String((m && m.drug) || '').trim()).length,
    dmSplitNameFn: nm => ({ name: nm, rest: '' }),
    certAdviceLinesFn: x => String((x && x.dischargeAdvice) || '').split(/\n+/).map(s => s.trim()).filter(Boolean),
    badDate: !!opts.badDate
  });

  const patNoMrd = { id: 'p1', name: 'Asha', admittedAt: '2026-12-10T06:00:00Z', mrdNo: '' };
  const patWithMrd = { id: 'p2', name: 'Ravi', admittedAt: '2026-12-10T06:00:00Z', mrdNo: 'MRD-88' };

  // Step clamping & step metadata
  assert.equal(DIS_WIZ_STEPS.length, 5);
  assert.equal(disWizClampStep(0), 1);
  assert.equal(disWizClampStep(9), 5);
  assert.equal(disWizClampStep('3'), 3);

  const pairs = errs => Array.from(errs, e => `${e.step}:${e.id}`);

  // Step 1: MRD missing flagged cleanly
  const eMrd = disWizCollectErrors(patNoMrd, { mode: 'advice', ddate: '2026-12-15T10:00', dnomeds: true, dadvice: 'Rest', dreview: '2 weeks' }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(eMrd), ['1:dmrd']);

  // Step 2: invalid / pre-admission / future discharge date flagged on step 2
  const ePreAdm = disWizCollectErrors(patWithMrd, { mode: 'advice', ddate: '2026-12-09T10:00', dnomeds: true, dadvice: 'Rest', dreview: '2 weeks' }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(ePreAdm), ['2:ddate']);
  const eFuture = disWizCollectErrors(patWithMrd, { mode: 'advice', ddate: '2026-12-16T12:00', dnomeds: true, dadvice: 'Rest', dreview: '2 weeks' }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(eFuture), ['2:ddate']);

  // Step 2: DAMA requires requester; allows DAMA without mandatory advice/review
  const eDamaNoReq = disWizCollectErrors(patWithMrd, { mode: 'dama', ddate: '2026-12-15T10:00', dreq: [], dnomeds: true }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(eDamaNoReq), ['2:disReq']);
  const eDamaOk = disWizCollectErrors(patWithMrd, { mode: 'dama', ddate: '2026-12-15T10:00', dreq: ['spouse'], dnomeds: true }, { sel: {}, add: [] }, mkCtx());
  assert.equal(eDamaOk.length, 0);

  // Step 2: Transfer requires receiving department & reason, skips discharge meds/advice steps
  const eXferMiss = disWizCollectErrors(patWithMrd, { mode: 'transfer', ddate: '2026-12-15T10:00', transferDeptChoice: 'Other', transferDeptOther: '', transferReason: '' }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(eXferMiss), ['2:dtransferdeptOther', '2:dtransferreason']);
  const eXferOk = disWizCollectErrors(patWithMrd, { mode: 'transfer', ddate: '2026-12-15T10:00', transferDeptChoice: 'Neurology', transferReason: 'Focal deficit' }, { sel: {}, add: [] }, mkCtx());
  assert.equal(eXferOk.length, 0);

  // Step 3: Ordinary advice requires meds or dnomeds, plus dose & freq/taper instructions
  const eNoMeds = disWizCollectErrors(patWithMrd, { mode: 'advice', ddate: '2026-12-15T10:00', dnomeds: false, dadvice: 'Continue', dreview: '2 weeks' }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(eNoMeds), ['3:dmAcc']);
  const eMedFields = disWizCollectErrors(patWithMrd, { mode: 'advice', ddate: '2026-12-15T10:00', dadvice: 'Continue', dreview: '2 weeks' }, { sel: {}, add: [{ drug: 'Olanzapine', dose: '', freq: '', instr: '' }] }, mkCtx());
  assert.deepEqual(pairs(eMedFields), ['3:dmdose0', '3:dmfreq0']);
  const eMedTaperOk = disWizCollectErrors(patWithMrd, { mode: 'advice', ddate: '2026-12-15T10:00', dadvice: 'Continue', dreview: '2 weeks' }, { sel: {}, add: [{ drug: 'Lorazepam', dose: '1 mg', freq: '', instr: '1 tab HS x 5 days then stop' }] }, mkCtx());
  assert.equal(eMedTaperOk.length, 0);

  // Step 4: Missing advice / review caught cleanly on Step 4
  const eStep4 = disWizCollectErrors(patWithMrd, { mode: 'advice', ddate: '2026-12-15T10:00', dnomeds: true, dadvice: '', dreview: '' }, { sel: {}, add: [] }, mkCtx());
  assert.deepEqual(pairs(eStep4), ['4:dadvice', '4:dreview']);

  // Draft builder includes full state + disStep and preserves backwards-compatible v2 merge rules
  const keep = disDraftBuildKeep('p2', {
    ddx: 'BPAD', ddx2: 'AUD', ddx3: '', dcomorb: 'T2DM',
    mode: 'request', outcome: 'improved', ddate: '2026-12-15T10:00',
    dadvice: 'Rest', dreview: '3 weeks', treat: ['conservative', 'ect'], dect: 6,
    dmrd: 'MRD-88', dnomeds: false, dreq: ['self'], dreqName: 'Ravi',
    transferDeptChoice: '', transferReason: ''
  }, { sel: {}, add: [{ drug: 'Lithium', dose: '400 mg', route: 'PO', freq: 'BD', instr: '' }] }, 4, { savedAt: '2026-12-15T11:00:00Z', hasDisMse: true, tfState: { choice: '', other: '' }, tfVal: '' });
  assert.equal(keep.version, 2);
  assert.equal(keep.disStep, 4);
  assert.equal(keep.hasDisMse, true);
  assert.equal(keep.meds.add.length, 1);
  assert.equal(keep.ddx2, 'AUD');

  const olderRemote = { patientId: 'p2', savedAt: '2026-12-15T10:00:00Z', disStep: 2 };
  const newerLocal = { patientId: 'p2', savedAt: '2026-12-15T11:30:00Z', disStep: 3 };
  const mergeLocalWins = disDraftMergeChoice(newerLocal, olderRemote, olderRemote.savedAt);
  assert.equal(mergeLocalWins.source, 'local');
  assert.equal(mergeLocalWins.needsCloudPush, true);
  assert.equal(mergeLocalWins.chosen.disStep, 3);

  const newerRemote = { patientId: 'p2', savedAt: '2026-12-15T12:00:00Z', disStep: 5 };
  const mergeRemoteWins = disDraftMergeChoice(newerLocal, newerRemote, newerRemote.savedAt);
  assert.equal(mergeRemoteWins.source, 'remote');
  assert.equal(mergeRemoteWins.needsCloudPush, false);
  assert.equal(mergeRemoteWins.chosen.disStep, 5);

  // Restoring a Step 5 draft keeps discharge meds object separate from Admit meds array so readMedRows/censusDraft never throws
  ctx.document = { getElementById: () => null };
  ctx.val = () => '';
  const censusBefore = { meds: [{ drug: '', dose: '', route: 'PO', freq: 'OD' }], ddxPid: 'other' };
  const restored = Object.assign({}, censusBefore, disDraftToCensusPatch(keep, 'Fallback Dx'), { meds: censusBefore.meds });
  assert.equal(Array.isArray(restored.meds), true);
  assert.equal('version' in restored, false);
  assert.equal('disStep' in restored, false);
  assert.equal(restored.dreqName, 'Ravi');
  assert.equal(readMedRows('a', restored.meds).length, 1);
  // Even if a non-array list ever reaches readMedRows, it returns [] instead of throwing
  assert.deepEqual(Array.from(readMedRows('a', { sel: {}, add: [] })), []);

  // Global escAttr escapes HTML/quotes safely inside inline onclick & preview iframe attrs
  assert.equal(escAttr(`blob:http://x/"'><&`), 'blob:http://x/&quot;&#39;&gt;&lt;&amp;');
  const errHtml = disWizErrBannerHtml([{ step: 2, id: 'dmrd', focusId: "dm'rd", msg: 'Missing MRD' }]);
  assert.ok(errHtml.includes("disWizJumpToError(2,'dm&#39;rd','dmrd')"));
});

test('Radiological investigations category supports USG, X-Ray, CT, MRI, free-text findings without unit/ref constraints, and wraps cleanly in PDF', () => {
  // Core modalities present
  assert.deepEqual(
    Array.from(LAB_RAD_MODALITIES, m => m.code),
    ['rad_usg', 'rad_xray', 'rad_ct', 'rad_mri', 'rad_doppler']
  );
  assert.equal(labIsRadCode('rad_usg'), true);
  assert.equal(labIsRadCode('rad_mri'), true);
  assert.equal(labIsRadCode('hb'), false);

  // Study titles & unique Postgres-safe test_code generation
  const used = new Set();
  const c1 = labRadBuildCode('rad_usg', 'Whole abdomen', false, used);
  used.add(c1);
  assert.equal(c1, 'rad_usg');
  assert.equal(labRadDisplayName({ code: 'rad_usg', custom: false, study: 'Whole abdomen' }), 'USG — Whole abdomen');

  // Second USG or custom imaging study gets a disambiguated rad_* test_code
  const c2 = labRadBuildCode('rad_usg', 'Pelvis', false, used);
  used.add(c2);
  assert.equal(c2, 'rad_usg_pelvis');
  assert.match(c2, /^[a-z0-9_]{1,40}$/);

  const c3 = labRadBuildCode('rad_other', 'HRCT Thorax', true, used);
  used.add(c3);
  assert.equal(c3, 'rad_hrct_thorax');

  // Splitting printed names round-trips preset & custom studies cleanly
  const sp1 = labRadSplitName('rad_ct', 'CT — NCCT Brain');
  assert.equal(sp1.custom, false);
  assert.equal(sp1.modCode, 'rad_ct');
  assert.equal(sp1.study, 'NCCT Brain');
  const sp2 = labRadSplitName('rad_hrct_thorax', 'HRCT Thorax');
  assert.equal(sp2.custom, true);
  assert.equal(sp2.name, 'HRCT Thorax');

  // Radiology evaluation accepts multi-line prose findings with ZERO unit or reference constraints
  const longProse = 'Mild diffuse hepatic steatosis (Grade I). Portal vein 10 mm.\nNo focal lesion, biliary dilatation, or free fluid. Normal bilateral kidneys & spleen.';
  const rUsg = labEval('rad_usg', longProse, 'M', { rad: true, panel: 'Radiology', code: 'rad_usg' });
  assert.equal(rUsg.ok, true);
  assert.equal(rUsg.rad, true);
  assert.equal(rUsg.num, null);
  assert.equal(rUsg.text, longProse);
  assert.equal(rUsg.flag, null);
  assert.equal(rUsg.state, 'green');
  assert.equal(rUsg.crit, null);

  // >1800 chars is blocked gracefully before hitting server 2048-byte limit
  const tooLong = 'A'.repeat(LAB_RAD_MAX_LEN + 5);
  const rOver = labEval('rad_mri', tooLong, 'F', { rad: true, panel: 'Radiology', code: 'rad_mri' });
  assert.equal(rOver.ok, false);
  assert.equal(rOver.state, 'red');

  // Non-radiology custom row still requires unit / numeric formatting
  const rNonRad = labEval('x_ferritin', 'Not clear text', 'M', { custom: true, name: 'Ferritin', unit: '' });
  assert.equal(rNonRad.ok, false);

  // Record PDF renders wrapped multi-line radiology findings without fixed-column truncation
  const pdf = buildRecordPdf(
    {
      name: 'Rad Patient',
      ageSex: '40F',
      bedLabel: 'Bed F-01',
      version: 'R2.0.36',
      dept: 'Department of Psychiatry - AMCH',
      entryCount: 1,
      gen: '16 Dec 2026, 09:00',
      genShort: '16 Dec 2026, 09:00'
    },
    [
      {
        kind: 'lab',
        kindLabel: 'Labs',
        date: '16 Dec 2026',
        time: '',
        actor: 'Intern A',
        title: 'Radiology (MRI — MRI Brain, CT — NCCT Head)',
        radRows: [
          {
            n: 'MRI — MRI Brain',
            v: 'No acute infarct, intracranial haemorrhage, or space-occupying lesion.\nMild age-related cerebral cortical atrophy; ventricles and basal cisterns normal.'
          },
          {
            n: 'X-Ray — Chest PA',
            v: 'Clear bilateral lung fields, costophrenic angles sharp, normal cardiothoracic ratio.'
          }
        ]
      }
    ]
  );
  const pdfStr = Buffer.from(pdf).toString('latin1');
  assert.equal(pdfStr.slice(0, 5), '%PDF-');
  assert.ok(pdfStr.includes('MRI Brain'));
  assert.ok(pdfStr.includes('intracranial haemorrhage'));
  assert.ok(pdfStr.includes('costophrenic angles sharp'));
});

test('Minimal visual theme early head init, independent persistence, Appearance UI, and CSS isolation', () => {
  const headMatch = html.match(/<meta name="color-scheme"[^>]*\/>\s*<script>([\s\S]*?)\/\* V85\.5_CRITICAL_STATUS_RETENTION \*\//);
  assert.ok(headMatch, 'Early theme init script must exist in <head>');
  const earlyInitSrc = headMatch[1].trim();

  function makeMockEnv(initialStorage = {}, opts = {}) {
    const store = new Map(Object.entries(initialStorage));
    const attrs = new Map();
    const classSet = new Set(opts.classes || []);
    let themeColor = '#001c65';
    const metaEl = {
      getAttribute(k) { return k === 'content' ? themeColor : null; },
      setAttribute(k, v) { if (k === 'content') themeColor = String(v); }
    };
    const documentElement = {
      style: {},
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      classList: {
        contains(c) { return classSet.has(c); },
        add(c) { classSet.add(c); },
        remove(c) { classSet.delete(c); }
      }
    };
    return {
      store,
      attrs,
      classSet,
      getThemeColor: () => themeColor,
      localStorage: {
        getItem(k) { return store.has(k) ? store.get(k) : null; },
        setItem(k, v) { store.set(String(k), String(v)); },
        removeItem(k) { store.delete(String(k)); }
      },
      document: {
        documentElement,
        querySelector(sel) { return sel === 'meta[name="theme-color"]' ? metaEl : null; }
      }
    };
  }

  // 1. Early init defaults to minimal/light/comfortable/violet when storage is empty
  const envDefault = makeMockEnv();
  vm.runInContext(earlyInitSrc, vm.createContext({
    localStorage: envDefault.localStorage,
    document: envDefault.document
  }));
  assert.equal(envDefault.attrs.get('data-style'), 'minimal');
  assert.equal(envDefault.attrs.get('data-theme'), 'light');
  assert.equal(envDefault.attrs.get('data-density'), 'comfortable');
  assert.equal(envDefault.attrs.get('data-palette'), 'violet');
  assert.equal(envDefault.document.documentElement.style.colorScheme, 'light');
  assert.equal(envDefault.getThemeColor(), '#ffffff');

  // Explicit 'classic' storage preference is still honoured without Minimal override
  const envClassic = makeMockEnv({
    'ward-command-style-v1': 'classic',
    'ward-command-theme': 'light'
  });
  vm.runInContext(earlyInitSrc, vm.createContext({
    localStorage: envClassic.localStorage,
    document: envClassic.document
  }));
  assert.equal(envClassic.attrs.get('data-style'), 'classic');
  assert.equal(envClassic.getThemeColor(), '#f6f4f9');

  // 2. Early init applies Minimal Light and Minimal Dark without Classic flash
  const envMinLight = makeMockEnv({
    'ward-command-style-v1': 'minimal',
    'ward-command-theme': 'light',
    'ward-command-density-v1': 'compact',
    'ward-command-palette-v1': 'blue'
  });
  vm.runInContext(earlyInitSrc, vm.createContext({
    localStorage: envMinLight.localStorage,
    document: envMinLight.document
  }));
  assert.equal(envMinLight.attrs.get('data-style'), 'minimal');
  assert.equal(envMinLight.attrs.get('data-theme'), 'light');
  assert.equal(envMinLight.attrs.get('data-density'), 'compact');
  assert.equal(envMinLight.attrs.get('data-palette'), 'blue');
  assert.equal(envMinLight.document.documentElement.style.colorScheme, 'light');
  assert.equal(envMinLight.getThemeColor(), '#ffffff');

  const envMinDark = makeMockEnv({
    'ward-command-style-v1': 'minimal',
    'ward-command-theme': 'ot'
  });
  vm.runInContext(earlyInitSrc, vm.createContext({
    localStorage: envMinDark.localStorage,
    document: envMinDark.document
  }));
  assert.equal(envMinDark.attrs.get('data-style'), 'minimal');
  assert.equal(envMinDark.attrs.get('data-theme'), 'ot');
  assert.equal(envMinDark.document.documentElement.style.colorScheme, 'dark');
  assert.equal(envMinDark.getThemeColor(), '#000000');

  // 3. Extract theme/style/palette/density JS and setupView()
  const escSnip = html.match(/const esc=s=>[^\n]+/)?.[0];
  assert.ok(escSnip, 'esc helper must exist in index.html');
  const themeJsMatch = html.match(/const THEME_KEY="ward-command-theme";[\s\S]*?function setDensity\(d\)\{[\s\S]*?\n\}/);
  assert.ok(themeJsMatch, 'Theme, style, palette, and density functions must exist in index.html');
  const setupFnMatch = html.match(/function setupView\(\)\{[\s\S]*?\n\}/);
  assert.ok(setupFnMatch, 'setupView must exist in index.html');

  const env = makeMockEnv({ 'ward-command-palette-v1': 'green' });
  let renderCount = 0;
  const themeCtx = vm.createContext({
    Object,
    Array,
    String,
    Boolean,
    localStorage: env.localStorage,
    document: env.document,
    ui: { setupTab: 'theme' },
    canCfg: () => false,
    user: () => ({ role: 'resident' }),
    Feedback: { prefs: () => ({ haptic: true, sound: false }) },
    connectionView: () => '',
    render: () => { renderCount += 1; }
  });
  vm.runInContext(
    escSnip + '\n' + themeJsMatch[0] + '\n' + setupFnMatch[0] +
    '\nObject.assign(this, { THEME_KEY, STYLE_KEY, PALETTE_KEY, DENSITY_KEY, PALETTES, currentStyle, applyStyle, setStyle, currentTheme, applyTheme, setTheme, currentPalette, applyPalette, setPalette, currentDensity, applyDensity, setDensity, syncThemeChrome, themeSwatches, setupView });',
    themeCtx
  );

  // Initial defaults: Minimal is active by default while preserving saved green palette
  assert.equal(themeCtx.currentStyle(), 'minimal');
  themeCtx.applyStyle(themeCtx.currentStyle());
  themeCtx.applyTheme(themeCtx.currentTheme());
  themeCtx.applyPalette();
  assert.equal(env.attrs.get('data-style'), 'minimal');
  assert.equal(env.attrs.get('data-theme'), 'light');
  assert.equal(env.attrs.get('data-palette'), 'green');
  assert.equal(env.getThemeColor(), '#ffffff');

  // Switch to Classic -> updates theme-color to #f6f4f9 while preserving green palette, then switch back to Minimal
  themeCtx.setStyle('classic');
  assert.equal(env.store.get('ward-command-style-v1'), 'classic');
  assert.equal(env.attrs.get('data-style'), 'classic');
  assert.equal(env.getThemeColor(), '#f6f4f9');
  themeCtx.setStyle('minimal');
  assert.equal(env.store.get('ward-command-style-v1'), 'minimal');
  assert.equal(env.attrs.get('data-style'), 'minimal');
  assert.equal(env.store.get('ward-command-palette-v1'), 'green');
  assert.equal(env.attrs.get('data-palette'), 'green');
  assert.equal(env.getThemeColor(), '#ffffff');

  // Switch to Night while Minimal is active -> dark chrome, stays Minimal
  themeCtx.setTheme('ot');
  assert.equal(env.store.get('ward-command-theme'), 'ot');
  assert.equal(env.attrs.get('data-theme'), 'ot');
  assert.equal(env.attrs.get('data-style'), 'minimal');
  assert.equal(env.getThemeColor(), '#000000');

  // Switch Density independently
  themeCtx.setDensity('compact');
  assert.equal(env.store.get('ward-command-density-v1'), 'compact');
  assert.equal(env.attrs.get('data-density'), 'compact');

  // ws-session-loading protects loader #001c65 theme-color
  env.classSet.add('ws-session-loading');
  env.document.querySelector('meta[name="theme-color"]').setAttribute('content', '#001c65');
  themeCtx.syncThemeChrome();
  assert.equal(env.getThemeColor(), '#001c65');
  env.classSet.delete('ws-session-loading');
  themeCtx.syncThemeChrome();
  assert.equal(env.getThemeColor(), '#000000');

  // Settings -> Appearance HTML under Minimal Dark locks Colour Theme while preserving saved Green label
  const minimalHtml = themeCtx.setupView();
  assert.ok(minimalHtml.indexOf('VISUAL STYLE') < minimalHtml.indexOf('APPEARANCE'), 'Visual Style card must appear above Appearance');
  assert.ok(minimalHtml.includes('class="card palette-card is-style-locked"'));
  assert.ok(minimalHtml.includes('Your saved colour theme (Green) is preserved for Classic.'));
  assert.ok(minimalHtml.includes('disabled aria-disabled="true"'));
  assert.ok(minimalHtml.includes(`onclick="setStyle('classic')"`));
  assert.ok(minimalHtml.includes(`onclick="setStyle('minimal')"`));

  // Switch back to Classic & Day -> Monochrome palette remains distinct & selectable
  themeCtx.setStyle('classic');
  themeCtx.setTheme('light');
  assert.equal(env.getThemeColor(), '#f6f4f9');
  assert.equal(env.store.get('ward-command-palette-v1'), 'green');
  const classicHtml = themeCtx.setupView();
  assert.ok(!classicHtml.includes('is-style-locked'));
  assert.ok(classicHtml.includes(`onclick="setPalette('mono')"`));
  themeCtx.setPalette('mono');
  assert.equal(env.store.get('ward-command-palette-v1'), 'mono');
  assert.ok(renderCount >= 5);

  // 4. Verify Minimal stylesheet placement, dark/legacy selectors, and nurse/oa-mode isolation
  const minStyleMatch = html.match(/<style id="ward-sync-minimal-theme-v1">([\s\S]*?)<\/style>\s*<\/body>/);
  assert.ok(minStyleMatch, '#ward-sync-minimal-theme-v1 must appear right before </body>');
  const minCss = minStyleMatch[1];
  assert.ok(minCss.includes('html[data-style="minimal"]'));
  assert.ok(minCss.includes('[data-theme="dark"]'));
  assert.ok(minCss.includes('[data-theme="night"]'));
  assert.ok(minCss.includes('[data-theme="ot"]'));
  assert.ok(minCss.includes(':not(.ws-nurse)'));
  assert.ok(minCss.includes(':not(.oa-mode)'));
  assert.ok(minCss.includes('.mse-layer .chip.lab-pc.on'));

  // Minimal inherits Classic corner-radius geometry across ALL elements in the app
  assert.ok(!/border-radius|--radius|--ws-radius|--ws-nav-[a-z-]*radius/.test(minCss), 'Minimal CSS must inherit Classic corner radii across all elements');
});

test('Wide-screen persistent primary navigation panel and navigation mapping fixes', () => {
  const pageTabMatch = html.match(/const PAGE_TAB=\{[^}]+\};/);
  assert.ok(pageTabMatch, 'PAGE_TAB must exist in index.html');
  const navBlockMatch = html.match(/function wardSyncIsDesktopNavWide\(\)\{[\s\S]*?function wsMoreMobileView\(\)\{[\s\S]*?\n\}/);
  assert.ok(navBlockMatch, 'Wide-screen nav helpers must exist in index.html');
  const iconPackMatch = html.match(/const WS_ICON_PATHS=\{[\s\S]*?function navIco\(name\)\{[^\n]+\}/);
  assert.ok(iconPackMatch, 'Icon helpers must exist in index.html');

  const routeObj = { page: 'home', id: null };
  const uiObj = { ctab: 'in', disListOnly: false, setupTab: 'theme', bdftMode: 'readonly' };
  const SObj = { userId: 'u1', unit: { name: 'Psychiatry Ward' } };
  let wideDesktop = true;

  const navCtx = vm.createContext({
    Object,
    Array,
    Set,
    String,
    Boolean,
    Date,
    encodeURIComponent,
    document: { querySelector: () => null },
    window: {
      matchMedia(q) {
        return { matches: wideDesktop ? true : q.includes('768px') };
      }
    },
    history: { pushState() {}, replaceState() {} },
    S: SObj,
    ui: uiObj,
    route: routeObj,
    nav: { tab: 'home', stack: [] },
    esc: s => String(s == null ? '' : s),
    hasResidentPermission: () => true,
    isConsultant: () => false,
    isIntern: () => false,
    canAdmin: () => true,
    canWrite: () => true,
    canBroadcast: () => true,
    isEveningDuty: () => true,
    go: (page, id) => { routeObj.page = page; routeObj.id = id || null; },
    render: () => {},
    bdftOpenMenu: () => { uiObj.bdftMode = (navCtx.canAdmin() || (navCtx.canWrite() && !navCtx.isIntern() && !navCtx.isConsultant())) ? 'menu' : 'readonly'; routeObj.page = 'bdft'; },
    bdftOpenReadOnly: () => { uiObj.bdftMode = 'readonly'; routeObj.page = 'bdft'; },
    bdftOpenSetup: () => { if (navCtx.canAdmin()) { uiObj.bdftMode = 'setup'; routeObj.page = 'bdft'; } else { navCtx.bdftOpenMenu(); } },
    wardView: () => 'WARD_VIEW',
    usersView: () => 'USERS_VIEW',
    fixedBedsAdminView: () => 'FIXEDBEDS_VIEW',
    setupView: () => 'SETUP_VIEW:' + uiObj.setupTab,
    aboutView: () => 'ABOUT_VIEW',
    connectionView: () => 'CONNECTION_VIEW',
    profileView: () => 'PROFILE_VIEW',
    pgtsView: () => 'PGTS_VIEW',
    wardRostersView: () => 'ROSTERS_VIEW',
    wardPgtRostersView: () => 'PG_ROSTERS_VIEW',
    wardFacultyRostersView: () => 'FACULTY_ROSTERS_VIEW',
    wardRosterSelectedId: null,
    censusView: () => `CENSUS_VIEW:${uiObj.ctab}:${uiObj.disListOnly}`,
    observeView: () => 'OBSERVE_VIEW',
    ectView: () => 'ECT_VIEW',
    myOrdersView: () => 'MYORDERS_VIEW',
    bdftView: () => `BDFT_VIEW:${uiObj.bdftMode}`,
    handoverView: () => 'HANDOVER_VIEW',
    tasksView: () => 'TASKS_VIEW',
    activityView: () => 'ACTIVITY_VIEW',
    broadcastView: () => 'BROADCAST_VIEW'
  });

  vm.runInContext(
    pageTabMatch[0] + '\n' + iconPackMatch[0] + '\n' + navBlockMatch[0] +
    '\nObject.assign(this, { PAGE_TAB, WS_ICON_PACK_IDS, WS_MORE_PAGES, wardSyncIsDesktopNavWide, wardSyncIsPatientSplitWide, wardSyncIsMoreTabletWide, wsNavActiveKey, reportsView, wsSelectMoreItem, wsMoreItemHeader, wsRenderMoreContent, wsMoreMenuHtml, wsMoreMasterDetailView, wsMoreMobileView, ico });',
    navCtx
  );

  // 1. Audit fixes on PAGE_TAB & WS_MORE_PAGES
  assert.equal(navCtx.PAGE_TAB.pedit, 'patients');
  assert.equal(navCtx.PAGE_TAB.handover, 'more');
  assert.equal(navCtx.PAGE_TAB.reports, 'more');
  assert.ok(navCtx.WS_MORE_PAGES.includes('bdft'));
  assert.ok(navCtx.WS_MORE_PAGES.includes('reports'));

  // 2. Icons exist for rosters, reports, and connection (fixed previously blank connection icon)
  assert.ok(navCtx.ico('connection').includes('#icon-connection'));
  assert.ok(navCtx.ico('rosters').includes('#icon-report-month'));
  assert.ok(navCtx.ico('reports').includes('#icon-export-monthly-report'));

  // 3. Persistent desktop menu includes Home -> Log out without Ward Setup duplicate
  const desktopMenu = navCtx.wsMoreMenuHtml('home', { desktop: true });
  assert.ok(desktopMenu.includes("wsSelectMoreItem('home')"));
  assert.ok(desktopMenu.includes("wsSelectMoreItem('patients')"));
  assert.ok(desktopMenu.includes('Ward Settings'));
  assert.ok(!desktopMenu.includes('Ward Setup'), 'Duplicate Ward Setup item must be removed');
  assert.ok(desktopMenu.includes('bdftOpenMenu()'));
  assert.ok(!desktopMenu.includes('bdftOpenSetup()'), 'BDFT Settings must move out of More menu into BDFT page for admin');
  assert.ok(!desktopMenu.includes('BDFT Settings'), 'BDFT Settings label must not appear on More menu');
  assert.ok(desktopMenu.includes('askLogout()'));
  assert.equal((desktopMenu.match(/class="ws-more-item-btn is-selected"/g) || []).length, 1);
  const groupTitles = [...desktopMenu.matchAll(/<div class="ws-more-group-title">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
  assert.ok(groupTitles.length >= 5, 'Desktop menu must render section group titles');
  for (const gt of groupTitles) {
    assert.ok(!gt.includes('<svg') && !gt.includes('ws-icon'), `Section title must not render an icon: ${gt}`);
  }
  assert.match(html, /\.ws-more-item-btn\s+\.ws-more-item-ico\s*\{[^}]*border-radius:\s*9px/);

  // Portrait More panel does not duplicate Home/Patients since portrait rail handles them
  wideDesktop = false;
  const portraitMenu = navCtx.wsMoreMenuHtml('ward', { desktop: false });
  assert.ok(!portraitMenu.includes("wsSelectMoreItem('home')"));
  assert.ok(!portraitMenu.includes("wsSelectMoreItem('patients')"));
  assert.ok(portraitMenu.includes('Ward Settings'));
  assert.ok(!portraitMenu.includes('bdftOpenSetup()'), 'Portrait More menu must not expose separate BDFT Settings');
  assert.ok(portraitMenu.includes('askLogout()'));
  wideDesktop = true;

  // 4. BDFT and Recent Discharges content mapping fixes
  uiObj.bdftMode = 'setup';
  assert.equal(navCtx.wsRenderMoreContent('bdft'), 'BDFT_VIEW:setup');
  uiObj.bdftMode = 'readonly';
  assert.equal(navCtx.wsRenderMoreContent('bdft'), 'BDFT_VIEW:readonly');

  uiObj.ctab = 'out';
  uiObj.disListOnly = false;
  assert.ok(navCtx.wsMoreItemHeader('census').includes('Discharge'), 'Active discharge uses Discharge header instead of Admit Patient');

  uiObj.ctab = 'out';
  uiObj.disListOnly = true;
  assert.equal(navCtx.wsRenderMoreContent('census'), 'CENSUS_VIEW:out:true', 'Census render must not clobber Recent Discharges state');
  assert.ok(navCtx.wsMoreItemHeader('census').includes('Recent Discharges'));

  // Split PG & Faculty rosters menu & content mapping
  assert.ok(desktopMenu.includes("wsSelectMoreItem('pgrosters')"));
  assert.ok(desktopMenu.includes("wsSelectMoreItem('facultyrosters')"));
  assert.ok(!desktopMenu.includes("wsSelectMoreItem('rosters')"), 'Combined Duty Rosters menu row must be split into PG & Faculty Rosters');
  const mobileMenu = navCtx.wsMoreMobileView();
  assert.ok(mobileMenu.includes('bdftOpenMenu()') && !mobileMenu.includes('bdftOpenSetup()'), 'Mobile More view must open BDFT menu without standalone BDFT settings row');
  assert.ok(mobileMenu.includes("go('pgrosters')") && mobileMenu.includes('PG rosters'));
  assert.ok(mobileMenu.includes("go('facultyrosters')") && mobileMenu.includes('Faculty rosters'));
  assert.equal(navCtx.wsRenderMoreContent('pgrosters'), 'PG_ROSTERS_VIEW');
  assert.equal(navCtx.wsRenderMoreContent('facultyrosters'), 'FACULTY_ROSTERS_VIEW');
  assert.ok(navCtx.wsMoreItemHeader('pgrosters').includes('PG Rosters'));
  assert.ok(navCtx.wsMoreItemHeader('facultyrosters').includes('Faculty Rosters'));

  // Clicking Admit Patient explicitly resets to Admit view
  navCtx.wsSelectMoreItem('census');
  assert.equal(uiObj.ctab, 'in');
  assert.equal(uiObj.disListOnly, false);

  // 5. Active key resolution across routes (single deterministic selection)
  const routeExpectations = [
    [{ page: 'home', id: null }, 'home'],
    [{ page: 'patients', id: null }, 'patients'],
    [{ page: 'snap', id: 'p1' }, 'patients'],
    [{ page: 'record', id: 'p1' }, 'patients'],
    [{ page: 'dsummary', id: 'p1' }, 'patients'],
    [{ page: 'pedit', id: 'p1' }, 'patients'],
    [{ page: 'ward', id: 'beds' }, 'ward'],
    [{ page: 'reports', id: null }, 'reports']
  ];
  for (const [r, expected] of routeExpectations) {
    routeObj.page = r.page;
    routeObj.id = r.id;
    assert.equal(navCtx.wsNavActiveKey(true), expected);
  }
  routeObj.page = 'bdft';
  uiObj.bdftMode = 'readonly';
  assert.equal(navCtx.wsNavActiveKey(true), 'bdft');
  uiObj.bdftMode = 'setup';
  assert.equal(navCtx.wsNavActiveKey(true), 'bdft');
  uiObj.bdftMode = 'menu';
  assert.equal(navCtx.wsNavActiveKey(true), 'bdft');

  // 6. Vertical & landscape tablet shell omits legacy .side-nav and renders persistent .ws-desktop-nav-pane
  assert.equal(navCtx.wardSyncIsDesktopNavWide(), true);
  assert.equal(navCtx.wardSyncIsPatientSplitWide(), true);
  wideDesktop = false; // 768px vertical / portrait tablet still enables persistent desktop nav, without 3-pane patient split
  assert.equal(navCtx.wardSyncIsDesktopNavWide(), true);
  assert.equal(navCtx.wardSyncIsPatientSplitWide(), false);
  wideDesktop = true;

  const deskStyleMatch = html.match(/<style id="ward-sync-desktop-persistent-nav">([\s\S]*?)<\/style>/);
  assert.ok(deskStyleMatch, '#ward-sync-desktop-persistent-nav must exist');
  assert.ok(deskStyleMatch[1].includes('@media (min-width:768px)'));
  assert.ok(deskStyleMatch[1].includes('html.ws-resident-tablet.ws-desktop-nav #app.app > .side-nav'));
  assert.ok(deskStyleMatch[1].includes('display:none!important'));
  assert.ok(deskStyleMatch[1].includes('.ws-desktop-nav-pane'));
  assert.ok(deskStyleMatch[1].includes('.ws-snap-back-bar'));
  assert.ok(html.includes('const sideNavHtml=desktopNav?"":`<aside class="side-nav"'));
});

test('Office Admin roster management redesign: landing page, 5-step wizard, PGT Excel grid, Faculty table, Word export, and resident viewer compatibility', async () => {
  const oaConstMatch = html.match(/const OA=\{[\s\S]*?\};/);
  const oaTemplateSliceMatch = html.match(/function oaStatus\([\s\S]*?function oaDate\([\s\S]*?\n\}/);
  const oaHelpersSliceMatch = html.match(/function oaTemplateContent\(type\)\{[\s\S]*?(?=(?:async )?function oaSaveGroupSet\()/);
  const oaDateSliceMatch = html.match(/function oaFormatDMY\(value\)\{[\s\S]*?(?=function oaRosterForm\(\)\{)/);
  const oaPersistSliceMatch = html.match(/function oaGenerateDates\([\s\S]*?(?=(?:async )?function oaDispatchRosterNotification\()/);
  const oaDocxSliceMatch = html.match(/function oaXml\([\s\S]*?(?=function oaQueueFilter\()/);
  const wardViewerSliceMatch = html.match(/function wardRosterNormalName\([\s\S]*?(?=function wardRostersView\()/);

  assert.ok(oaConstMatch && oaTemplateSliceMatch && oaHelpersSliceMatch && oaDateSliceMatch && oaPersistSliceMatch && oaDocxSliceMatch && wardViewerSliceMatch, 'All Office Admin roster blocks must be extractable');

  const toasts = [];
  let confirmResponse = true;
  let lastRenderCount = 0;
  const elements = new Map();
  const oaCtx = {
    Date, Math, Set, Map, Array, Object, String, Number, Boolean, RegExp, JSON, Error, Intl, Promise, URL, Blob, TextEncoder,
    clearTimeout, setTimeout,
    CAL_ICON: '<svg/>',
    S: { userId: 'res-1', residents: [] },
    configuration: null,
    abbreviations: null,
    user: () => null,
    bdftNormDoctorName: v => String(v || '').replace(/^dr[\.\s]+/i, '').trim().toLowerCase(),
    esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    oaEsc: v => oaCtx.esc(v),
    toast: (msg, kind) => toasts.push({ msg, kind }),
    confirm: () => confirmResponse,
    render: () => { lastRenderCount++; },
    requestAnimationFrame: fn => fn && fn(),
    navigator: { onLine: true, clipboard: null },
    document: {
      activeElement: null,
      body: {},
      getElementById: id => elements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    },
    window: { innerHeight: 900, innerWidth: 1400 },
    wardRosterAnnotationReadAll: () => ({}),
    wardRosterAnnotationValue: () => ({ note: '', color: '' })
  };
  const savedDb = new Map();
  let mockIdSeq = 1;
  oaCtx.oaRpc = async (name, args) => {
    if (name === 'office_admin_save_roster_draft') {
      const id = args.p_roster_id || ('draft-' + (mockIdSeq++));
      const storedContent = JSON.parse(JSON.stringify(args.p_content || {}));
      if (args.p_roster_type === 'pgt_monthly') {
        storedContent.groups = (storedContent.groups || []).map(g => ({
          ...g,
          members: (g.members || []).map(m => {
            const u = users.find(x => x.id === m.residentId) || {};
            return { ...m, name: u.display_name || m.name || '', abbr: u.bdft_short || m.abbr || '' };
          })
        }));
      }
      savedDb.set(id, {
        id,
        roster_type: args.p_roster_type,
        status: 'draft',
        version: savedDb.get(id)?.version || 1,
        period_start: args.p_period_start,
        period_end: args.p_period_end,
        title: args.p_title,
        reference_number: args.p_reference_number ? args.p_reference_number.trim() : null,
        issue_date: args.p_issue_date,
        content: storedContent
      });
      return id;
    }
    if (name === 'office_admin_get_roster') {
      return { ok: true, roster: savedDb.get(args.p_roster_id) || null };
    }
    throw new Error('Unexpected RPC ' + name);
  };
  oaCtx.requestAnimationFrame = fn => fn && fn();
  vm.createContext(oaCtx);
  const oaScript = [
    oaConstMatch[0],
    oaTemplateSliceMatch[0],
    oaHelpersSliceMatch[0],
    oaDateSliceMatch[0],
    oaPersistSliceMatch[0],
    'function oaDispatchRosterNotification(){}',
    oaDocxSliceMatch[0],
    wardViewerSliceMatch[0],
    'Object.assign(this, { OA, oaRosterLifecycleMeta, oaFilterRosters, oaRosterLineage, oaRosterList, oaResetSheetState, oaGenerateDatesForContent, oaSheetAddRowAt, oaSheetRemoveRowsAt, oaSheetAddColumnAt, oaSheetRenameColumnAt, oaSheetRemoveColumnAt, oaSheetCopyRange, oaSheetPasteTsv, oaSheetFillDownRange, oaSheetPushUndo, oaSheetUndoState, oaSheetRedoState, oaSheetBuildAcItems, oaValidateRoster, oaRosterWizardView, oaWizardGoStep, oaSwitchDraftRosterType, oaWizardApplyMonth, oaWizardSetFacultyWeek, oaSyncRosterMeta, oaReadRosterForm, oaPersistCurrentDraft, oaRosterPreviewContent, oaBuildDocxDocumentXml, wardRosterTable, wardRosterMyDuties, wardRosterPersonalIdentity, oaTemplateContent, oaEnsureRosterContent, oaIsAutoRosterTitle, oaAutoSyncDatesIfEmpty, oaDateInput });'
  ].join('\n');
  vm.runInContext(oaScript, oaCtx);

  const users = [
    { id: 'res-1', username: 'drdas', display_name: 'Dr. R. Das', role: 'resident', active: true, bdft_short: 'RD', bdft_batch: '2nd Year' },
    { id: 'res-2', username: 'drsen', display_name: 'Dr. S. Sen', role: 'resident', active: true, bdft_short: 'SS', bdft_batch: '1st Year' },
    { id: 'con-1', username: 'profroy', display_name: 'Dr. Roy', full_name: 'Prof. A. Roy', role: 'consultant', active: true, designation: 'Professor & HOD', phone: '9876543210' },
    { id: 'con-2', username: 'drpaul', display_name: 'Dr. Paul', full_name: 'Dr. B. Paul', role: 'consultant', active: true, designation: 'Assistant Professor', phone: '' }
  ];
  oaCtx.OA.users = users;
  oaCtx.OA.groupSets = [
    { id: 'gs-1', name: 'Standard PGT Groups', groups: [{ name: 'Group A', members: [{ residentId: 'res-1' }] }, { name: 'Group B', members: [{ residentId: 'res-2' }] }] }
  ];

  // 1. Landing page lifecycle, search, period/status filtering, lineage & zero revoke actions
  const today = '2026-12-16';
  const sampleRosters = [
    { id: 'r-pgt-act', roster_type: 'pgt_monthly', title: 'PGT Duty Roster – December 2026', reference_number: 'AMCH/12', period_start: '2026-12-01', period_end: '2026-12-31', status: 'published', is_current: true, version: 2, revision_of: 'r-pgt-v1', updated_at: '2026-12-01T09:00:00Z' },
    { id: 'r-pgt-v1', roster_type: 'pgt_monthly', title: 'PGT Duty Roster – December 2026', reference_number: 'AMCH/11', period_start: '2026-12-01', period_end: '2026-12-31', status: 'published', is_current: false, version: 1, updated_at: '2026-11-30T10:00:00Z' },
    { id: 'r-pgt-draft', roster_type: 'pgt_monthly', title: 'PGT Duty Roster – January 2027 Draft', reference_number: 'AMCH/01', period_start: '2027-01-01', period_end: '2027-01-31', status: 'draft', is_current: false, version: 3, revision_of: 'r-pgt-act', updated_at: '2026-12-16T11:00:00Z' },
    { id: 'r-fac-sch', roster_type: 'faculty_weekly', title: 'Faculty Roster – Next Week', reference_number: 'FAC/52', period_start: '2026-12-21', period_end: '2026-12-27', status: 'published', is_current: false, version: 1, updated_at: '2026-12-15T12:00:00Z' }
  ];
  oaCtx.OA.allRosters = sampleRosters;
  assert.equal(oaCtx.oaRosterLifecycleMeta(sampleRosters[0], today).key, 'active');
  assert.equal(oaCtx.oaRosterLifecycleMeta(sampleRosters[1], today).key, 'archived');
  assert.equal(oaCtx.oaRosterLifecycleMeta(sampleRosters[2], today).key, 'draft');
  assert.equal(oaCtx.oaRosterLifecycleMeta(sampleRosters[3], today).key, 'scheduled');

  const draftOnly = oaCtx.oaFilterRosters(sampleRosters, { status: 'draft' }, today);
  assert.deepEqual(draftOnly.map(r => r.id), ['r-pgt-draft']);
  const decFilter = oaCtx.oaFilterRosters(sampleRosters, { period: '2026-12', search: 'AMCH/12' }, today);
  assert.deepEqual(decFilter.map(r => r.id), ['r-pgt-act']);
  const lineage = oaCtx.oaRosterLineage(sampleRosters, 'r-pgt-act');
  assert.deepEqual(lineage.map(r => r.version), [2, 1], 'Revision history stays scoped to same roster period and never mixes adjacent months');

  const landingHtml = oaCtx.oaRosterList();
  assert.ok(landingHtml.includes('PGT Duty Rosters'));
  assert.ok(landingHtml.includes('Faculty Duty Rosters'));
  assert.ok(landingHtml.includes('Last Modified'));
  assert.ok(landingHtml.includes('Continue editing'));
  assert.ok(landingHtml.includes('Edit revision'));
  assert.ok(landingHtml.includes('History'));
  assert.ok(landingHtml.includes('Rollback'));
  assert.ok(!/oaRevoke|Revoke roster/i.test(landingHtml), 'Landing page must never introduce a revoke action');

  // 2. 5-stage guided workflow, type switching & full-month date generation preserving assignments
  const pgtContent = oaCtx.oaTemplateContent('pgt_monthly');
  pgtContent.groups = [{ name: 'Group A', members: [{ residentId: 'res-1', name: 'Dr. R. Das', abbr: 'RD' }] }, { name: 'Group B', members: [{ residentId: 'res-2', name: 'Dr. S. Sen', abbr: 'SS' }] }];
  oaCtx.OA.editing = { id: null, roster_type: 'pgt_monthly', status: 'draft', version: 1, period_start: '', period_end: '', title: 'PGT Duty Roster', reference_number: 'AMCH/DEC', issue_date: '2026-12-01', content: pgtContent };
  oaCtx.OA.wizardStep = 1;
  oaCtx.oaResetSheetState(pgtContent);

  // Switch new unsaved roster to faculty_weekly and back to pgt_monthly
  oaCtx.oaSwitchDraftRosterType('faculty_weekly');
  assert.equal(oaCtx.OA.editing.roster_type, 'faculty_weekly');
  assert.ok(oaCtx.OA.editing.content.columns.includes('Faculty / VP'));
  oaCtx.oaSwitchDraftRosterType('pgt_monthly');
  assert.equal(oaCtx.OA.editing.roster_type, 'pgt_monthly');
  assert.deepEqual(Array.from(oaCtx.OA.editing.content.columns), ['DATE', 'DAY', 'OPD', 'DTC 10-12', 'ECT', 'SUICIDE 8-2', 'SUICIDE 2-8', '2-10 PM', '10 PM to 8 AM']);

  // Apply December 2026 (31 days) & edit cells
  oaCtx.oaWizardApplyMonth('2026-12');
  assert.equal(oaCtx.OA.editing.period_start, '2026-12-01');
  assert.equal(oaCtx.OA.editing.period_end, '2026-12-31');
  assert.equal(oaCtx.OA.editing.content.rows.length, 31);
  assert.equal(oaCtx.OA.editing.content.rows[0][0], '01-12-26');
  assert.equal(oaCtx.OA.editing.content.rows[30][0], '31-12-26');

  oaCtx.OA.editing.content.rows[0][2] = 'RD';
  oaCtx.OA.editing.content.rows[0][3] = 'Group A';
  // Re-syncing dates preserves existing duty assignments on matching dates
  oaCtx.oaGenerateDatesForContent(oaCtx.OA.editing.content, '2026-12-01', '2026-12-31', { preserveExisting: true });
  assert.equal(oaCtx.OA.editing.content.rows[0][2], 'RD');
  assert.equal(oaCtx.OA.editing.content.rows[0][3], 'Group A');

  // Step navigation preserves data cleanly across all 5 steps & serializes for backend
  for (const step of [1, 2, 3, 4, 5]) {
    oaCtx.oaWizardGoStep(step);
    const view = oaCtx.oaRosterWizardView();
    assert.ok(view.includes(`Step ${step} of 5`));
  }
  oaCtx.OA.editing.content.notes = ['Mutual duty exchange requires prior permission.'];
  oaCtx.OA.editing.content.adminRemarks = 'Approved by office supervisor';
  const payload = oaCtx.oaReadRosterForm(true);
  assert.equal(payload.p_roster_type, 'pgt_monthly');
  assert.equal(payload.p_period_start, '2026-12-01');
  assert.equal(payload.p_content.rows[0][2], 'RD');
  assert.equal(payload.p_content.adminRemarks, 'Approved by office supervisor');

  // 3. PGT spreadsheet operations: Add/Remove/Rename columns & rows, TSV Copy/Paste, Fill-down, Undo/Redo, Autocomplete & Validation
  const c = oaCtx.OA.editing.content;
  const sh = oaCtx.OA._sheet;
  oaCtx.oaSheetPushUndo(sh, c);
  const customColIdx = oaCtx.oaSheetAddColumnAt(c, 'Emergency Call', 9);
  assert.equal(customColIdx, 9);
  assert.equal(c.columns[9], 'Emergency Call');
  assert.equal(c.rows[0].length, 10);

  // Mandatory columns 0 (DATE) and 1 (DAY) must reject rename & removal
  assert.throws(() => oaCtx.oaSheetRenameColumnAt(c, 0, 'Date2'), /cannot be renamed/i);
  assert.throws(() => oaCtx.oaSheetRemoveColumnAt(c, 1), /cannot be removed/i);

  oaCtx.oaSheetRenameColumnAt(c, customColIdx, 'Emergency / ICU');
  assert.equal(c.columns[customColIdx], 'Emergency / ICU');

  // Copy & Multi-cell TSV paste + Fill down + Undo/Redo
  oaCtx.oaSheetPushUndo(sh, c);
  const tsv = 'RD\tSS\nA\tB';
  const pasteRes = oaCtx.oaSheetPasteTsv(c, 1, 2, tsv, null);
  assert.equal(pasteRes.changedCells, 4);
  assert.equal(c.rows[1][2], 'RD');
  assert.equal(c.rows[2][3], 'B');

  oaCtx.oaSheetPushUndo(sh, c);
  const fillCount = oaCtx.oaSheetFillDownRange(c, { minR: 1, maxR: 3, minC: 2, maxC: 2 }, false);
  assert.equal(fillCount, 2); // row 2 col 2 ('A' -> 'RD') and row 3 col 2 ('' -> 'RD')
  assert.equal(c.rows[3][2], 'RD');

  assert.equal(oaCtx.oaSheetUndoState(sh, c), true);
  assert.equal(c.rows[2][2], 'A');
  assert.equal(c.rows[3][2], '');
  assert.equal(oaCtx.oaSheetRedoState(sh, c), true);
  assert.equal(c.rows[3][2], 'RD');

  oaCtx.oaSheetRemoveColumnAt(c, customColIdx);
  assert.equal(c.columns.length, 9);

  const appendedIdx = oaCtx.oaSheetAddRowAt(c, c.rows.length - 1, true);
  assert.equal(appendedIdx, 31);
  assert.equal(c.rows[31][0], '01-01-27'); // auto-prefilled next day!
  oaCtx.oaSheetRemoveRowsAt(c, [31]);
  assert.equal(c.rows.length, 31);

  // Autocomplete resolves multi-token prefixes & codes
  const ac = oaCtx.oaSheetBuildAcItems(c, 'RD + S');
  assert.equal(ac.prefix, 'RD + ');
  assert.ok(ac.items.some(it => it.value === 'SS'));

  // Validation flags duplicate assignment on same date + unknown code (non-blocking)
  c.rows[4][2] = 'RD';
  c.rows[4][4] = 'RD';
  c.rows[5][2] = 'UNKNOWN_XYZ';
  const val = oaCtx.oaValidateRoster(oaCtx.OA.editing, users, today);
  assert.equal(val.errorCount, 0);
  assert.ok(val.issues.some(i => i.row === 4 && i.col === 4 && /also assigned/i.test(i.message)));
  assert.ok(val.issues.some(i => i.row === 5 && i.col === 2 && /does not match/i.test(i.message)));

  // 4. Faculty roster combined Day/Date & Phone under Name in A4 Preview, OOXML Word XML & Resident viewer
  const facContent = oaCtx.oaTemplateContent('faculty_weekly');
  facContent.rows = [['Monday', '21-12-26', 'Prof. A. Roy', 'Dr. B. Paul', 'On call']];
  facContent.facultyAssignments = [
    { row: 0, column: 2, consultantId: 'con-1' },
    { row: 0, column: 3, consultantId: 'con-2' }
  ];
  facContent.facultyContacts = { 'con-1': { fullName: 'Prof. A. Roy', phone: '9876543210', designation: 'Professor & HOD' } };
  facContent.notes = ['Emergency referrals covered 24x7.'];
  const facRoster = { id: 'r-fac-1', roster_type: 'faculty_weekly', status: 'published', is_current: true, period_start: '2026-12-21', period_end: '2026-12-27', title: 'Faculty Roster – Dec W3', reference_number: 'AMCH/FAC/51', issue_date: '2026-12-18', content: facContent };
  oaCtx.OA.editing = facRoster;

  const facPreview = oaCtx.oaRosterPreviewContent(facContent, facRoster);
  assert.ok(facPreview.includes('Day / Date'));
  assert.ok(facPreview.includes('Prof. A. Roy'));
  assert.ok(facPreview.includes('9876543210'));
  assert.ok(facPreview.includes('<b>Notes</b>'), 'Faculty preview uses Notes heading');

  const facDocXml = oaCtx.oaBuildDocxDocumentXml(facRoster, facContent);
  assert.ok(facDocXml.includes('Day / Date'));
  assert.ok(facDocXml.includes('Prof. A. Roy'));
  assert.ok(facDocXml.includes('Ph. 9876543210'));
  assert.ok(facDocXml.includes('w:w="11906" w:h="16838"'), 'Word export uses A4 portrait dimensions');

  const pgtDocXml = oaCtx.oaBuildDocxDocumentXml(oaCtx.OA.editing = { roster_type: 'pgt_monthly', period_start: '2026-12-01', period_end: '2026-12-31', title: 'PGT Dec', reference_number: 'R1', issue_date: '2026-12-01' }, c);
  assert.ok(pgtDocXml.includes('w:trHeight w:val="232"'), '31-day PGT Word export compacts row height to stay on single A4 page');
  c.rows[0][2] = 'Group D';
  const wideOpdXml = oaCtx.oaBuildDocxDocumentXml(oaCtx.OA.editing, c);
  assert.ok(wideOpdXml.includes('w:gridCol w:w="1100"'), 'OPD column expands dynamically so Group A-D fits on one single line without wrapping');
  c.rows[6][5] = 'CP';
  assert.ok(!oaCtx.oaValidateRoster(oaCtx.OA.editing, users, today).issues.some(i => i.row === 6 && i.col === 5), 'Institutional token CP is accepted cleanly');
  assert.ok(pgtDocXml.includes('Group A') && pgtDocXml.includes('Dr. R. Das (RD)'));

  // Resident & consultant wardRosterTable / wardRosterMyDuties compatibility preserved
  const residentFacHtml = oaCtx.wardRosterTable(facRoster);
  assert.ok(residentFacHtml.includes('Day / Date'));
  assert.ok(residentFacHtml.includes('Prof. A. Roy'));
  assert.ok(residentFacHtml.includes('Phone: 9876543210'));

  const publishedPgt = {
    roster_type: 'pgt_monthly',
    content: {
      ...c,
      groups: [
        { name: 'Group A', members: [{ residentId: 'res-1', name: 'Dr. R. Das', abbr: 'RD' }] },
        { name: 'Group B', members: [{ residentId: 'res-2', name: 'Dr. S. Sen', abbr: 'SS' }] }
      ]
    }
  };
  const residentPgtHtml = oaCtx.wardRosterMyDuties(publishedPgt);
  assert.ok(residentPgtHtml.includes('01 Dec') && residentPgtHtml.includes('OPD') && residentPgtHtml.includes('DTC'));

  // 5. Audit regression checks: date/month auto-generation, leap Feb, custom title preservation, legacy Faculty preservation & save round-trip verification
  assert.equal(oaCtx.oaIsAutoRosterTitle('PGT Duty Roster – December 2026'), true);
  assert.equal(oaCtx.oaIsAutoRosterTitle('PGT Duty Roster- NOVEMBER.26'), false);
  assert.equal(oaCtx.oaIsAutoRosterTitle('PGT Duty Roster – Dec First Half'), false);

  // Manual start + end dates trigger automatic row generation on Step 1 -> Step 2
  oaCtx.OA.editing = { id: null, roster_type: 'pgt_monthly', status: 'draft', version: 1, period_start: '2028-02-01', period_end: '2028-02-29', title: 'PGT Duty Roster – Custom Exam Schedule', reference_number: 'AMCH/FEB28', issue_date: '2028-01-25', content: oaCtx.oaTemplateContent('pgt_monthly') };
  oaCtx.OA.editing.content.groups = [{ name: 'Group A', members: [{ residentId: 'res-1' }] }];
  oaCtx.OA.wizardStep = 1;
  oaCtx.oaWizardGoStep(2);
  assert.equal(oaCtx.OA.editing.content.rows.length, 29, 'Leap-year February auto-generates 29 rows on step transition');
  assert.equal(oaCtx.OA.editing.title, 'PGT Duty Roster – Custom Exam Schedule', 'Custom title must not be overwritten during sync');

  // Legacy Faculty roster with missing facultyContacts retains legacy c.faculty phones across oaEnsureRosterContent & preview
  const legacyFac = {
    id: 'legacy-fac', roster_type: 'faculty_weekly', status: 'published', is_current: false,
    period_start: '2026-10-05', period_end: '2026-10-11', title: 'Faculty Roster – Oct W1', reference_number: null, issue_date: '2026-10-03',
    content: {
      institution: 'ASSAM MEDICAL COLLEGE & HOSPITAL, DIBRUGARH', department: 'DEPARTMENT OF PSYCHIATRY', subtitle: 'Faculty Roster',
      columns: ['Day', 'Date', 'Faculty / VP', 'Resident Physician / GDMO'],
      rows: [['Monday', '05-10-26', 'Dr. Retired Consultant', 'Dr. X. Y']],
      faculty: [{ consultantId: 'old-con', fullName: 'Dr. Retired Consultant', phone: '9999900000' }],
      facultyAssignments: [], facultyContacts: {}, notes: ['Legacy note'], groups: []
    }
  };
  oaCtx.OA.editing = legacyFac;
  const legacyNorm = oaCtx.oaEnsureRosterContent();
  assert.equal(legacyNorm.faculty.length, 1, 'Legacy faculty records must not be wiped before rendering/exporting');
  const legacyPrev = oaCtx.oaRosterPreviewContent(legacyNorm, legacyFac);
  assert.ok(legacyPrev.includes('9999900000') && legacyPrev.includes('Day / Date'));

  // Assigned Faculty preview hides duplicate bottom Faculty block
  const modernPrev = oaCtx.oaRosterPreviewContent(facContent, facRoster);
  assert.ok(!modernPrev.includes('oa-faculty-preview'), 'Modern Faculty table with inline phones does not duplicate Faculty list underneath');

  // End-to-end save persistence verification round-trips metadata, server-snapshotted groups, rows, notes & adminRemarks
  const draftToSave = {
    id: null, roster_type: 'pgt_monthly', status: 'draft', version: 1,
    period_start: '2026-12-01', period_end: '2026-12-31',
    title: 'PGT Duty Roster – December 2026 (Audit)', reference_number: 'AMCH/PSY/AUD', issue_date: '2026-11-30',
    content: {
      columns: Array.from(oaCtx.oaTemplateContent('pgt_monthly').columns),
      rows: [['01-12-26', 'Tuesday', 'RD', 'SS', '', '', '', '', '']],
      groups: [{ name: 'Group A', members: [{ residentId: 'res-1' }] }],
      notes: ['Verify evening call log.'],
      adminRemarks: 'Internal audit check'
    }
  };
  oaCtx.OA.editing = draftToSave;
  oaCtx.OA.wizardStep = 3;
  const savedId = await oaCtx.oaPersistCurrentDraft(true);
  assert.ok(savedId);
  assert.equal(oaCtx.OA.editing.id, savedId);
  assert.equal(oaCtx.OA.rosterDirty, false);
  assert.equal(oaCtx.OA.editing.content.groups[0].members[0].abbr, 'RD', 'Server-snapshotted group abbr populates on saved editing state');
  assert.equal(oaCtx.OA.editing.content.adminRemarks, 'Internal audit check');
  assert.equal(oaCtx.OA.editing.content.rows[0][2], 'RD');
});

test('Push auto-registration on new devices and launch permission check', async () => {
  const src = fs.readFileSync(htmlPath, 'utf8');
  const m = src.match(/\/\* PUSH_AUTO_REG_START \*\/([\s\S]*?)\/\* PUSH_AUTO_REG_END \*\//);
  assert.ok(m, 'PUSH_AUTO_REG block must exist in index.html');

  // Extract both pure helpers and runtime push orchestration helpers directly from index.html.
  const runtimeMatch = src.match(/\/\* PUSH_AUTO_REG_END \*\/\n([\s\S]*?)\nfunction notifySettingsHtml\(\)/);
  assert.ok(runtimeMatch, 'Runtime launch push functions must exist in index.html');

  const store = new Map();
  const sessStore = new Map();
  const calls = { requestPermission: 0, subscribe: 0, register: [], prefsSync: 0, toasts: [], renders: 0 };
  let simPerm = 'granted';
  let liveSub = null;

  const mockWindow = {
    Notification: {
      get permission() { return simPerm; },
      async requestPermission() {
        calls.requestPermission++;
        return simPerm;
      }
    },
    PushManager: function PushManager() {}
  };

  const ctx = {
    window: mockWindow,
    Notification: mockWindow.Notification,
    location: { protocol: 'https:' },
    navigator: {
      onLine: true,
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            async getSubscription() { return liveSub; }
          }
        })
      }
    },
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); }
    },
    sessionStorage: {
      getItem(k) { return sessStore.has(k) ? sessStore.get(k) : null; },
      setItem(k, v) { sessStore.set(k, String(v)); },
      removeItem(k) { sessStore.delete(k); }
    },
    S: { userId: 'res-1' },
    sessionTok: 'tok-abc',
    sb: { rpc: async () => ({ data: { ok: true }, error: null }) },
    route: { page: 'home', id: null },
    ui: { sheet: null },
    isIntern: () => false,
    isNurse: () => false,
    isOfficeAdmin: () => false,
    overlayOpen: () => !!(ctx.ui.sheet || ctx.ui.pushPrompt),
    dismissOverlay: () => { ctx.ui.pushPrompt = null; ctx.ui.pushPromptBusy = false; },
    notifyPrefs: () => ({ enabled: false, vapidPublicKey: 'VAPID_KEY_1' }),
    saveNotifyPrefs: (p) => p,
    loadServerNotifyPrefs: async () => { calls.prefsSync++; return {}; },
    Notifications: {
      async subscribe() {
        calls.subscribe++;
        liveSub = {
          endpoint: 'https://push.example/sub/new-1',
          toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p', auth: 'a' } }; }
        };
        return liveSub;
      },
      async registerServerSubscription(sub) {
        calls.register.push({ userId: ctx.S.userId, endpoint: sub.endpoint });
        return { ok: true };
      }
    },
    toast: (msg, kind) => calls.toasts.push({ msg, kind }),
    render: () => { calls.renders++; },
    ico: (n) => `<ico-${n}>`,
    Sync: { note: () => {} },
    ServiceWorkerRegistration: function ServiceWorkerRegistration() {},
    setTimeout,
    clearTimeout,
    console
  };
  vm.createContext(ctx);
  vm.runInContext(
    m[1] + '\n' + runtimeMatch[1] + '\nObject.assign(this, { PUSH_REG_KEY, PUSH_SUB_CACHE_KEY, PUSH_PROMPT_SNOOZE_KEY, PUSH_REG_TTL_MS, readPushRegistrationRecord, writePushRegistrationRecord, pushNeedsServerRegistration, classifyLaunchPushAction, ensurePushOnLaunch, allowLaunchPushNotifications, dismissLaunchPushPrompt, recheckLaunchPushPermission, pushLaunchPromptOverlay, pushBlockedBannerHtml });',
    ctx
  );

  // 1. Fresh new device with permission='granted' but no subscription -> automatically subscribes and registers!
  const res1 = await ctx.ensurePushOnLaunch('boot');
  assert.equal(res1.action, 'auto_registered');
  assert.equal(calls.subscribe, 1);
  assert.deepEqual(calls.register, [{ userId: 'res-1', endpoint: 'https://push.example/sub/new-1' }]);
  assert.equal(calls.requestPermission, 0);

  // 2. Subsequent launch with matching user + endpoint -> zero duplicate server calls!
  const res2 = await ctx.ensurePushOnLaunch('boot');
  assert.equal(res2.action, 'ok');
  assert.equal(calls.subscribe, 1);
  assert.equal(calls.register.length, 1);

  // 3. Another resident signs in on the same device -> automatically re-registers endpoint to res-2!
  ctx.S.userId = 'res-2';
  const res3 = await ctx.ensurePushOnLaunch('login');
  assert.equal(res3.action, 'auto_registered');
  assert.equal(calls.register.length, 2);
  assert.equal(calls.register[1].userId, 'res-2');

  // 4. New device with permission='default' -> asks permission via launch sheet without calling non-gesture requestPermission!
  store.clear();
  sessStore.clear();
  liveSub = null;
  simPerm = 'default';
  const res4 = await ctx.ensurePushOnLaunch('boot');
  assert.equal(res4.action, 'prompt_allow');
  assert.equal(ctx.ui.pushPrompt, 'ask');
  assert.ok(ctx.pushLaunchPromptOverlay().includes('Turn on notifications'));
  assert.equal(calls.requestPermission, 0, 'Must wait for user tap in Allow button before Notification.requestPermission');

  // 5. Clicking Not now snoozes for active session; clearing snooze on next launch re-asks cleanly
  ctx.dismissLaunchPushPrompt();
  assert.equal(ctx.ui.pushPrompt, null);
  assert.equal((await ctx.ensurePushOnLaunch('boot')).action, 'noop');
  sessStore.clear();
  assert.equal((await ctx.ensurePushOnLaunch('boot')).action, 'prompt_allow');

  // 6. Tapping Allow invokes Notification.requestPermission inside gesture, subscribes & registers
  mockWindow.Notification.requestPermission = async () => {
    calls.requestPermission++;
    simPerm = 'granted';
    return 'granted';
  };
  await ctx.allowLaunchPushNotifications();
  assert.equal(calls.requestPermission, 1);
  assert.equal(calls.subscribe, 2);
  assert.equal(calls.register.length, 3);
  assert.equal(ctx.ui.pushPrompt, null);

  // 7. Permission='denied' on launch shows non-blocking banner, and auto-registers once granted in OS Settings
  store.clear();
  sessStore.clear();
  liveSub = null;
  simPerm = 'denied';
  const res7 = await ctx.ensurePushOnLaunch('boot');
  assert.equal(res7.action, 'prompt_blocked');
  assert.equal(ctx.ui.pushBlockedBanner, true);
  assert.ok(ctx.pushBlockedBannerHtml().includes('Notifications are blocked on this device'));

  simPerm = 'granted';
  const res8 = await ctx.ensurePushOnLaunch('resume');
  assert.equal(res8.action, 'auto_registered');
  assert.equal(ctx.ui.pushBlockedBanner, false);

  // 8. Non-clinical roles (intern/nurse/office_admin) are excluded safely
  ctx.isIntern = () => true;
  assert.equal((await ctx.ensurePushOnLaunch('boot')).action, 'noop');
  ctx.isIntern = () => false;

  // 9. Static wiring checks across index.html
  assert.match(src, /ensurePushOnLaunch\("boot"\)/, 'doCloudBoot checks and auto-registers push on launch');
  assert.match(src, /ensurePushOnLaunch\("login"\)/, 'doLogin checks and auto-registers push after sign-in');
  assert.match(src, /ensurePushOnLaunch\("resume"\)/, 'visibilitychange re-checks permission on resume');
  assert.match(src, /ensurePushOnLaunch\("sw"\)/, 'service worker activation triggers push check');
  assert.match(src, /pushLaunchPromptOverlay\(\)/, 'shell renders launch notification permission modal');
  assert.match(src, /pushBlockedBannerHtml\(\)/, 'shell renders blocked notifications banner when denied');
});

test('Discharge cleanup, split PG/Faculty rosters, phone back navigation, and discharge notification summary routing', () => {
  const escSnip = html.match(/const esc=s=>[^\n]+/)?.[0];
  const pageTabSnip = html.match(/const PAGE_TAB=\{[^}]+\};/)?.[0];
  const syncSliceMatch = html.match(/function tabRoot\(tab\)\{[\s\S]*?(?=function flags\(p\)\{)/);
  const rosterViewerMatch = html.match(/let wardPublishedRosters=[\s\S]*?function wardSetRosterView\(mode\)\{[^\n]+\}/);
  const rosterViewsMatch = html.match(/function wardPgtRostersView\(\)\{[\s\S]*?(?=function oaRosterDateLabel\()/);
  const notifMatch = html.match(/const NOTIF_NAV_KEY="ws_notif_nav";[\s\S]*?(?=function notifCaptureLaunch\()/);
  assert.ok(escSnip && pageTabSnip && syncSliceMatch && rosterViewerMatch && rosterViewsMatch && notifMatch, 'Router, roster viewer, and notification helpers must extract cleanly');

  const pushed = [];
  let histIdx = -1;
  const mockHistory = {
    state: null,
    pushState(state, _title, url) {
      pushed.splice(histIdx + 1);
      pushed.push({ state, url });
      histIdx = pushed.length - 1;
      mockHistory.state = state;
    },
    back() {
      if (histIdx > 0) {
        histIdx -= 1;
        const entry = pushed[histIdx];
        mockHistory.state = entry.state;
        ctx.applyNavState(entry.state);
      }
    }
  };

  let curRoute = { page: 'home', id: null };
  let roleMode = 'resident';
  const navCalls = [];
  const ctx = {
    wardPublishedRosters: [],
    wardRostersFromCache: () => [
      { id: 'pg-dec', roster_type: 'pgt_monthly', period_start: '2026-12-01', period_end: '2026-12-13', is_current: false, content: { columns: ['DATE', 'DAY', 'OPD'], rows: [] } },
      { id: 'fac-dec', roster_type: 'faculty_weekly', period_start: '2026-12-14', period_end: '2026-12-20', is_current: true, content: { columns: ['Day', 'Date', 'Faculty / VP'], rows: [] } }
    ],
    wardLoadPublishedRosters: () => {},
    wardRosterTable: (r) => `<div data-table="${r.id}">TABLE:${r.roster_type}</div>`,
    wardRosterMyDuties: (r) => `<div data-mine="${r.id}">MINE:${r.id}</div>`,
    oaRosterDateLabel: (v) => String(v || ''),
    wardCloseRosterAnnotation: () => {},
    history: mockHistory,
    navigator: { onLine: true },
    S: {
      userId: 'res-1',
      patients: [
        { id: 'p-dis', name: 'Discharged Patient', status: 'discharged', dischargedAt: '2026-12-16T09:00:00Z' },
        { id: 'p-adm', name: 'Active Patient', status: 'admitted', admittedAt: '2026-12-15T09:00:00Z' }
      ]
    },
    sessionTok: 'tok-1',
    sessionVerified: true,
    ui: { fields: {}, bdftOpenId: null, bdftEditMode: false },
    nav: { tab: 'home', stack: [] },
    route: curRoute,
    get route() { return curRoute; },
    set route(v) { curRoute = v; },
    isIntern: () => false,
    isOfficeAdmin: () => false,
    isConsultant: () => roleMode === 'consultant',
    patient: (id) => ctx.S.patients.find((p) => p.id === id) || null,
    toast: () => {},
    cloudOn: () => false,
    sb: null,
    go: (page, id, keepTab) => {
      navCalls.push({ page, id: id || null, keepTab: !!keepTab });
      const tab = keepTab ? (ctx.nav.tab || 'home') : (ctx.PAGE_TAB[page] || 'home');
      if (tab !== ctx.nav.tab) { ctx.nav.tab = tab; ctx.nav.stack = []; }
      if (page === ctx.tabRoot(tab) && !id) ctx.nav.stack = [];
      else {
        const top = ctx.nav.stack[ctx.nav.stack.length - 1];
        if (!(top && top.page === page && String(top.id || '') === String(id || ''))) {
          ctx.nav.stack.push({ page, id: id || null });
        }
      }
      ctx.syncRoute();
      mockHistory.pushState({ tab: ctx.nav.tab, stack: ctx.nav.stack.map((x) => ({ page: x.page, id: x.id || null })) }, '', ctx.navHash());
    },
    back: () => {
      if (ctx.nav.stack.length) {
        ctx.nav.stack = ctx.nav.stack.slice(0, -1);
        ctx.syncRoute();
        mockHistory.pushState({ tab: ctx.nav.tab, stack: ctx.nav.stack.map((x) => ({ page: x.page, id: x.id || null })) }, '', ctx.navHash());
      }
    },
    requestAnimationFrame: () => {},
    document: { querySelector: () => null },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    render: () => {},
    setTimeout,
    clearTimeout,
    URLSearchParams
  };
  ctx.sessionStorage = (() => {
    const m = new Map();
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k)
    };
  })();

  vm.createContext(ctx);
  vm.runInContext(
    escSnip + '\n' + pageTabSnip + '\n' + syncSliceMatch[0] + '\n' +
    rosterViewerMatch[0] + '\nfunction wardRosterMonthLabel(r){return "December 2026"}function wardRosterKindLabel(r){return r.roster_type==="faculty_weekly"?"Faculty Duty Roster":"PGT Duty Roster"}function wardRosterBadge(){return ""}\n' +
    rosterViewsMatch[0] + '\n' + notifMatch[0] +
    '\nObject.assign(this, { PAGE_TAB, tabRoot, syncRoute, navHash, applyNavState, wardRosterRouteForKind, wardRosterSyncFromRoute, wardOpenRoster, wardCloseRoster, wardPgtRostersView, wardFacultyRostersView, wardRostersView, notifDest, notifRoleDest, notifQueue, notifFlush });',
    ctx
  );

  // 1. PG Rosters and Faculty Rosters render completely separate pages
  ctx.go('more');
  ctx.go('pgrosters');
  const pgListHtml = ctx.wardPgtRostersView();
  assert.ok(pgListHtml.includes('PG rosters') && pgListHtml.includes('pg-dec'));
  assert.ok(!pgListHtml.includes('fac-dec'), 'PG rosters page must exclude faculty rosters');

  ctx.go('facultyrosters');
  const facListHtml = ctx.wardFacultyRostersView();
  assert.ok(facListHtml.includes('Faculty rosters') && facListHtml.includes('fac-dec'));
  assert.ok(!facListHtml.includes('pg-dec'), 'Faculty rosters page must exclude PG rosters');

  // 2. Opening a roster pushes a route onto history so phone hardware back returns to PG rosters grid, NOT More
  ctx.nav = { tab: 'more', stack: [] };
  pushed.length = 0; histIdx = -1;
  ctx.go('more');
  ctx.go('pgrosters');
  ctx.wardOpenRoster('pg-dec', 'pgrosters');
  assert.equal(ctx.route.page, 'pgrosters');
  assert.equal(ctx.route.id, 'pg-dec');
  assert.ok(ctx.wardPgtRostersView().includes('← PG rosters'));

  // Simulate phone hardware/gesture Back (popstate -> back in mockHistory)
  mockHistory.back();
  assert.equal(ctx.route.page, 'pgrosters', 'Phone back from open PG roster must land on PG rosters grid, not More');
  assert.equal(ctx.route.id, null);
  const afterPhoneBackHtml = ctx.wardPgtRostersView();
  assert.ok(afterPhoneBackHtml.includes('pg-dec') && !afterPhoneBackHtml.includes('← PG rosters'));

  // Second phone back returns cleanly to More
  mockHistory.back();
  assert.equal(ctx.route.page, 'more');

  // On-screen back (wardCloseRoster) also leaves clean history stack
  ctx.go('pgrosters');
  ctx.wardOpenRoster('pg-dec', 'pgrosters');
  ctx.wardCloseRoster();
  assert.equal(ctx.route.page, 'pgrosters');
  assert.equal(ctx.route.id, null);
  mockHistory.back();
  assert.equal(ctx.route.page, 'more', 'After on-screen close, phone back goes directly to More');

  // 3. Tapping a discharge notification opens dsummary for both residents and consultants
  const disPushDest = ctx.notifDest({ type: 'discharge', patient_id: 'p-dis', url: './#/snap/p-dis' });
  assert.equal(disPushDest.page, 'dsummary');
  assert.equal(disPushDest.routeId, 'p-dis');
  roleMode = 'consultant';
  assert.equal(ctx.notifRoleDest(disPushDest).page, 'dsummary', 'Consultants must also land on dsummary');
  navCalls.length = 0;
  ctx.notifQueue({ event_type: 'discharge', patient_id: 'p-dis', url: './#/snap/p-dis' });
  assert.equal(ctx.route.page, 'dsummary');
  assert.equal(ctx.route.id, 'p-dis');

  // Cold roster notification pushes list before detail so phone back lands on PG rosters list
  navCalls.length = 0;
  ctx.notifQueue({ type: 'roster_publish', roster_id: 'pg-dec', roster_type: 'pgt_monthly', url: './#/rosters' });
  assert.deepEqual(navCalls.map((c) => `${c.page}:${c.id || ''}`), ['pgrosters:', 'pgrosters:pg-dec']);

  // 4. Discharge page source removes redundant Patient picker during form & hides Admit patient top context
  assert.match(html, /\$\{\(form\|\|ui\.disDone\)\?"":`<div class="card">[\s\S]*?Select admitted patient/, 'Patient picker card must be hidden during active discharge wizard & post-discharge state');
  assert.match(html, /const hideCompactContext=\["rosters","pgrosters","facultyrosters"\]\.includes\(route\.page\)\|\|\(route\.page==="census"&&ui\.ctab==="out"\)/, 'Discharge compact header omits Admit patient text');

  // 5. Login screen resets wide-screen 220px sidebar offset so sign-in card centers across the viewport
  assert.match(html, /#app\.app:has\(> \.login\),[\s\S]*?#app\.app\.ws-login-screen\{[^}]*width:100%!important;margin:0!important/, 'Login screen resets .app left rail margin on wide screens');
  assert.match(html, /el\.classList\.add\("ws-login-screen"\)/, 'render marks #app with ws-login-screen while signed out');
});

test('BDFT consecutive-bed avoidance rule, inevitable mandatory warnings, and red highlight wiring', () => {
  const escSnip = html.match(/const esc=s=>[^\n]+/)?.[0];
  const bdftRulesMatch = html.match(/\/\* BDFT_RULES_START[\s\S]*?\/\* BDFT_RULES_END \*\//);
  const warningHtmlMatch = html.match(/function bdftBedLegend\(hasConsecutive\)\{[\s\S]*?(?=function getAvatarClass\()/);
  assert.ok(escSnip && bdftRulesMatch && warningHtmlMatch, 'BDFT rule helpers and legend must extract cleanly');

  const bdftCtx = {
    S: { beds: [] },
    Set, Map, Array, Object, String, Number, Boolean, Math
  };
  vm.createContext(bdftCtx);
  vm.runInContext(
    escSnip + '\n' + bdftRulesMatch[0] + '\n' + warningHtmlMatch[0] +
    '\nObject.assign(this, { bdftCanonBed, parseBedCode, bdftAreBedsConsecutive, createsConsecutiveConflict, bdftFindConsecutiveConflictsInList, bdftCollectDistributionConflicts, bdftConsecSummaryText, bdftDistributeBatchOrphans, bdftBedLegend });',
    bdftCtx
  );

  // 1. Consecutive bed identification across prefixes & formats
  assert.equal(bdftCtx.bdftAreBedsConsecutive('M-01', 'M-02'), true);
  assert.equal(bdftCtx.bdftAreBedsConsecutive('M1', 'M-02'), true);
  assert.equal(bdftCtx.bdftAreBedsConsecutive('Iso-26', 'Iso-27'), true);
  assert.equal(bdftCtx.bdftAreBedsConsecutive('MX-01', 'MX-02'), true);
  assert.equal(bdftCtx.bdftAreBedsConsecutive('M-01', 'MX-01'), false, 'Different bay prefixes must not falsely match');
  assert.equal(bdftCtx.bdftAreBedsConsecutive('M-01', 'M-03'), false);

  // 2. MRV constraint ordering avoids false consecutive conflicts under equal load
  const batchMrv = {
    'Dr A': [{ code: 'M-01', originalOwner: 'A' }],
    'Dr B': [{ code: 'F-15', originalOwner: 'B' }],
    'Dr C': [{ code: 'F-17', originalOwner: 'C' }]
  };
  const orphansMrv = [
    { code: 'E-28', originalOwner: 'X' },
    { code: 'M-02', originalOwner: 'X' },
    { code: 'F-16', originalOwner: 'X' }
  ];
  bdftCtx.bdftDistributeBatchOrphans(['Dr A', 'Dr B', 'Dr C'], batchMrv, orphansMrv, { 'Dr A': 'A', 'Dr B': 'B', 'Dr C': 'C' });
  const cMrv = bdftCtx.bdftCollectDistributionConflicts({ tiers: { '2nd Year': batchMrv }, orphans: [] }, { 'Dr A': 'A', 'Dr B': 'B', 'Dr C': 'C' }, ['2nd Year']);
  assert.equal(cMrv.totalPairs, 0, 'MRV must place F-16 on Dr A first so all 3 doctors stay conflict-free at 2 beds each');
  assert.deepEqual(['Dr A', 'Dr B', 'Dr C'].map((d) => batchMrv[d].length), [2, 2, 2]);

  // 3. 1-for-1 redistributed-bed swap preserves equal load while eliminating consecutive conflict
  const batchSwap = {
    'Dr A': [{ code: 'M-01', originalOwner: 'A' }, { code: 'E-28', originalOwner: 'X' }],
    'Dr B': [{ code: 'D-05', originalOwner: 'B' }]
  };
  bdftCtx.bdftDistributeBatchOrphans(['Dr A', 'Dr B'], batchSwap, [{ code: 'D-06', originalOwner: 'Y' }], { 'Dr A': 'A', 'Dr B': 'B' });
  const cSwap = bdftCtx.bdftCollectDistributionConflicts({ tiers: { '2nd Year': batchSwap }, orphans: [] }, { 'Dr A': 'A', 'Dr B': 'B' }, ['2nd Year']);
  assert.equal(cSwap.totalPairs, 0, '1-for-1 redistributed swap must prevent D-05/D-06 on Dr B while keeping 2 beds each');
  assert.equal(batchSwap['Dr A'].length, 2);
  assert.equal(batchSwap['Dr B'].length, 2);

  // 4. Skewed load avoids consecutive assignment rather than forcing onto min-load doctor with conflict
  const batchSkew = {
    'Dr A': [{ code: 'M-01', originalOwner: 'A' }],
    'Dr B': [{ code: 'D-05', originalOwner: 'B' }, { code: 'F-20', originalOwner: 'B' }]
  };
  bdftCtx.bdftDistributeBatchOrphans(['Dr A', 'Dr B'], batchSkew, [{ code: 'M-02', originalOwner: 'C' }], { 'Dr A': 'A', 'Dr B': 'B' });
  const cSkew = bdftCtx.bdftCollectDistributionConflicts({ tiers: { '2nd Year': batchSkew }, orphans: [] }, { 'Dr A': 'A', 'Dr B': 'B' }, ['2nd Year']);
  assert.equal(cSkew.totalPairs, 0, 'When min-load doctor conflicts with M-02, assign M-02 to conflict-free batch doctor instead');

  // 5. Legacy row fire & inline warning banner are removed in favor of grenade explosion popup
  assert.ok(!html.includes('bdft-row-fire') && !html.includes('bdftRowFireHtml'), 'Old row fire animation must be removed');
  assert.ok(!html.includes('Mandatory Consecutive Bed Warning'), 'Old inline warning banner must be removed');
  assert.ok(bdftCtx.bdftBedLegend(true).includes('consecutive-conflict'));

  // 6. Verify red highlight, grenade explosion from conflicted row revealing red glowing Consecutive bed popup (Ignore / Undo)
  assert.match(html, /\.bed-tag\.consecutive-conflict,[\s\S]*?!important/);
  assert.match(html, /\.pill\.consecutive-conflict,[\s\S]*?!important/);
  assert.match(html, /fn:"bdftFinalise"/, 'Finalising with consecutive beds opens mandatory confirmation warning');
  assert.match(html, /fn:"bdftSaveEdits"/, 'Saving edited board with consecutive beds opens mandatory confirmation warning');

  const blastMatch = html.match(/function bdftPlayExplosionSound\(\)\{[\s\S]*?(?=function bdftTransferBed\()/);
  assert.ok(blastMatch, 'bdftPlayExplosionSound, bdftTriggerConsecExplosion, and grenade popup helpers must exist in index.html');
  assert.match(html, /if\(genConflicts\.totalPairs>0\)\{\s*bdftTriggerConsecExplosion\(Array\.from\(genConflicts\.byDoctor\.keys\(\)\), genConflicts\)/);
  assert.match(html, /if\(moveConsec\.conflictSet\.has\(bdftCanonBed\(code\)\)\)[\s\S]*?if\(blastKey\) bdftTriggerConsecExplosion\(\[blastKey\], blastConsec\)/);

  const mockRow = {
    getAttribute: (k) => (k === 'data-year' ? '2nd Year' : k === 'data-doctor' ? 'Dr. Amatya' : ''),
    getBoundingClientRect: () => ({ left: 40, top: 260, width: 300, height: 60 })
  };
  const mockCard = {
    querySelector: () => mockRow,
    querySelectorAll: () => [mockRow]
  };
  let oscCount = 0;
  let noiseCount = 0;
  let renderCalls = 0;
  let heavyArgs = null;
  const fxCtx = vm.createContext({
    Set, Array, Math, String, Object,
    esc: s => String(s ?? ''),
    ui: { bdftConsecPopup: null, bdftWizConsecAck: false, _sheetEnter: false },
    AppState: {
      undoStack: [{ tiers: { '2nd Year': { 'Dr. Amatya': [{ code: 'M-01' }], 'Dr Ravi': [{ code: 'M-02' }] } }, orphans: [] }],
      distribution: { tiers: { '2nd Year': { 'Dr. Amatya': [{ code: 'M-01' }, { code: 'M-02' }], 'Dr Ravi': [] } }, orphans: [] },
      selectedBed: null
    },
    abbreviations: { 'Dr. Amatya': 'AMA', 'Dr Ravi': 'RAV' },
    YEAR_ORDER: ['2nd Year'],
    bdftCanonBed: bdftCtx.bdftCanonBed,
    bdftFindConsecutiveConflictsInList: bdftCtx.bdftFindConsecutiveConflictsInList,
    bdftCollectDistributionConflicts: bdftCtx.bdftCollectDistributionConflicts,
    bdftBedKind: () => 'reassigned',
    bdftRenderInteractiveDistribution: () => {},
    toast: () => {},
    render: () => { renderCalls++; },
    Feedback: {
      heavy: pat => { heavyArgs = pat; },
      vibrate: () => {},
      ctx: () => ({
        currentTime: 0,
        sampleRate: 8000,
        state: 'running',
        destination: {},
        createOscillator: () => { oscCount++; return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: dest => dest, start() {}, stop() {} }; },
        createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: dest => dest }),
        createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
        createBufferSource: () => { noiseCount++; return { buffer: null, connect: dest => dest, start() {}, stop() {} }; },
        createBiquadFilter: () => ({ type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: dest => dest })
      })
    },
    window: { AudioContext: function() {}, innerWidth: 390, innerHeight: 844 },
    document: {
      getElementById: id => (id === 'distribution-card' ? mockCard : null)
    }
  });
  vm.runInContext(blastMatch[0] + '\nObject.assign(this, { bdftPlayExplosionSound, bdftTriggerConsecExplosion, bdftConsecPopupOverlay, bdftConsecPopupIgnore, bdftConsecPopupUndo });', fxCtx);
  fxCtx.bdftTriggerConsecExplosion(['2nd Year\x1fDr. Amatya']);
  assert.ok(oscCount >= 5 && noiseCount === 1, 'Consecutive bed triggers explosion audio');
  assert.deepEqual(Array.from(heavyArgs), [130, 35, 280, 45, 190, 35, 110], 'Consecutive bed warning triggers heavy haptic explosion pattern');
  assert.equal(renderCalls, 1);
  assert.equal(fxCtx.ui.bdftConsecPopup?.bx, 190);
  assert.equal(fxCtx.ui.bdftConsecPopup?.by, 290);

  // Verify Feedback.heavy protects heavy haptic window from tap cancellation & triggers iOS switch fallback
  const fbMatch = html.match(/const Feedback=\{[\s\S]*?\n\};/);
  assert.ok(fbMatch, 'Feedback object must exist');
  const vibrated = [];
  let iosClicks = 0;
  const fbCtx = vm.createContext({
    Date, Math,
    document: {
      body: { appendChild: () => {} },
      createElement: () => ({ setAttribute: () => {}, appendChild: () => {}, click: () => { iosClicks++; }, style: {} })
    },
    window: {},
    navigator: { vibrate: p => vibrated.push(p) },
    feedbackPrefs: () => ({ haptic: true, sound: false }),
    setTimeout: () => 0,
    clearTimeout: () => {}
  });
  vm.runInContext(fbMatch[0] + '\nthis.Feedback = Feedback;', fbCtx);
  fbCtx.Feedback.heavy([130, 35, 280, 45, 190, 35, 110]);
  fbCtx.Feedback.tap({ classList: { contains: () => false } });
  assert.equal(vibrated.length, 1, 'Gentle tap must not cancel active heavy explosion haptic');
  fbCtx.navigator.vibrate = null;
  fbCtx.Feedback.heavy();
  assert.equal(iosClicks, 1, 'iOS Safari fallback triggers hidden Taptic switch click when navigator.vibrate is absent');

  const popHtml = fxCtx.bdftConsecPopupOverlay();
  assert.ok(popHtml.includes('bdft-grenade-sheet') && popHtml.includes('bdft-explosion-canvas') && popHtml.includes('bdft-consec-popup-box'));
  assert.ok(!popHtml.includes('data-burst-id='), 'Canvas must not pre-set data-burst-id so bdftAfterRender triggers bdftStartGrenadeCanvas');
  assert.ok(popHtml.includes('Consecutive bed'));
  assert.ok(popHtml.includes('circle cx="9.2" cy="10.2"') && popHtml.includes('M10 17.8v2.7'), 'Popup badge renders skull icon');
  assert.ok(popHtml.includes('Dr. Amatya</b>, 2nd Year:'));
  assert.ok(popHtml.includes('M-01 &amp; M-02') || popHtml.includes('M-01 & M-02'));
  assert.ok(popHtml.indexOf('>Ignore<') < popHtml.indexOf('>Undo<'), 'Ignore must appear on the left and Undo on the right');
  assert.match(html, /\.sheet\.mid\.bdft-grenade-sheet \.box\.bdft-consec-popup-box,[\s\S]*?#app\.app:not\(\.__ws_never\) \.sheet\.mid\.bdft-grenade-sheet \.box\.bdft-consec-popup-box\{[\s\S]*?background:transparent!important;[\s\S]*?animation:bdftGrenadeCardReveal[\s\S]*?1\.05s/, 'Popup card must beat Minimal theme box override, stay transparent, and reveal after >1s');

  // Exercise realistic canvas explosion & 1s+ shrapnel animation frames
  const rafQueue = [];
  const gradMock = { addColorStop() {} };
  const ctx2d = {
    setTransform() {}, clearRect() {}, save() {}, restore() {},
    translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, arc() {}, fill() {}, stroke() {},
    moveTo() {}, lineTo() {}, fillRect() {},
    createRadialGradient: () => gradMock
  };
  const mockCanvas = {
    width: 0, height: 0, dataset: {},
    getContext: () => ctx2d
  };
  const cvsCtx = vm.createContext({
    Math, Array, Set, String, Object, Number,
    requestAnimationFrame: fn => { rafQueue.push(fn); return rafQueue.length; },
    window: { innerWidth: 390, innerHeight: 844, devicePixelRatio: 2, matchMedia: () => ({ matches: false }) },
    document: { getElementById: () => mockCard },
    ui: { bdftConsecPopup: fxCtx.ui.bdftConsecPopup }
  });
  vm.runInContext(blastMatch[0] + '\nthis.bdftStartGrenadeCanvas = bdftStartGrenadeCanvas;', cvsCtx);
  cvsCtx.bdftStartGrenadeCanvas(mockCanvas, 190, 290);
  // Step through grenade toss (80ms) -> detonation (250ms) -> flying fragments past 1s (1150ms)
  rafQueue.shift()(1000);
  rafQueue.shift()(1080);
  rafQueue.shift()(1250);
  rafQueue.shift()(2150);
  assert.ok(rafQueue.length >= 1, 'Fragments and cinders keep animating smoothly past 1 second');

  // Undo restores previous board cleanly and closes popup
  fxCtx.bdftConsecPopupUndo();
  assert.equal(fxCtx.ui.bdftConsecPopup, null);
  assert.equal(fxCtx.AppState.distribution.tiers['2nd Year']['Dr. Amatya'].length, 1);

  // Ignore dismisses popup while marking acknowledgement
  fxCtx.bdftTriggerConsecExplosion(['2nd Year\x1fDr. Amatya'], { items: [{ doctor: 'Dr. Amatya', year: '2nd Year', pairsText: ['M-01 & M-02'] }] });
  assert.ok(fxCtx.ui.bdftConsecPopup);
  fxCtx.bdftConsecPopupIgnore();
  assert.equal(fxCtx.ui.bdftConsecPopup, null);
  assert.equal(fxCtx.ui.bdftWizConsecAck, true);
});

test('Minimal theme contrast & portal styling rules remain intact in light and dark modes', () => {
  const minMatch = html.match(/<style id="ward-sync-minimal-theme-v1">([\s\S]*?)<\/style>\s*<\/body>/);
  assert.ok(minMatch, 'Minimal theme stylesheet must exist before </body>');
  const minCss = minMatch[1];

  // Base rules avoid broken --card fallback and preserve contrast on hover/active helper items
  assert.doesNotMatch(html, /\.dect-b\{[^}]*var\(--card\b/, '.dect-b must not fall back to undefined --card in white');
  assert.match(html, /\.dect-b\{[^}]*var\(--panel2,[^}]*var\(--ink,inherit\)/, '.dect-b uses surface token & --ink text');
  assert.match(html, /button\.dx-opt:hover,button\.dx-opt:active,button\.dx-opt\.active\{[^}]*background:var\(--pill-full\);color:var\(--pill-full-ink\)/);
  assert.match(html, /\.dx-opt-name\{[^}]*color:inherit/);
  assert.match(html, /button\.dx-opt:hover \.dx-opt-code,button\.dx-opt:active \.dx-opt-code,button\.dx-opt\.active \.dx-opt-code\{background:var\(--pill-full-ink\);color:var\(--pill-full\)/);
  assert.match(html, /button\.dx-opt:hover \.med-opt-doses,button\.dx-opt:active \.med-opt-doses,button\.dx-opt\.active \.med-opt-doses\{color:var\(--pill-full-ink\)/);
  assert.match(html, /\.hosp-autofill-v\{[^}]*color:var\(--pill-full-ink\)/);
  assert.match(html, /\.freq-custom-toggle\.on\{[^}]*color:var\(--acc-nav-ink,var\(--ink\)\)/);

  // Minimal theme covers stepper buttons, autocomplete dropdowns, autofill banner, frequency toggles, and portals
  for (const snippet of [
    '--surface-2:var(--panel2)',
    '.sheet .btn:not(.ghost)',
    '.mse-layer .btn:not(.ghost)',
    '.rdel-layer .btn:not(.ghost)',
    '.mse-layer .chip.mse-c.hi.on',
    '.freq-custom-toggle.on',
    '.dect-b',
    'button.dx-opt:hover',
    '.hosp-autofill-v',
    '.status-chip.live',
    '.undo-toast .undo-btn',
    '.dis-step-btn.done .dis-step-num',
    '.r146-chip.r146-opinion',
    '.ws-faculty-team-mobile .ws-team-face:not(img)'
  ]) {
    assert.ok(minCss.includes(snippet), `Minimal CSS must cover ${snippet}`);
  }
  assert.ok(!/border-radius|--radius|--ws-radius|--ws-nav-[a-z-]*radius/.test(minCss), 'Minimal CSS must inherit Classic corner radii across all elements');
});

test('BDFT More entry opens 2 options for residents, 3 options for admins (with in-page BDFT settings), and keeps evening-duty home reminder', () => {
  const navBlockMatch = html.match(/function wardSyncIsDesktopNavWide\(\)\{[\s\S]*?function wsMoreMobileView\(\)\{[\s\S]*?\n\}/);
  assert.ok(navBlockMatch, 'More nav helpers must exist in index.html');
  const iconPackMatch = html.match(/const WS_ICON_PATHS=\{[\s\S]*?function navIco\(name\)\{[^\n]+\}/);
  assert.ok(iconPackMatch, 'Icon helpers must exist in index.html');
  const bdftEntryMatch = html.match(/function canAccessBdft\(\)\{[\s\S]*?function bdftOpenReadOnly\(\)\{[\s\S]*?\n\}/);
  assert.ok(bdftEntryMatch, 'BDFT entry helpers must exist in index.html');
  const bdftViewMatch = html.match(/function bdftView\(\)\{[\s\S]*?function bdftMountMenu\(root\)\{[\s\S]*?\n\}/);
  assert.ok(bdftViewMatch, 'BDFT view and menu mount must exist in index.html');

  const rootEl = { innerHTML: '' };
  let roleState = { admin: false, write: true, intern: false, consultant: false, evening: false };
  const routeObj = { page: 'more', id: null };
  const uiObj = { ctab: 'in', disListOnly: false, setupTab: 'theme', bdftMode: 'readonly', bdftEditMode: false };
  const calls = [];

  const ctx = vm.createContext({
    Object, Array, Set, String, Boolean, Date, Promise, encodeURIComponent,
    BACK_ICON: '<svg/>',
    S: { userId: 'u1', unit: { name: 'Psychiatry Ward' } },
    ui: uiObj,
    route: routeObj,
    nav: { tab: 'more', stack: [] },
    AppState: { selectedOccupiedBeds: [], distribution: null },
    document: {
      activeElement: null,
      querySelector: () => null,
      getElementById: id => (id === 'bdft-root' ? rootEl : null)
    },
    window: { matchMedia: () => ({ matches: true }) },
    history: { pushState() {}, replaceState() {} },
    esc: s => String(s == null ? '' : s),
    hasResidentPermission: () => !roleState.intern && !roleState.consultant,
    canAdmin: () => roleState.admin,
    canWrite: () => roleState.write,
    isIntern: () => roleState.intern,
    isConsultant: () => roleState.consultant,
    canBroadcast: () => true,
    isEveningDuty: () => roleState.evening,
    sb: null,
    sessionTok: null,
    bdftInit: () => {},
    bdftLoadFromSupabase: async () => ({ ok: true }),
    bdftGetActiveDistribution: () => null,
    bdftIsCurrent: () => false,
    bdftDayOffset: () => null,
    bdftDateLabel: s => String(s || ''),
    bdftMountReadOnly: el => { el.innerHTML = '<div data-mounted="readonly"></div>'; },
    bdftMountSetup: el => { el.innerHTML = '<div data-mounted="setup"></div>'; },
    bdftMountGenerate: el => { el.innerHTML = '<div data-mounted="generate"></div>'; },
    occupied: () => [{ no: 'M-01' }],
    go: (page, id) => { routeObj.page = page; routeObj.id = id || null; calls.push(['go', page]); },
    render: () => { calls.push(['render', uiObj.bdftMode]); },
    back: () => {},
    desktopNav: false,
    homeView: () => 'HOME',
    patientsView: () => 'PATIENTS',
    wardView: () => 'WARD',
    usersView: () => 'USERS',
    fixedBedsAdminView: () => 'FIXEDBEDS',
    setupView: () => 'SETUP',
    aboutView: () => 'ABOUT',
    connectionView: () => 'CONNECTION',
    profileView: () => 'PROFILE',
    pgtsView: () => 'PGTS',
    wardRostersView: () => 'ROSTERS',
    wardPgtRostersView: () => 'PG_ROSTERS',
    wardFacultyRostersView: () => 'FACULTY_ROSTERS',
    censusView: () => 'CENSUS',
    observeView: () => 'OBSERVE',
    ectView: () => 'ECT',
    myOrdersView: () => 'MYORDERS',
    handoverView: () => 'HANDOVER',
    tasksView: () => 'TASKS',
    activityView: () => 'ACTIVITY',
    broadcastView: () => 'BROADCAST'
  });

  vm.runInContext(
    iconPackMatch[0] + '\n' + navBlockMatch[0] + '\n' + bdftEntryMatch[0] + '\n' + bdftViewMatch[0] +
    '\nObject.assign(this, { wsMoreMenuHtml, wsMoreMobileView, wsNavActiveKey, wsSelectMoreItem, bdftOpenMenu, bdftOpenReadOnly, bdftOpenGenerate, bdftOpenSetup, bdftSwitchMode, bdftView, bdftMount, bdftMountMenu });',
    ctx
  );

  // 1. Regular & Evening Duty Resident: More page has single BDFT item, no BDFT settings
  roleState = { admin: false, write: true, intern: false, consultant: false, evening: true };
  for (const menuHtml of [ctx.wsMoreMobileView(), ctx.wsMoreMenuHtml('home', { desktop: true }), ctx.wsMoreMenuHtml('ward', { desktop: false })]) {
    assert.ok(menuHtml.includes('bdftOpenMenu()'), 'More menu must route BDFT item via bdftOpenMenu()');
    assert.ok(!menuHtml.includes('bdftOpenSetup()'), 'More menu must not expose separate BDFT Settings item');
    assert.ok(!/BDFT settings/i.test(menuHtml), 'BDFT settings label must be removed from More menu');
  }

  ctx.wsSelectMoreItem('bdft');
  assert.equal(routeObj.page, 'bdft');
  assert.equal(uiObj.bdftMode, 'menu');
  const resViewHtml = ctx.bdftView();
  ctx.bdftMount();
  const resOpts = [...rootEl.innerHTML.matchAll(/data-bdft-opt="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(resOpts, ['readonly', 'generate'], 'Resident BDFT menu must present exactly 2 options: See BDFT & Make BDFT');
  assert.ok(rootEl.innerHTML.includes('See BDFT') && rootEl.innerHTML.includes('Make BDFT'));
  assert.ok(!rootEl.innerHTML.includes('BDFT Settings'));
  assert.ok(!resViewHtml.includes('bdftSwitchMode(\'setup\')'));

  // Inside BDFT sub-pages for Resident: top navigation bar is removed (options stay on parent page)
  ctx.bdftOpenReadOnly();
  const resReadView = ctx.bdftView();
  assert.ok(!resReadView.includes('bdft-mode-bar') && !resReadView.includes("bdftSwitchMode("), 'Top navigation bar must be removed inside BDFT view');

  // Non-admin cannot open setup directly
  ctx.bdftOpenSetup();
  assert.equal(uiObj.bdftMode, 'menu');

  // 2. Admin: More page has single BDFT item (no BDFT settings row), and inside BDFT presents 3 options including BDFT Settings
  roleState = { admin: true, write: true, intern: false, consultant: false, evening: false };
  for (const menuHtml of [ctx.wsMoreMobileView(), ctx.wsMoreMenuHtml('home', { desktop: true })]) {
    assert.ok(menuHtml.includes('bdftOpenMenu()'));
    assert.ok(!menuHtml.includes('bdftOpenSetup()'), 'Standalone BDFT Settings row must move off More page for admin too');
    assert.ok(!/BDFT settings/i.test(menuHtml));
  }

  ctx.bdftOpenMenu();
  assert.equal(uiObj.bdftMode, 'menu');
  ctx.bdftMount();
  const adminOpts = [...rootEl.innerHTML.matchAll(/data-bdft-opt="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(adminOpts, ['readonly', 'generate', 'setup'], 'Admin BDFT menu must present 3 options: See BDFT, Make BDFT & BDFT Settings');
  assert.ok(rootEl.innerHTML.includes('BDFT Settings'));

  ctx.bdftOpenSetup();
  assert.equal(uiObj.bdftMode, 'setup');
  assert.equal(ctx.wsNavActiveKey(true), 'bdft');
  const adminSetupView = ctx.bdftView();
  assert.ok(!adminSetupView.includes('bdft-mode-bar') && !adminSetupView.includes("bdftSwitchMode("), 'Admin sub-views omit top bar since 3 options are on parent page');
  ctx.bdftMount();
  assert.ok(rootEl.innerHTML.includes('data-mounted="setup"'));

  // 3. Consultant remains read-only
  roleState = { admin: false, write: false, intern: false, consultant: true, evening: false };
  ctx.bdftOpenMenu();
  assert.equal(uiObj.bdftMode, 'readonly');
  const consReadView = ctx.bdftView();
  assert.ok(!consReadView.includes("bdftSwitchMode('generate')") && !consReadView.includes("bdftSwitchMode('setup')"));

  // 4. Evening duty Home page Make BDFT reminder remains intact in both mobile and tablet Home views
  assert.match(html, /const showBdftPrompt=\(canWrite\(\)&&!isIntern\(\)&&!isConsultant\(\)&&isEveningDuty\(\)&&!hasTomorrowBdft\)/);
  assert.match(html, /Prepare tomorrow’s bed distribution[\s\S]{0,180}bdftOpenGenerate\(\)/);
  assert.match(html, /class="ws-prepare-bdft-link" onclick="bdftOpenGenerate\(\)"/);
});

test('Nurse medication action popover uses Temporarily withdraw, compact anchored positioning, and nurse theme', () => {
  const snips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/function r146Q\([^\n]+\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseMedPopIco\(k\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseCaptureRect\(el\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nursePlacePopover\([^\n]+\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nursePlaceMedMenu\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function r146MedMenu\(oid,triggerEl\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function holdMed\(id\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'Nurse med popover helpers must be extractable from index.html');

  let nurseFlag = true;
  let rendered = 0;
  let popBoxStyle = {};
  let popBox = {
    offsetWidth: 264,
    offsetHeight: 184,
    style: popBoxStyle,
  };
  let sheetNode = {
    classList: { contains: (c) => c === 'nurse-med-popover' },
    querySelector: (sel) => (sel === '.nurse-med-pop-box' ? popBox : null),
  };
  let triggerRect = { left: 310, top: 240, right: 356, bottom: 274, width: 46, height: 34 };
  const testCtx = {
    Math,
    String,
    Object,
    S: {
      orders: [
        { id: 'o-act', drug: 'Inj. Thiamine', dose: '100mg', route: 'IM', freq: 'BD', status: 'active', stop: null },
        { id: 'o-held', drug: 'Tab. Lorazepam', dose: '2mg', route: 'PO', freq: 'HS', status: 'held', stop: null },
      ],
    },
    ui: {},
    isNurse: () => nurseFlag,
    canWriteMeds: () => true,
    needMedWrite: () => true,
    freqShort: (f) => f,
    render: () => { rendered++; },
    window: { innerWidth: 390, innerHeight: 844 },
    document: {
      documentElement: { clientWidth: 390, clientHeight: 844 },
      getElementById: (id) => (id === 'r146MedSheet' ? sheetNode : null),
      querySelectorAll: () => [],
    },
  };
  vm.createContext(testCtx);
  vm.runInContext(snips.join('\n'), testCtx);

  const mockTrigger = {
    closest: () => mockTrigger,
    getBoundingClientRect: () => triggerRect,
  };

  // 1. Nurse active med: compact popover + Temporarily withdraw (no Pause)
  testCtx.r146MedMenu('o-act', mockTrigger);
  assert.equal(rendered, 1);
  assert.ok(testCtx.ui.sheet.includes('nurse-med-popover'));
  assert.ok(testCtx.ui.sheet.includes('nurse-med-pop-box'));
  assert.ok(testCtx.ui.sheet.includes('Temporarily withdraw'));
  assert.ok(!testCtx.ui.sheet.includes('>Pause<'));
  assert.ok(testCtx.ui.sheet.includes('>Edit<'));
  assert.ok(testCtx.ui.sheet.includes('>Stop<'));
  assert.equal(testCtx.ui.nuMedAnchor.oid, 'o-act');

  // 2. Positioning places popover aligned below trigger when room below, and flips above near bottom
  testCtx.nursePlaceMedMenu();
  assert.equal(popBoxStyle.left, '92px'); // 356 - 264
  assert.equal(popBoxStyle.top, '280px'); // 274 + 6
  assert.match(popBoxStyle.transformOrigin, /^\d+px 0px$/);

  triggerRect = { left: 310, top: 730, right: 356, bottom: 764, width: 46, height: 34 };
  testCtx.r146MedMenu('o-act', mockTrigger);
  testCtx.nursePlaceMedMenu();
  assert.equal(popBoxStyle.top, '540px'); // 730 - 184 - 6
  assert.match(popBoxStyle.transformOrigin, /^\d+px 184px$/);

  // 3. Narrow viewport clamping
  testCtx.window.innerWidth = 300;
  testCtx.document.documentElement.clientWidth = 300;
  popBox.offsetWidth = 264;
  triggerRect = { left: 10, top: 120, right: 56, bottom: 154, width: 46, height: 34 };
  testCtx.r146MedMenu('o-act', mockTrigger);
  testCtx.nursePlaceMedMenu();
  assert.equal(popBoxStyle.left, '12px');

  // 4. Held order in nurse role shows Temporarily withdrawn + Resume
  testCtx.r146MedMenu('o-held', mockTrigger);
  assert.ok(testCtx.ui.sheet.includes('Temporarily withdrawn'));
  assert.ok(testCtx.ui.sheet.includes('>Resume<'));

  // 5. holdMed confirm copy in nurse vs non-nurse role
  testCtx.holdMed('o-act');
  assert.equal(testCtx.ui.confirm.title, 'Temporarily withdraw medication');
  assert.equal(testCtx.ui.confirm.ok, 'Temporarily withdraw');

  nurseFlag = false;
  testCtx.r146MedMenu('o-act', mockTrigger);
  assert.ok(!testCtx.ui.sheet.includes('nurse-med-popover'));
  assert.ok(testCtx.ui.sheet.includes('>Pause<'));
  testCtx.holdMed('o-act');
  assert.equal(testCtx.ui.confirm.title, 'Pause medication');
  assert.equal(testCtx.ui.confirm.ok, 'Pause');

  // 6. Nurse MAR & SOS trigger buttons pass `this` and `data-med-more`, and r151After invokes nursePlaceMedMenu
  assert.match(html, /data-med-more="\$\{esc\(o\.id\)\}" aria-label="Manage \$\{esc\(o\.drug\)\}" onclick="r146MedMenu\('\$\{o\.id\}',this\)"/);
  assert.match(html, /function r151After\(\)[\s\S]{0,200}nursePlaceMedMenu\(\)/);
  assert.match(html, /html\.ws-nurse \.sheet\.nurse-med-popover \.box\.nurse-med-pop-box/);
});

test('Nurse round rows show Given and Not given, and Not given opens anchored reason-selection popup', () => {
  const snips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/const NURSE_EXCEPT_REASONS=[^\n]+/)?.[0],
    html.match(/const NURSE_EXCEPT_REASON_STATUS=[^\n]+/)?.[0],
    html.match(/function nurseCaptureRect\(el\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nursePlacePopover\([^\n]+\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nursePlaceExceptMenu\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseOpenExcept\(pid,oid,slotKey,triggerEl\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'Nurse exception popup helpers must be extractable from index.html');

  let curStatus = 'pending';
  let curRemarks = '';
  let exBoxStyle = {};
  const exBox = { offsetWidth: 296, offsetHeight: 248, style: exBoxStyle };
  const exSheet = {
    classList: { contains: (c) => c === 'nurse-med-popover' || c === 'nurse-ex-popover' },
    querySelector: (sel) => (sel === '.nurse-ex-pop-box' ? exBox : null),
  };
  const testCtx = {
    Math,
    String,
    Object,
    Date,
    NURSE_SLOT_META: { am: { label: 'Morning', shortLabel: 'AM' } },
    S: {
      patients: [{ id: 'p1', name: 'Ranjay Sundi', status: 'admitted' }],
      orders: [{ id: 'o1', pid: 'p1', drug: 'Inj thiamine', dose: '1amp', route: 'IM', freq: 'BD' }],
      doses: [],
    },
    ui: {},
    patient: (pid) => testCtx.S.patients.find((p) => p.id === pid),
    bedNoOf: () => 'D-01',
    needMedWrite: () => true,
    nurseIstDay: () => '2026-12-24',
    r17Ops: () => [],
    nurseFindSlotDose: () => ({ status: curStatus, dose: curStatus === 'pending' ? null : { remarks: curRemarks } }),
    render: () => {},
    window: { innerWidth: 390, innerHeight: 844 },
    document: {
      documentElement: { clientWidth: 390, clientHeight: 844 },
      getElementById: (id) => (id === 'nurseExSheet' ? exSheet : null),
      querySelectorAll: () => [],
    },
  };
  vm.createContext(testCtx);
  vm.runInContext(snips.join('\n'), testCtx);

  const mockTrigger = {
    closest: () => mockTrigger,
    getBoundingClientRect: () => ({ left: 268, top: 340, right: 356, bottom: 376, width: 88, height: 36 }),
  };

  // 1. Pending slot opens anchored Not given reason selector popup
  testCtx.nurseOpenExcept('p1', 'o1', 'am', mockTrigger);
  assert.ok(testCtx.ui.sheet.includes('nurse-ex-popover'));
  assert.ok(testCtx.ui.sheet.includes('Not given'));
  assert.ok(testCtx.ui.sheet.includes('SELECT REASON'));
  assert.ok(testCtx.ui.sheet.includes('NPO / Pre-ECT'));
  assert.ok(testCtx.ui.sheet.includes("nurseQuickException('p1','o1','am','refused','Refused by patient')"));
  assert.ok(testCtx.ui.sheet.includes("nurseQuickException('p1','o1','am','missed','Asleep')"));
  assert.ok(testCtx.ui.sheet.includes('Other reason'));
  assert.equal(testCtx.ui.nuExAnchor.key, 'p1|o1|am');

  testCtx.nursePlaceExceptMenu();
  assert.equal(exBoxStyle.left, '60px'); // 356 - 296
  assert.equal(exBoxStyle.top, '382px'); // 376 + 6

  // 2. Already-recorded slot in MAR chart opens compact trigger-anchored status popover (no reasons/remarks)
  curStatus = 'refused';
  curRemarks = 'Refused by patient';
  testCtx.nurseOpenExcept('p1', 'o1', 'am', mockTrigger);
  assert.equal(testCtx.ui.nuExAnchor.key, 'p1|o1|am');
  assert.ok(testCtx.ui.sheet.includes('nurse-ex-edit-popover'));
  assert.ok(testCtx.ui.sheet.includes('nurse-ex-status-grid'));
  assert.ok(testCtx.ui.sheet.includes("nurseQuickException('p1','o1','am','given','')"));
  assert.ok(testCtx.ui.sheet.includes("nurseQuickException('p1','o1','am','held','')"));
  assert.ok(testCtx.ui.sheet.includes('Reset back to Due'));
  assert.ok(!testCtx.ui.sheet.includes('REASON / REMARKS'));
  assert.ok(!testCtx.ui.sheet.includes('Remarks (optional)'));
  assert.ok(!testCtx.ui.sheet.includes('nuExRem'));
  assert.ok(!testCtx.ui.sheet.includes('Save dose status'));

  // 3. Round card HTML uses Give and Not given, and MAR cells pass `this` + data-med-except for anchoring
  assert.match(html, /class="btn sm nurse-give-btn" onclick="nurseTapGive\('\$\{p\.id\}','\$\{o\.id\}','\$\{it\.slot\}',false\)">Give<\/button><button type="button" class="btn ghost sm nurse-more-btn" data-med-except="\$\{esc\(p\.id\)\}\|\$\{esc\(o\.id\)\}\|\$\{esc\(it\.slot\)\}"[^>]*>Not given<\/button>/);
  assert.match(html, /data-med-except="\$\{esc\(pid\)\}\|\$\{esc\(o\.id\)\}\|\$\{esc\(slotKey\)\}"[^>]*onclick="nurseOpenExcept\('\$\{pid\}','\$\{o\.id\}','\$\{slotKey\}',this\)"/);
  assert.match(html, /function r151After\(\)[\s\S]{0,220}nursePlaceExceptMenu\(\)/);
});

test('Nurse round card arranges SOS medications in a dedicated structured section without trailing dash placeholders', () => {
  const snips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/function nurseSosDoseText\(o\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseRoundCardHtml\(entry,slot,showDone\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'nurseRoundCardHtml and nurseSosDoseText must be extractable from index.html');

  const testCtx = {
    esc: null,
    NURSE_SLOT_META: { am: { label: 'Morning', shortLabel: 'AM' } },
    NURSE_STATUS_META: { pending: { lbl: 'Due', short: 'Due', cls: 'pending' }, given: { lbl: 'Given', short: '✓', cls: 'given' } },
    prnStats: () => ({ last: null, today: 0 }),
    prnLabel: () => 'SOS',
    nurseOralNpoCheck: () => false,
    nursePatientHeaderHtml: () => '<div>Head</div>',
    nurseSafetyChipsHtml: () => '',
    nurseFormatSlotQty: () => '',
    freqShort: (f) => f,
    freqCustomOf: () => '',
    rel: () => '1h ago',
    stamp: () => '10:00',
  };
  vm.createContext(testCtx);
  vm.runInContext(snips.join('\n'), testCtx);

  const card = testCtx.nurseRoundCardHtml({
    p: { id: 'p1', name: 'Ranjay Sundi' },
    b: { no: 'D-01' },
    safety: {},
    round: {
      dueItems: [
        { order: { id: 'o1', drug: 'Inj thiamine', dose: '1amp', route: 'IM', freq: 'BD' }, slot: 'am', status: 'pending', npoOralWarn: false },
        { order: { id: 'o2', drug: 'Inj diclofenac', dose: '—', route: 'IM', freq: 'BD' }, slot: 'am', status: 'pending', npoOralWarn: false },
      ],
      doneItems: [],
      sosOrders: [
        { order: { id: 'o3', drug: 'Inj nedol:phenargan', dose: '1:1', route: 'IM', freq: 'OD + SOS' } },
        { order: { id: 'o4', drug: 'Inj. Lorazepam', dose: '—', route: 'IV', freq: 'TDS + SOS' } },
      ],
      customOrders: [],
      pausedOrders: [],
      hasAlert: false,
    },
  }, 'am', false);

  assert.ok(card.includes('nurse-rcard-foot'));
  assert.ok(card.includes('Give all (2)'));
  assert.ok(card.includes('nurse-sos-block'));
  assert.ok(card.includes('SOS / AS NEEDED'));
  assert.ok(card.includes('<span class="nurse-sos-count">2</span>'));
  assert.ok(card.includes('Inj nedol:phenargan'));
  assert.ok(card.includes('1:1 · IM'));
  assert.ok(card.includes('Inj. Lorazepam'));
  assert.ok(!card.includes('Inj. Lorazepam —'), 'Empty/dash dose must not render trailing dash on SOS row');
  assert.ok(card.includes('Give SOS'));
});

test('Nurse undo turns the primary action button into Undo for 5 seconds and removes popup undo toast', () => {
  const snips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/const NURSE_UNDO_ICO=[^\n]+/)?.[0],
    html.match(/const NURSE_TICK_ICO=[^\n]+/)?.[0],
    html.match(/function nursePushUndo\([^\n]+\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseActiveUndo\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseUndoDelayMs\([^\n]+\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseUndoToastHtml\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseSosDoseText\(o\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseRoundCardHtml\(entry,slot,showDone\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'Nurse inline undo helpers must be extractable from index.html');

  let scheduledDelay = null;
  let scheduledFn = null;
  let nowTs = 100000;
  let renderCalls = 0;
  const fakeDate = function (...args) { return args.length ? new Date(...args) : new Date(nowTs); };
  fakeDate.now = () => nowTs;

  const testCtx = {
    Date: fakeDate,
    Math,
    Map,
    Set,
    Array,
    String,
    Object,
    setTimeout: (fn, ms) => { scheduledFn = fn; scheduledDelay = ms; return 42; },
    clearTimeout: () => {},
    ui: {},
    S: {
      orders: [
        { id: 'o1', pid: 'p1', drug: 'Inj thiamine', dose: '1amp', route: 'IM', freq: 'BD' },
        { id: 'o2', pid: 'p1', drug: 'Inj diclofenac', dose: '—', route: 'IM', freq: 'BD' },
        { id: 'o3', pid: 'p1', drug: 'Inj nedol:phenargan', dose: '1:1', route: 'IM', freq: 'OD + SOS' },
      ],
    },
    NURSE_SLOT_META: { am: { label: 'Morning', shortLabel: 'AM' } },
    NURSE_STATUS_META: {
      pending: { lbl: 'Due', short: 'Due', cls: 'pending' },
      given: { lbl: 'Given', short: '✓', cls: 'given' },
      refused: { lbl: 'Refused', short: 'Ref', cls: 'refused' },
    },
    prnStats: () => ({ last: null, today: 0 }),
    prnLabel: () => 'SOS',
    nurseOralNpoCheck: () => false,
    nursePatientHeaderHtml: () => '<div>Head</div>',
    nurseSafetyChipsHtml: () => '',
    nurseFormatSlotQty: () => '',
    freqShort: (f) => f,
    freqCustomOf: () => '',
    rel: () => '1h ago',
    stamp: () => '10:00',
    render: () => { renderCalls++; },
  };
  vm.createContext(testCtx);
  vm.runInContext(snips.join('\n'), testCtx);

  // 1. Popup undo toast is removed
  testCtx.nursePushUndo('Given Inj thiamine', [{ id: 'd1', order: testCtx.S.orders[0] }], { kind: 'slot', pid: 'p1', oid: 'o1', slotKey: 'am', actionStatus: 'given' });
  assert.equal(scheduledDelay, 5000);
  assert.equal(testCtx.nurseUndoToastHtml(), '');
  assert.ok(!html.match(/nurseShell[\s\S]*nurseUndoToastHtml\(\)/));

  // 2. Primary Given button on the row becomes Undo while the row stays in place
  const slotCard = testCtx.nurseRoundCardHtml({
    p: { id: 'p1', name: 'Ranjay Sundi' },
    b: { no: 'D-01' },
    safety: {},
    round: {
      dueItems: [
        { id: 'd2', order: testCtx.S.orders[1], slot: 'am', status: 'pending', npoOralWarn: false },
      ],
      doneItems: [
        { id: 'd1', order: testCtx.S.orders[0], slot: 'am', status: 'given', npoOralWarn: false },
      ],
      sosOrders: [{ order: testCtx.S.orders[2] }],
      customOrders: [],
      pausedOrders: [],
      hasAlert: false,
    },
  }, 'am', false);
  assert.ok(slotCard.includes('Inj thiamine'));
  assert.ok(slotCard.includes('class="btn sm nurse-give-btn is-undo is-undo-given"'));
  assert.ok(slotCard.includes('onclick="nursePerformUndo()"'));
  assert.ok(slotCard.includes('Given</span>'));
  assert.ok(slotCard.indexOf('Inj thiamine') < slotCard.indexOf('Inj diclofenac'), 'Row order must stay preserved during 5s undo window');

  // 3. Give SOS button itself becomes green Undo with tick, and stays green with tick after 5s
  testCtx.nursePushUndo('Given SOS Inj nedol:phenargan', [{ id: 'dsos', order: testCtx.S.orders[2] }], { kind: 'sos', pid: 'p1', oid: 'o3', slotKey: 'sos', actionStatus: 'given' });
  const sosCard = testCtx.nurseRoundCardHtml({
    p: { id: 'p1', name: 'Ranjay Sundi' },
    b: { no: 'D-01' },
    safety: {},
    round: {
      dueItems: [{ id: 'd2', order: testCtx.S.orders[1], slot: 'am', status: 'pending', npoOralWarn: false }],
      doneItems: [],
      sosOrders: [{ order: testCtx.S.orders[2] }],
      customOrders: [],
      pausedOrders: [],
      hasAlert: false,
    },
  }, 'am', false);
  assert.ok(sosCard.includes('class="nurse-sos-btn is-undo is-undo-given"'));
  assert.ok(!sosCard.includes('>Give SOS<'));

  // 4. Give all button itself becomes green Undo (N) with tick
  testCtx.nursePushUndo('Given 2 doses', [{ id: 'd1', order: testCtx.S.orders[0] }, { id: 'd2', order: testCtx.S.orders[1] }], { kind: 'giveall', pid: 'p1' });
  const giveAllCard = testCtx.nurseRoundCardHtml({
    p: { id: 'p1', name: 'Ranjay Sundi' },
    b: { no: 'D-01' },
    safety: {},
    round: {
      dueItems: [],
      doneItems: [],
      sosOrders: [],
      customOrders: [],
      pausedOrders: [],
      hasAlert: false,
    },
  }, 'am', false);
  assert.ok(giveAllCard.includes('nurse-giveall-btn is-undo is-undo-given'));
  assert.ok(giveAllCard.includes('Undo (2)'));

  // 5. Expires after 5000ms and completed/SOS-given buttons render green with tick
  nowTs += 5000;
  assert.equal(testCtx.nurseActiveUndo(), null);
  scheduledFn();
  assert.equal(testCtx.ui.nuUndo, null);
  assert.equal(renderCalls, 1);

  testCtx.prnStats = () => ({ last: { at: '2026-12-24T10:00:00Z' }, today: 1 });
  const doneCard = testCtx.nurseRoundCardHtml({
    p: { id: 'p1', name: 'Ranjay Sundi' },
    b: { no: 'D-01' },
    safety: {},
    round: {
      dueItems: [],
      doneItems: [{ id: 'd1', order: testCtx.S.orders[0], slot: 'am', status: 'given', dose: { givenAt: '2026-12-24T04:30:00Z' }, npoOralWarn: false }],
      sosOrders: [{ order: testCtx.S.orders[2] }],
      customOrders: [],
      pausedOrders: [],
      hasAlert: false,
    },
  }, 'am', true);
  assert.ok(doneCard.includes('class="mar-cell given"'));
  assert.ok(doneCard.includes('class="nurse-sos-btn is-given"'));
  assert.ok(doneCard.includes('<span>Given</span>'));
  assert.match(html, /html\.ws-nurse \.mar-cell\.given\{background:#16a34a!important;border-color:#15803d!important;color:#ffffff!important\}/);
  assert.match(html, /html\.ws-nurse \.is-undo\.is-undo-given/);
});

test('Nurse Scheduled Medications MAR chart adapts cleanly to narrow mobile widths without horizontal overflow', () => {
  assert.match(html, /@media \(max-width:520px\)\{[\s\S]*html\.ws-nurse \.mar-table tr\{[\s\S]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(html, /html\.ws-nurse \.mar-table td\.mar-slot::before\{[\s\S]*content:attr\(data-slot-lbl\)/);
  assert.match(html, /class="mar-slot" data-slot-lbl="\$\{esc\(\(NURSE_SLOT_META\[sk\]&&NURSE_SLOT_META\[sk\]\.shortLabel\)\|\|sk\)\}"/);
  assert.match(html, /\.nurse-mar-add\{flex:none;white-space:nowrap\}/);
});

test('Nurse header hides display name from greeting and renders generic nurse profile avatar', () => {
  const fnMatch = html.match(/function nurseShell\(inner\)\{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'nurseShell must exist in index.html');
  const testCtx = {
    esc: (s) => String(s ?? ''),
    user: () => ({ id: 'n1', username: 'sister', displayName: 'Sister', role: 'nurse' }),
    route: { page: 'home', id: null },
    patient: () => null,
    bedObj: () => null,
    statusClass: () => 'live',
    statusLabel: () => 'Live',
    statusDot: () => '<span class="dot"></span>',
    greet: () => 'Good morning',
    homeSyncSlot: () => '<span id="home-sync"></span>',
    nurseNavHtml: () => '<nav></nav>',
    stampSheetEnter: (s) => s,
    pickOverlay: () => '',
    confirmOverlay: () => '',
    busyVeil: () => '',
    BACK_ICON: '',
    ui: {},
  };
  vm.createContext(testCtx);
  vm.runInContext(fnMatch[0], testCtx);

  const out = testCtx.nurseShell('<div>Body</div>');
  assert.ok(out.includes('nurse-home-avatar'));
  assert.ok(out.includes('nurseBgGrad') && out.includes('#ef4444') && out.includes('#0ea5e9') && out.includes('#fcd5b5'), 'Nurse avatar SVG should render multi-colour nurse portrait');
  assert.ok(out.includes('<b>Good morning</b>'));
  assert.ok(!out.includes('Sister'), 'Nurse display name must not appear in home header greeting');
  assert.ok(!out.includes('photoFace('), 'Nurse home header should use generic nurse avatar instead of personal photo/initials');
});

test('Nurse bottom navigation renames Patients tab to Charts with chart icon', () => {
  const navMatch = html.match(/function nurseNavHtml\(\)\{[\s\S]*?\n\}/);
  assert.ok(navMatch, 'nurseNavHtml must exist in index.html');
  assert.ok(html.includes('medchart:'), 'WS_ICON_DETAILS must define medchart icon');
  const testCtx = {
    route: { page: 'patients', id: null },
    nurseIstDay: () => '2026-12-24',
    nurseRoundStats: () => ({ dueCur: 5 }),
    ico: (name) => `<i data-ico="${name}"></i>`,
  };
  vm.createContext(testCtx);
  vm.runInContext(navMatch[0], testCtx);
  const navOut = testCtx.nurseNavHtml();
  assert.ok(navOut.includes('data-ico="medchart"'));
  assert.ok(navOut.includes('<span class="lbl">Charts</span>'));
  assert.ok(!navOut.includes('<span class="lbl">Patients</span>'));
});

test('IST slot time restriction blocks premature dose entry in morning while keeping same-day open/catch-up and SOS unrestricted', () => {
  const { nurseSlotTimeWindow } = ctx;
  assert.equal(typeof nurseSlotTimeWindow, 'function');

  // 1. Morning 08:30 IST on 2026-12-24: AM open; Noon/Eve/HS locked
  const amNow = Date.parse('2026-12-24T08:30:00+05:30');
  assert.equal(nurseSlotTimeWindow('am', '2026-12-24', amNow).allowed, true);
  const pmEarly = nurseSlotTimeWindow('pm', '2026-12-24', amNow);
  assert.equal(pmEarly.allowed, false);
  assert.equal(pmEarly.reason, 'too-early');
  assert.equal(pmEarly.unlockLabel, '12:00 PM');
  assert.equal(pmEarly.message, 'Noon dose opens at 12:00 PM IST');

  const eveEarly = nurseSlotTimeWindow('eve', '2026-12-24', amNow);
  assert.equal(eveEarly.allowed, false);
  assert.equal(eveEarly.reason, 'too-early');
  assert.equal(eveEarly.unlockLabel, '5:00 PM');
  assert.equal(eveEarly.message, 'Evening dose opens at 5:00 PM IST');

  const hsEarly = nurseSlotTimeWindow('hs', '2026-12-24', amNow);
  assert.equal(hsEarly.allowed, false);
  assert.equal(hsEarly.unlockLabel, '9:00 PM');

  // Unscheduled SOS / custom always allowed
  assert.equal(nurseSlotTimeWindow('sos', '2026-12-24', amNow).allowed, true);
  assert.equal(nurseSlotTimeWindow('custom', '2026-12-24', amNow).allowed, true);

  // 2. Exact boundary minute transitions in IST (Noon 12:00, Eve 17:00, HS 21:00)
  assert.equal(nurseSlotTimeWindow('pm', '2026-12-24', Date.parse('2026-12-24T11:59:00+05:30')).minutesUntil, 1);
  assert.equal(nurseSlotTimeWindow('pm', '2026-12-24', Date.parse('2026-12-24T12:00:00+05:30')).allowed, true);
  assert.equal(nurseSlotTimeWindow('eve', '2026-12-24', Date.parse('2026-12-24T16:59:00+05:30')).minutesUntil, 1);
  assert.equal(nurseSlotTimeWindow('eve', '2026-12-24', Date.parse('2026-12-24T17:00:00+05:30')).allowed, true);
  assert.equal(nurseSlotTimeWindow('hs', '2026-12-24', Date.parse('2026-12-24T20:59:00+05:30')).minutesUntil, 1);
  assert.equal(nurseSlotTimeWindow('hs', '2026-12-24', Date.parse('2026-12-24T21:00:00+05:30')).allowed, true);

  // 3. Late same-day catch-up allowed; future dates blocked; past dates allowed
  assert.equal(nurseSlotTimeWindow('am', '2026-12-24', Date.parse('2026-12-24T21:30:00+05:30')).allowed, true);
  assert.equal(nurseSlotTimeWindow('eve', '2026-12-24', Date.parse('2026-12-24T23:30:00+05:30')).allowed, true);
  assert.equal(nurseSlotTimeWindow('am', '2026-12-25', Date.parse('2026-12-24T21:30:00+05:30')).reason, 'future-day');
  assert.equal(nurseSlotTimeWindow('hs', '2026-12-23', amNow).allowed, true);

  // 4. Integrated UI, Give all filtering & write guards running real code at 09:00 IST
  const fakeMs = Date.parse('2026-12-24T09:00:00+05:30');
  class MockDate extends Date {
    constructor(...args) { super(args.length ? args[0] : fakeMs); }
    static now() { return fakeMs; }
    static parse(s) { return Date.parse(s); }
    static UTC(...a) { return Date.UTC(...a); }
  }
  const snips = [
    m[1],
    html.match(/const NURSE_EXCEPT_REASONS=[^\n]+/)?.[0],
    html.match(/const NURSE_EXCEPT_REASON_STATUS=[^\n]+/)?.[0],
    html.match(/const NURSE_STATUS_META=[^\n]+/)?.[0],
    html.match(/const NURSE_UNDO_ICO=[^\n]+/)?.[0],
    html.match(/const NURSE_TICK_ICO=[^\n]+/)?.[0],
    html.match(/const NURSE_LOCK_ICO=[^\n]+/)?.[0],
    html.match(/function nurseGuardSlotAction\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseApplyDoseChange\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseTapGive\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseTapSos\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseQuickException\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseOpenExcept\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseOpenGiveAll\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseConfirmGiveAll\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseSlotPillHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseSosDoseText\(o\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nurseRoundCardHtml\(entry,slot,showDone\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'All nurse time-guard UI & action helpers must be extractable from index.html');

  const toasts = [];
  const queued = [];
  const testCtx = {
    Date: MockDate,
    Math, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
    NURSE_EXCEPT_REASONS: [],
    NURSE_EXCEPT_REASON_STATUS: {},
    esc: (s) => String(s ?? ''),
    uid: (p) => `${p}_test_${queued.length + 1}`,
    now: () => '2026-12-24T03:30:00Z',
    needMedWrite: () => true,
    patient: (pid) => testCtx.S.patients.find((x) => x.id === pid),
    bedObj: () => ({ no: 'D-01' }),
    bedNoOf: () => 'D-01',
    r17Ops: () => [],
    nurseSafetyFor: () => ({ npo: false, tags: [] }),
    nurseActiveSlot: () => testCtx.ui.nuSlot || 'am',
    nurseFormatSlotQty: () => '',
    nursePatientHeaderHtml: () => '<div>Head</div>',
    nurseSafetyChipsHtml: () => '',
    freqShort: (f) => f,
    freqCustomOf: () => '',
    prnLabel: () => 'SOS',
    prnStats: () => ({ last: null, today: 0 }),
    rel: () => '',
    stamp: () => '09:00',
    toast: (msg, kind) => { toasts.push({ msg, kind }); },
    qDose: (d) => { queued.push(d); },
    ev: () => {},
    dismissOverlay: () => { testCtx.ui.sheet = ''; },
    nursePushUndo: () => {},
    nurseSnapshotDose: (d) => (d ? Object.assign({}, d) : null),
    nurseActiveUndo: () => null,
    nurseUndoDelayMs: () => 0,
    save: () => {},
    render: () => {},
    nurseSyncTrigger: () => {},
    S: {
      userId: 'n1',
      patients: [{ id: 'p1', name: 'Ranjay Sundi', status: 'admitted' }],
      orders: [
        { id: 'o1', pid: 'p1', drug: 'Inj thiamine', dose: '100mg', route: 'IM', freq: 'BD', start: '2026-12-23', status: 'active' },
        { id: 'o2', pid: 'p1', drug: 'Inj lorazepam', dose: '1amp', route: 'IV', freq: 'TDS + SOS', start: '2026-12-23', status: 'active' },
      ],
      doses: [],
    },
    ui: { nuSlot: 'all', sheet: '' },
  };
  vm.createContext(testCtx);
  vm.runInContext(snips.join('\n'), testCtx);

  // Round built at 09:00 IST on All tab has 2 unlocked AM items and 3 locked Noon/Eve/HS items
  const round = testCtx.nurseBuildPatientRound(testCtx.S.patients[0], { no: 'D-01' }, testCtx.S.orders, testCtx.S.doses, [], {}, { today: '2026-12-24', slot: 'all' });
  const unlocked = round.dueItems.filter((it) => !it.slotLocked);
  const locked = round.dueItems.filter((it) => it.slotLocked);
  assert.equal(unlocked.length, 2);
  assert.equal(locked.length, 3);

  // Round card counts only unlocked items in Give all (2) and renders locked indicator on Eve rows
  const allCard = testCtx.nurseRoundCardHtml({ p: testCtx.S.patients[0], b: { no: 'D-01' }, safety: {}, round }, 'all', false);
  assert.ok(allCard.includes('Give all (2)'), 'Give all must only include currently unlocked slots');
  assert.ok(allCard.includes('nurse-locked-btn') && allCard.includes('Opens 5:00 PM'));

  const eveRound = testCtx.nurseBuildPatientRound(testCtx.S.patients[0], { no: 'D-01' }, testCtx.S.orders, testCtx.S.doses, [], {}, { today: '2026-12-24', slot: 'eve' });
  const eveCard = testCtx.nurseRoundCardHtml({ p: testCtx.S.patients[0], b: { no: 'D-01' }, safety: {}, round: eveRound }, 'eve', false);
  assert.ok(!eveCard.includes('Give all ('), 'Future-slot round must not show Give all button');
  assert.ok(!eveCard.includes('>Give<'), 'Future-slot round must not render active Give buttons');

  // MAR table cells lock Eve at 09:00 IST while leaving AM Due
  const amPill = testCtx.nurseSlotPillHtml(testCtx.S.orders[0], 'p1', 'am', '2026-12-24', {});
  const evePill = testCtx.nurseSlotPillHtml(testCtx.S.orders[0], 'p1', 'eve', '2026-12-24', {});
  assert.ok(amPill.includes('mar-cell due'));
  assert.ok(evePill.includes('mar-cell locked') && evePill.includes('5 PM'));

  // Action guards block premature Give, Not given, and forced Give all selection, while allowing AM and SOS
  testCtx.nurseTapGive('p1', 'o1', 'eve', false);
  assert.equal(testCtx.S.doses.length, 0);
  assert.match(toasts[toasts.length - 1].msg, /Evening dose opens at 5:00 PM IST/);

  testCtx.nurseQuickException('p1', 'o1', 'eve', 'held', 'Held');
  testCtx.nurseOpenExcept('p1', 'o1', 'eve', null);
  assert.equal(testCtx.S.doses.length, 0);
  assert.equal(testCtx.ui.sheet, '');

  testCtx.nurseOpenGiveAll('p1');
  assert.deepEqual(Object.keys(testCtx.ui.nuGiveAllSel).sort(), ['o1|am', 'o2|am']);
  testCtx.ui.nuGiveAllSel['o1|eve'] = true; // simulated stale/tampered selection
  testCtx.nurseConfirmGiveAll('p1');
  assert.equal(testCtx.S.doses.some((d) => d.id.endsWith('_eve')), false);
  assert.equal(testCtx.S.doses.filter((d) => d.status === 'given').length, 2);

  // Unscheduled SOS works in the morning
  testCtx.nurseTapSos('p1', 'o2', false);
  assert.equal(testCtx.S.doses.some((d) => d.id.startsWith('d_test_') && d.status === 'given'), true);
});

test('Add drug modal provides clean header, inline 1-tap route/frequency/dose pills, state reset, and empty validation', () => {
  const snips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/const WS_MED_QUICK_ROUTES=[^\n]+/)?.[0],
    html.match(/const WS_MED_QUICK_FREQS=[^\n]+/)?.[0],
    html.match(/function wsMedDoseChipsHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function wsMedPickDose\([\s\S]*?\n\}/)?.[0],
    html.match(/function wsMedSyncSheetUi\([\s\S]*?\n\}/)?.[0],
    html.match(/function wsMedSyncSheetExtras\([\s\S]*?\n\}/)?.[0],
    html.match(/function wsMedQuickPick\([\s\S]*?\n\}/)?.[0],
    html.match(/function medSheetHtml\(pid\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function openMedForm\(pid\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function addMed\(pid\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'All Add Drug modal helpers must be extractable from index.html');

  const toasts = [];
  let focusedId = '';
  const domVals = { md: '', mds: '', mroute: 'PO', mfreq: 'OD' };
  const testCtx = {
    Math, Array, Object, String, Number, Boolean, Date,
    MED_ROUTES: [['PO', 'PO'], ['IM', 'IM'], ['IV', 'IV'], ['SC', 'SC'], ['inhale', 'Inhale']],
    MED_FREQS: [['OD', 'OD'], ['BD', 'BD'], ['TDS', 'TDS'], ['HS', 'HS']],
    S: { userId: 'n1', orders: [] },
    ui: { fields: { mroute: 'IV', mfreq: 'HS' } },
    needMedWrite: () => true,
    patient: () => ({ id: 'p1', name: 'Bitu Chauhan' }),
    bedNoOf: () => 'D-02',
    val: (id) => (testCtx.ui.fields[id] != null ? String(testCtx.ui.fields[id]) : domVals[id] || ''),
    labelOf: (rows, v) => ((rows || []).find((r) => r[0] === v) || [])[1] || '—',
    freqLabel: (f) => (f === '1-0-1' ? 'Morning 1 · Night 1' : f),
    freqIsCustom: (f) => !['OD', 'BD', 'TDS', 'QID', 'HS', 'SOS', 'STAT'].includes(f),
    findMedEntryForDose: (d) => (/olanzapine/i.test(d) ? { name: 'Tab. Olanzapine', route: 'PO', doses: ['2.5mg', '5mg', '10mg'] } : null),
    medInputsGridHtml: (cfg) => `<input id="${cfg.drugId}" value="${cfg.drugVal}" /><input id="${cfg.doseId}" value="${cfg.doseVal}" />`,
    setMedPickerSilent: (id, v) => { testCtx.ui.fields[id] = v; domVals[id] = v; },
    syncMedInputsFromWrap: () => {},
    medDupOf: () => null,
    medLineTxt: (x) => x.drug,
    uid: () => 'o_new',
    now: () => '2026-12-24T06:30:00Z',
    ev: () => {},
    qOrder: () => {},
    qStatSlot: () => {},
    runWhenReady: (_k, _key, fn) => true,
    flushPending: () => Promise.resolve(),
    save: () => {},
    render: () => {},
    setBusy: () => {},
    toast: (msg, kind) => { toasts.push({ msg, kind }); },
    document: {
      getElementById: (id) => {
        if (id === 'md' || id === 'mds') return { value: domVals[id] || '', focus: () => { focusedId = id; }, closest: () => null };
        return null;
      },
    },
  };
  vm.createContext(testCtx);
  vm.runInContext(snips.join('\n'), testCtx);

  // 1. openMedForm resets stale route/frequency and renders clean contextual header + inline pills
  testCtx.openMedForm('p1');
  assert.equal(testCtx.ui.fields.mroute, undefined);
  assert.equal(testCtx.ui.fields.mfreq, undefined);
  assert.ok(testCtx.ui.sheet.includes('Add medication'));
  assert.ok(testCtx.ui.sheet.includes('D-02 · Bitu Chauhan'));
  assert.ok(testCtx.ui.sheet.includes('ws-med-close'));
  assert.ok(testCtx.ui.sheet.includes("wsMedQuickPick('mroute','IM')"));
  assert.ok(testCtx.ui.sheet.includes("wsMedQuickPick('mfreq','BD')"));
  assert.ok(!testCtx.ui.sheet.includes('Taper / custom'), 'Avoid duplicate taper link alongside Custom button');
  assert.ok(testCtx.ui.sheet.includes('Custom'));

  // 2. Empty drug shows helpful prompt & focuses drug input
  testCtx.addMed('p1');
  assert.equal(focusedId, 'md');
  assert.equal(toasts[toasts.length - 1].msg, 'Enter a drug name');

  // 3. Dose quick chips appear when drug matches catalog & 1-tap picks apply cleanly
  const chipsHtml = testCtx.wsMedDoseChipsHtml('Tab. Olanzapine', '10mg');
  assert.ok(chipsHtml.includes("wsMedPickDose('10mg')"));
  assert.ok(chipsHtml.includes('ws-med-chip on'));

  testCtx.wsMedQuickPick('mroute', 'IM');
  testCtx.wsMedQuickPick('mfreq', 'BD');
  assert.equal(testCtx.ui.fields.mroute, 'IM');
  assert.equal(testCtx.ui.fields.mfreq, 'BD');
  assert.ok(testCtx.ui.sheet.includes('IM · BD'));

  testCtx.ui.fields.md = 'Inj. Thiamine';
  testCtx.ui.fields.mds = '100mg';
  testCtx.addMed('p1');
  assert.equal(testCtx.S.orders.length, 1);
  assert.deepEqual(
    { drug: testCtx.S.orders[0].drug, dose: testCtx.S.orders[0].dose, route: testCtx.S.orders[0].route, freq: testCtx.S.orders[0].freq },
    { drug: 'Inj. Thiamine', dose: '100mg', route: 'IM', freq: 'BD' }
  );
  assert.match(html, /html\.ws-nurse:not\(\.ws-resident-tablet\) \.sheet\.ws-med-form-sheet/);

  // 4. Custom frequency popup opened from Add drug omits duplicate OD/BD/TDS/QID/HS & shows open taper grid + other schedules
  const freqSnips = [
    m[1],
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/const escAttr=s=>[^\n]+/)?.[0],
    `const MED_FREQ_CUSTOM_MAX=400;`,
    `const MED_FREQ_REGULAR=[["OD","OD"],["ODCM","ODCM"],["BD","BD"],["TDS","TDS"],["QID","QID"],["HS","HS"],["weekly","Weekly"],["monthly","Monthly"]];`,
    `const MED_FREQ_ADDONS=[["SOS","SOS"],["PRN","PRN"],["STAT","STAT"]];`,
    html.match(/function freqParts\(f\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function freqCompose\(p\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function freqLabel\(f\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function freqGridTokenNorm\(v\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function freqGridParse\(raw\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function freqEmptyGridRow\(\)\{[^\n]+\}/)?.[0],
    html.match(/function freqGridHasAny\(rows\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function freqGridAnalyze\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqPickDraftInit\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqGridRowsHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqGridHintsHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqPickState\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqCustomPickHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function pickOverlay\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function openPick\(id\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(freqSnips.every(Boolean), 'Custom frequency modal helpers must be extractable from index.html');
  const freqCtx = {
    Math, Array, Object, String, Number, Boolean, RegExp,
    ui: {
      fields: { mfreq: 'BD' },
      pickDefs: { mfreq: { rows: [['OD', 'OD'], ['ODCM', 'ODCM'], ['BD', 'BD'], ['TDS', 'TDS'], ['QID', 'QID'], ['HS', 'HS'], ['weekly', 'Weekly'], ['monthly', 'Monthly']], title: 'Custom frequency', freq: true, customOnly: true } },
    },
    val: (id) => (freqCtx.ui.fields[id] || ''),
    snapshotMedInputs: () => {},
    render: () => {},
    toast: () => {},
    freqPickHtml: () => 'OLD_FULL_MENU',
    pickGridCols: () => 2,
    freqIsCustom: (f) => !['OD', 'BD', 'TDS', 'QID', 'HS', 'SOS', 'STAT'].includes(f),
  };
  vm.createContext(freqCtx);
  vm.runInContext(freqSnips.join('\n'), freqCtx);

  freqCtx.openPick('mfreq');
  const custOverlay = freqCtx.pickOverlay();
  assert.equal(freqCtx.ui.pick.draft.cust, true, 'Custom frequency popup should open directly to taper/dose grid');
  assert.ok(custOverlay.includes('wsCustomFreqPick'));
  assert.ok(custOverlay.includes('ws-custom-grid-card'));
  assert.ok(custOverlay.includes('freqCustSteps'));
  assert.ok(custOverlay.includes('OTHER SCHEDULES'));
  assert.ok(custOverlay.includes('>Weekly<') && custOverlay.includes('>Monthly<') && custOverlay.includes('>ODCM<') && custOverlay.includes('>PRN<'));
  assert.ok(!custOverlay.includes('TAPER / DOSE GRID'));
  assert.ok(!custOverlay.includes('Morn · Noon · Night · Days'));
  assert.ok(!custOverlay.includes('data-freq-add'));
  assert.ok(!custOverlay.includes('OLD_FULL_MENU'));
  assert.ok(!custOverlay.includes('Regular schedule'));
  assert.ok(!custOverlay.includes('Additional instructions'));
});

test('Sync status shows Synced instead of Synced just now and defaults to Online', () => {
  const snips = [
    html.match(/function liveOutboxCount\(\)[^\n]+/)?.[0],
    html.match(/function failedOutboxCount\(\)[^\n]+/)?.[0],
    html.match(/function statusLabel\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function statusChip\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function homeSyncText\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function r146T\(x\)\{[^\n]+\}/)?.[0],
    html.match(/function r146Ago\(t\)\{[^\n]+\}/)?.[0],
    html.match(/function r146SyncedAt\(\)\{[^\n]+\}/)?.[0],
    html.match(/function r146SyncText\(\)\{[^\n]+\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'Sync status helpers must be extractable from index.html');

  let nowTs = Date.parse('2026-12-24T06:50:00Z');
  class MockDate extends Date {
    constructor(...args) { super(args.length ? args[0] : nowTs); }
    static now() { return nowTs; }
    static parse(s) { return Date.parse(s); }
  }
  const syncCtx = {
    Date: MockDate,
    Math,
    navigator: { onLine: true },
    cloudStatus: 'live',
    liveReady: true,
    sessionTok: 'tok',
    r146LastSync: 0,
    Sync: { state: 'CONNECTED', lastRealtime: null },
    myOutbox: () => [],
    statusClass: () => 'live',
    statusDot: () => '<span class="dot live"></span>',
    esc: (s) => String(s ?? ''),
  };
  vm.createContext(syncCtx);
  vm.runInContext(snips.join('\n'), syncCtx);

  // 1. Default connected state before sync timestamp is Online
  assert.equal(syncCtx.statusLabel(), 'Online');
  assert.equal(syncCtx.homeSyncText(), 'Online');
  assert.equal(syncCtx.r146SyncText(), 'Online');

  // 2. Right after sync (< 60s), shows "Synced" (never "Synced just now")
  syncCtx.r146LastSync = nowTs - 5000;
  assert.equal(syncCtx.r146SyncText(), 'Synced');
  assert.equal(syncCtx.homeSyncText(), 'Synced');
  assert.ok(!syncCtx.homeSyncText().includes('just now'));

  // 3. After >= 60s, shows elapsed sync age cleanly
  syncCtx.r146LastSync = nowTs - 120000;
  assert.equal(syncCtx.homeSyncText(), 'Synced 2 min ago');
});

test('Nurse Round slot selector shows only AM, Noon, Eve, and HS tabs without All option', () => {
  const roundFn = html.match(/function nurseRoundView\(\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(roundFn, 'nurseRoundView must exist in index.html');
  assert.match(roundFn, /const slotTabs=\[\["am","AM"\],\["pm","Noon"\],\["eve","Eve"\],\["hs","HS"\]\];/);
  assert.doesNotMatch(roundFn, /\["all","All"\]/);
  assert.match(html, /\.nurse-slot-tabs\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);

  const activeFn = html.match(/function nurseActiveSlot\(\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(activeFn);
  const slotCtx = {
    ui: { nuSlot: 'all' },
    NURSE_SLOT_KEYS: ['am', 'pm', 'eve', 'hs'],
    nurseIstSlotNow: () => 'pm',
  };
  vm.createContext(slotCtx);
  vm.runInContext(activeFn, slotCtx);
  assert.equal(slotCtx.nurseActiveSlot(), 'pm');
});

test('Nurse patient card header places bed, name, age/sex, and Chart button in row 1 and full-width diagnosis in row 2', () => {
  const snips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/function nurseAgeSexText\(p\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function nursePatientHeaderHtml\(p,b,opts\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(snips.every(Boolean), 'Patient header helpers must be extractable from index.html');

  const hdrCtx = { String };
  vm.createContext(hdrCtx);
  vm.runInContext(snips.join('\n'), hdrCtx);

  const out = hdrCtx.nursePatientHeaderHtml(
    { id: 'p1', name: 'Ranjay Sundi', age: 25, sex: 'm', diagnosis: 'Alcohol induced delirium' },
    { no: 'D-01' },
    { actionHtml: '<button type="button" class="nurse-chart-go">Chart ›</button>', metaExtra: 'UHID-1 · Ward day 3' }
  );

  const row1End = out.indexOf('</div>\n    <p class="nurse-rcard-dx">');
  assert.ok(out.includes('class="nurse-rcard-row1"'));
  assert.ok(out.indexOf('class="nurse-bedno"') > out.indexOf('class="nurse-rcard-row1"'));
  assert.ok(out.indexOf('class="nurse-agepill"') > out.indexOf('class="nurse-bedno"'));
  assert.ok(out.indexOf('class="nurse-chart-go"') > out.indexOf('class="nurse-agepill"'));
  assert.ok(row1End > out.indexOf('class="nurse-chart-go"'), 'Row 1 must close cleanly before diagnosis row');
  assert.ok(out.indexOf('class="nurse-rcard-dx"') > row1End, 'Diagnosis sits on dedicated second row spanning full width');
  assert.match(html, /\.nurse-rcard-head\{display:flex;flex-direction:column;/);
  assert.match(html, /\.nurse-rcard-dx\{margin:0;width:100%;/);
});

test('Non-nurse roles preserve legacy sync copy, unrestricted charting, Add drug modal, pickers, and MAR edit sheet', () => {
  // 1. Sync status for non-nurse returns Live / Ready / Synced just now
  const syncSnips = [
    html.match(/function liveOutboxCount\(\)[^\n]+/)?.[0],
    html.match(/function failedOutboxCount\(\)[^\n]+/)?.[0],
    html.match(/function statusLabel\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function statusChip\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function homeSyncText\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function r146T\(x\)\{[^\n]+\}/)?.[0],
    html.match(/function r146Ago\(t\)\{[^\n]+\}/)?.[0],
    html.match(/function r146SyncedAt\(\)\{[^\n]+\}/)?.[0],
    html.match(/function r146SyncText\(\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(syncSnips.every(Boolean));
  let nowTs = Date.parse('2026-12-24T06:50:00Z');
  class MockDateSync extends Date {
    constructor(...args) { super(args.length ? args[0] : nowTs); }
    static now() { return nowTs; }
    static parse(s) { return Date.parse(s); }
  }
  const nonNurseSync = {
    Date: MockDateSync,
    Math,
    isNurse: () => false,
    navigator: { onLine: true },
    cloudStatus: 'live',
    liveReady: true,
    sessionTok: 'tok',
    r146LastSync: 0,
    Sync: { state: 'CONNECTED', lastRealtime: null },
    myOutbox: () => [],
    statusClass: () => 'live',
    statusDot: () => '<span class="dot live"></span>',
    esc: (s) => String(s ?? ''),
  };
  vm.createContext(nonNurseSync);
  vm.runInContext(syncSnips.join('\n'), nonNurseSync);
  assert.equal(nonNurseSync.statusLabel(), 'Live');
  assert.equal(nonNurseSync.r146SyncText(), 'Live');
  assert.equal(nonNurseSync.homeSyncText(), 'Live');
  nonNurseSync.r146LastSync = nowTs - 5000;
  assert.equal(nonNurseSync.r146SyncText(), 'Synced just now');
  assert.equal(nonNurseSync.homeSyncText(), 'Synced just now');
  nonNurseSync.cloudStatus = 'idle';
  nonNurseSync.Sync.state = 'IDLE';
  nonNurseSync.liveReady = false;
  nonNurseSync.sessionTok = '';
  assert.equal(nonNurseSync.statusLabel(), 'Ready');

  // 2. Slot time guards & nurseOpenExcept completed-dose modal for non-nurse
  const fakeMs = Date.parse('2026-12-24T09:00:00+05:30');
  class MockDateMar extends Date {
    constructor(...args) { super(args.length ? args[0] : fakeMs); }
    static now() { return fakeMs; }
    static parse(s) { return Date.parse(s); }
    static UTC(...a) { return Date.UTC(...a); }
  }
  const marSnips = [
    m[1],
    html.match(/const NURSE_EXCEPT_REASONS=[^\n]+/)?.[0],
    html.match(/const NURSE_EXCEPT_REASON_STATUS=[^\n]+/)?.[0],
    html.match(/const NURSE_STATUS_META=[^\n]+/)?.[0],
    html.match(/const NURSE_UNDO_ICO=[^\n]+/)?.[0],
    html.match(/const NURSE_TICK_ICO=[^\n]+/)?.[0],
    html.match(/const NURSE_LOCK_ICO=[^\n]+/)?.[0],
    html.match(/function nurseGuardSlotAction\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseApplyDoseChange\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseTapGive\([\s\S]*?\n\}/)?.[0],
    html.match(/function nurseOpenExcept\([\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(marSnips.every(Boolean));
  const marToasts = [];
  const marCtx = {
    Date: MockDateMar,
    Math, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
    isNurse: () => false,
    esc: (s) => String(s ?? ''),
    uid: () => 'd_res_1',
    now: () => '2026-12-24T03:30:00Z',
    needMedWrite: () => true,
    patient: (pid) => marCtx.S.patients.find((x) => x.id === pid),
    bedNoOf: () => 'D-01',
    r17Ops: () => [],
    nurseSafetyFor: () => ({ npo: false }),
    nurseOralNpoCheck: () => false,
    nurseCaptureRect: () => null,
    prnLabel: () => 'SOS',
    toast: (msg) => marToasts.push(msg),
    qDose: () => {},
    ev: () => {},
    dismissOverlay: () => { marCtx.ui.sheet = ''; },
    nursePushUndo: () => {},
    nurseSnapshotDose: (d) => (d ? Object.assign({}, d) : null),
    save: () => {},
    render: () => {},
    nurseSyncTrigger: () => {},
    S: {
      userId: 'res_1',
      patients: [{ id: 'p1', name: 'Ranjay Sundi', status: 'admitted' }],
      orders: [{ id: 'o1', pid: 'p1', drug: 'Inj thiamine', dose: '100mg', route: 'IM', freq: 'BD', start: '2026-12-23', status: 'active' }],
      doses: [],
    },
    ui: { sheet: '' },
  };
  vm.createContext(marCtx);
  vm.runInContext(marSnips.join('\n'), marCtx);

  assert.equal(marCtx.nurseGuardSlotAction('eve', '2026-12-24'), true);
  assert.equal(marToasts.length, 0);
  marCtx.nurseTapGive('p1', 'o1', 'eve', false);
  assert.equal(marCtx.S.doses.some((d) => d.id.endsWith('_eve') && d.status === 'given'), true, 'Resident/admin must remain unrestricted by nurse time guard');
  marCtx.nurseOpenExcept('p1', 'o1', 'eve', null);
  assert.ok(marCtx.ui.sheet.includes('nurse-ex-sheet'), 'Non-nurse keeps legacy dose edit sheet');
  assert.ok(!marCtx.ui.sheet.includes('nurse-ex-edit-popover'), 'Non-nurse must not receive nurse compact dose popover');

  // 3. Add drug modal & custom frequency / route pickers for non-nurse
  const formSnips = [
    html.match(/const esc=s=>[^\n]+/)?.[0],
    html.match(/const WS_MED_QUICK_ROUTES=[^\n]+/)?.[0],
    html.match(/const WS_MED_QUICK_FREQS=[^\n]+/)?.[0],
    html.match(/function medInputsGridHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function legacyMedSheetHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function medSheetHtml\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqPickDraftInit\([\s\S]*?\n\}/)?.[0],
    html.match(/function freqEmptyGridRow\(\)\{[^\n]+\}/)?.[0],
    html.match(/function openPick\(id\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function pickOverlay\(\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(formSnips.every(Boolean));
  const formCtx = {
    Math, Array, Object, String, Number, Boolean, RegExp,
    isNurse: () => false,
    MED_ROUTES: [['PO', 'PO'], ['IM', 'IM']],
    MED_FREQS: [['OD', 'OD'], ['BD', 'BD']],
    ui: {
      fields: { md: '', mds: '', mroute: 'PO', mfreq: 'BD' },
      pickDefs: { mfreq: { rows: [['OD', 'OD'], ['BD', 'BD']], title: 'Frequency', freq: true, customOnly: true }, mroute: { rows: [['PO', 'PO'], ['IM', 'IM']], title: 'Route', cleanSheet: true } },
    },
    val: (id) => formCtx.ui.fields[id] || '',
    picker: (id, rows, cur, title) => {
      formCtx.ui.pickDefs[id] = { rows, title, freq: id.includes('freq') };
      return `<button id="${id}" data-val="${cur}">${title}</button>`;
    },
    snapshotMedInputs: () => {},
    freqParts: () => ({ reg: 'BD', custom: '', cust: false, other: [] }),
    freqCustomOf: () => '',
    freqCustomPickHtml: () => 'NURSE_CUSTOM',
    freqPickHtml: () => 'OLD_FULL_MENU',
    pickGridCols: () => 2,
    toast: () => {},
    render: () => {},
  };
  vm.createContext(formCtx);
  vm.runInContext(formSnips.join('\n'), formCtx);

  const legacyMedHtml = formCtx.medSheetHtml('p1');
  assert.ok(legacyMedHtml.includes('<b>Medication</b>'));
  assert.ok(legacyMedHtml.includes('placeholder="Drug"') && legacyMedHtml.includes('placeholder="Dose"'));
  assert.ok(!legacyMedHtml.includes('ws-med-dose-chips'));
  assert.ok(!legacyMedHtml.includes('Add medication'));

  formCtx.openPick('mfreq');
  assert.equal(formCtx.ui.pick.customOnly, false);
  const resFreqOverlay = formCtx.pickOverlay();
  assert.ok(resFreqOverlay.includes('OLD_FULL_MENU') && !resFreqOverlay.includes('wsCustomFreqPick'));

  formCtx.openPick('mroute');
  assert.equal(formCtx.ui.pick.cleanSheet, false);
  assert.ok(!formCtx.pickOverlay().includes('ws-pick-clean'));

  // 4. Clinical snapView and CSS stay free of global nurse leaks
  const snapFn = html.match(/function snapView\(\)\{[\s\S]*?\n\}\nfunction nurse/)?.[0] || html.match(/function snapView\(\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(snapFn && !snapFn.includes('mar-pill locked') && !snapFn.includes('nurseGuardSlotAction'));
  assert.doesNotMatch(html, /(?:^|\n)\.mar-pill\.locked\{/);
  assert.doesNotMatch(html, /(?:^|\n)\.sheet\.nurse-med-popover\{/);
});

test('Pack A Clinical Duotone icon suite covers all More items & subitems while excluding bottom navigation icons', () => {
  const spriteMatch = html.match(/<svg id="ward-sync-icon-sprite"[\s\S]*?<\/svg>/);
  assert.ok(spriteMatch, '#ward-sync-icon-sprite must exist');
  const sprite = spriteMatch[0];
  const iconPackMatch = html.match(/const WS_ICON_PATHS=\{[\s\S]*?function navIco\(name\)\{[^\n]+\}/);
  assert.ok(iconPackMatch, 'WS_ICON_PATHS through navIco must extract cleanly');

  const ctx = vm.createContext({ Object, String });
  vm.runInContext(
    iconPackMatch[0] + '\nObject.assign(this, { WS_ICON_PACK_IDS, ico, navIco });',
    ctx
  );

  // Every key mapped in WS_ICON_PACK_IDS points to an existing <symbol id="icon-...">
  for (const [key, symId] of Object.entries(ctx.WS_ICON_PACK_IDS)) {
    assert.ok(sprite.includes(`id="icon-${symId}"`), `Missing sprite symbol #icon-${symId} for key ${key}`);
  }

  // Unique icons for previously duplicated or missing More items & subitems
  const wardSym = ctx.WS_ICON_PACK_IDS.ward;
  const fixedSym = ctx.WS_ICON_PACK_IDS.fixedbeds;
  const bdftSetupSym = ctx.WS_ICON_PACK_IDS.bdftSetup;
  const pgSym = ctx.WS_ICON_PACK_IDS.pgrosters;
  const facSym = ctx.WS_ICON_PACK_IDS.facultyrosters;
  const rosSym = ctx.WS_ICON_PACK_IDS.rosters;
  assert.equal(new Set([wardSym, fixedSym, bdftSetupSym, ctx.WS_ICON_PACK_IDS.setup]).size, 4, 'Ward Settings, Fixed Beds, BDFT Settings, and setup gear must use 4 distinct icons');
  assert.equal(new Set([pgSym, facSym, rosSym]).size, 3, 'PG Rosters, Faculty Rosters, and Duty Rosters must use 3 distinct icons');
  assert.notEqual(ctx.WS_ICON_PACK_IDS.myorders, ctx.WS_ICON_PACK_IDS.tasks, 'My Advices must use a dedicated icon distinct from Task Board');

  // Subitems exist cleanly
  for (const subKey of ['bdftSee', 'bdftMake', 'bdftSetup', 'wardInfo', 'wardStructure', 'wardUnits', 'wardBeds', 'wardMapping', 'wardPrefs', 'wardFlagged', 'appStyle', 'appPalette', 'appDensity', 'appFeedback', 'rosterMine', 'rosterAll']) {
    assert.ok(ctx.ico(subKey).includes(`#icon-${ctx.WS_ICON_PACK_IDS[subKey]}`), `Subitem key ${subKey} must render Pack A symbol`);
  }

  // Bottom navigation icons remain untouched & excluded from More rewrites
  assert.equal(ctx.WS_ICON_PACK_IDS.home, 'nav-home');
  assert.equal(ctx.WS_ICON_PACK_IDS.patients, 'nav-patients');
  assert.equal(ctx.WS_ICON_PACK_IDS.more, 'nav-more');
  assert.equal(ctx.WS_ICON_PACK_IDS.ireports, 'intern-reports');
  assert.ok(html.includes('const IV_ICO_R=navIco("ireports");'), 'Intern bottom nav Reports icon must preserve untouched bottom-nav glyph');
  assert.ok(sprite.includes('<symbol id="icon-nav-home" viewBox="0 0 24 24">\n    <!-- Duotone house body -->'), 'Home bottom nav icon must remain unchanged');
  assert.ok(sprite.includes('<symbol id="icon-nav-patients" viewBox="0 0 24 24">\n    <!-- Duotone patient silhouettes -->'), 'Patients bottom nav icon must remain unchanged');
  assert.ok(sprite.includes('<symbol id="icon-nav-more" viewBox="0 0 24 24">\n    <!-- Duotone capsule halo -->'), 'More bottom nav icon must remain unchanged');

  // Every Pack A More/subitem symbol declares stroke="none" on fill/dot elements to prevent parent SVG stroke inheritance artifacts
  const moreSymIds = new Set(
    Object.entries(ctx.WS_ICON_PACK_IDS)
      .filter(([k]) => !['home', 'patients', 'more', 'chevronRight', 'chevronDown', 'ireports'].includes(k))
      .map(([, v]) => v)
  );
  for (const sid of moreSymIds) {
    const m = sprite.match(new RegExp(`<symbol id="icon-${sid}"[\\s\\S]*?<\\/symbol>`));
    assert.ok(m, `Symbol #icon-${sid} must be present`);
    const fillEls = [...m[0].matchAll(/<(?:path|rect|circle|ellipse|polygon)\b[^>]*fill="currentColor"[^>]*>/g)].map((x) => x[0]);
    for (const el of fillEls) {
      assert.ok(el.includes('stroke="none"') || el.includes('stroke="currentColor"'), `Fill shape in #icon-${sid} must set explicit stroke="none" or stroke="currentColor": ${el}`);
    }
  }
});
