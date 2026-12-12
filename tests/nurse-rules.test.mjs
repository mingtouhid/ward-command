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
  html.match(/function bdftNormDoctorName\(name\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftDocInitials\(name\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftCanonicalBatch\(value\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftGetResidentBatch\(r\)\{[\s\S]*?\n\}/)?.[0],
  html.match(/function bdftGetResidentShort\(r\)\{[\s\S]*?\n\}/)?.[0]
];
assert.ok(helperSnips.every(Boolean), 'All role and custom-frequency helpers must be extractable from index.html');

const ctx = { Date, Math, Set, Map, Array, Object, String, Number, Boolean, RegExp };
vm.createContext(ctx);
vm.runInContext(m[1] + '\n' + helperSnips.join('\n'), ctx);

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
  bdftNormDoctorName,
  bdftDocInitials,
  bdftCanonicalBatch,
  bdftGetResidentBatch,
  bdftGetResidentShort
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
