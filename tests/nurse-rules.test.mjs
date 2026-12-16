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
