// Internship Verification System: pure workflow and verification rules (spec §5, §8).
const workflow = require('../services/internshipWorkflow');
const rules = require('../services/internshipRules');
const { DEFAULT_POLICY } = require('../models/InternshipPolicy');
const storage = require('../services/internshipStorage');

const policy = { ...DEFAULT_POLICY, holidays: ['2026-10-06'] };
const internship = { startDate: new Date('2026-09-01'), endDate: new Date('2026-11-29'), expectedHours: 300, status: 'Active', companyContact: { name: 'A', email: 'a@b.co' } };
const today = rules.parseDateOnly('2026-12-01');
const entry = (overrides = {}) => ({ workDate: '2026-09-14', startTime: '09:00', endTime: '17:00', breakMinutes: 60, workMode: 'On-site', ...overrides });

describe('status lifecycle', () => {
  it('follows Draft > Submitted > Coordinator Review > Active > Final Review > Completed', () => {
    let status = 'Draft';
    status = workflow.assertTransition('submit', status, 'Student');
    status = workflow.assertTransition('startReview', status, 'Coordinator');
    status = workflow.assertTransition('approve', status, 'Coordinator');
    status = workflow.assertTransition('submitFinal', status, 'Student');
    status = workflow.assertTransition('complete', status, 'Coordinator');
    expect(status).toBe('Completed');
  });

  it('refuses to skip approval stages', () => {
    expect(() => workflow.assertTransition('approve', 'Submitted', 'Coordinator')).toThrow(/cannot move to Active/);
    expect(() => workflow.assertTransition('complete', 'Active', 'Coordinator')).toThrow(/cannot move to Completed/);
    expect(() => workflow.assertTransition('submitFinal', 'Coordinator Review', 'Student')).toThrow();
  });

  it('refuses the wrong role with a 403', () => {
    try {
      workflow.assertTransition('approve', 'Coordinator Review', 'Advisor');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err.status).toBe(403);
    }
    expect(() => workflow.assertTransition('complete', 'Final Review', 'Administrator')).toThrow(/Coordinator/);
  });

  it('sends a final-stage evidence request back to Active', () => {
    expect(workflow.assertTransition('requestEvidence', 'Final Review', 'Coordinator')).toBe('Active');
  });
});

describe('hour calculation and validation', () => {
  it('calculates hours on the server from times and break', () => {
    expect(rules.computeMinutes({ startTime: '09:00', endTime: '17:30', breakMinutes: 30 }).minutes).toBe(480);
  });

  it.each([
    [{ endTime: '08:00' }, /after the start time/],
    [{ breakMinutes: 480 }, /no working time/],
    [{ breakMinutes: -5 }, /Break minutes/],
    [{ startTime: '9am' }, /HH:MM/],
  ])('rejects impossible durations %o', (overrides, message) => {
    expect(() => rules.validateHourEntry({ entry: entry(overrides), internship, policy, today })).toThrow(message);
  });

  it('rejects dates outside the approved period and in the future', () => {
    expect(() => rules.validateHourEntry({ entry: entry({ workDate: '2026-08-31' }), internship, policy, today })).toThrow(/outside the approved internship period/);
    const live = { ...internship, endDate: new Date('2026-12-31') };
    expect(() => rules.validateHourEntry({ entry: entry({ workDate: '2026-12-02' }), internship: live, policy, today })).toThrow(/already happened/);
  });

  it('applies the weekend, holiday and remote-work policy', () => {
    // 2026-09-18 is a Friday.
    expect(() => rules.validateHourEntry({ entry: entry({ workDate: '2026-09-18' }), internship, policy, today })).toThrow(/weekend/);
    expect(rules.validateHourEntry({ entry: entry({ workDate: '2026-09-18' }), internship, policy: { ...policy, countWeekends: true }, today }).minutes).toBe(420);
    expect(() => rules.validateHourEntry({ entry: entry({ workDate: '2026-10-06' }), internship, policy, today })).toThrow(/holiday/);
    expect(() => rules.validateHourEntry({ entry: entry({ workMode: 'Remote' }), internship, policy: { ...policy, countRemoteWork: false }, today })).toThrow(/remote/);
  });

  it('rejects overlapping entries and days over the daily maximum', () => {
    const sameDayLogs = [{ startTime: '08:00', endTime: '10:00', minutes: 120 }];
    expect(() => rules.validateHourEntry({ entry: entry(), internship, policy, today, sameDayLogs })).toThrow(/overlaps your 08:00–10:00/);
    const adjacent = [{ startTime: '17:00', endTime: '21:00', minutes: 240 }];
    expect(() => rules.validateHourEntry({ entry: entry(), internship, policy, today, sameDayLogs: adjacent })).toThrow(/at most 10 hours/);
  });
});

describe('verified totals, flags and completion checks', () => {
  const logs = [
    { status: 'Approved', minutes: 600, workDate: new Date('2026-09-02') },
    { status: 'Submitted', minutes: 300, workDate: new Date('2026-09-03'), createdAt: new Date('2026-11-01') },
    { status: 'Rejected', minutes: 120, workDate: new Date('2026-09-04') },
  ];

  it('counts only approved entries as verified', () => {
    const summary = rules.summarizeHours(logs, policy, internship);
    expect(summary).toMatchObject({ approvedHours: 10, pendingHours: 5, rejectedHours: 2, pendingLogs: 1 });
  });

  it('needs a periodic report for every interval except the last', () => {
    expect(rules.expectedPeriodicReports(internship, policy)).toBe(2);
  });

  it('flags missing reports, insufficient hours and overdue reviews', () => {
    const codes = rules.computeFlags({ internship, logs, reports: [], policy, today }).map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(['missing-report', 'insufficient-hours', 'review-overdue']));
  });

  it('does not flag a covered reporting window', () => {
    const reports = [
      { kind: 'Periodic', status: 'Submitted', periodStart: new Date('2026-09-01'), periodEnd: new Date('2026-09-30') },
      { kind: 'Periodic', status: 'Approved', periodStart: new Date('2026-10-01'), periodEnd: new Date('2026-10-30') },
    ];
    const codes = rules.computeFlags({ internship, logs, reports, policy, today }).map((f) => f.code);
    expect(codes).not.toContain('missing-report');
  });

  it('blocks completion until hours, reports, documents and the recommendation are present', () => {
    const checks = rules.completionChecks({ internship, logs, reports: [], documents: [], policy });
    expect(checks.filter((c) => !c.met).map((c) => c.key)).toEqual(
      ['hours', 'pending-hours', 'periodic-reports', 'final-report', 'registration-document', 'completion-document', 'recommendation']
    );
  });
});

describe('upload inspection', () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF');
  it('accepts a plain PDF and records its hash', () => {
    const meta = storage.inspectUpload({ buffer: pdf, mimeType: 'application/pdf', fileName: '../../offer letter.pdf', maxBytes: 1e6 });
    expect(meta.originalName).toBe('offer letter.pdf');
    expect(meta.sha256).toHaveLength(64);
  });

  it('rejects disguised, oversized, unsupported and scripted files', () => {
    expect(() => storage.inspectUpload({ buffer: Buffer.from('MZ binary'), mimeType: 'application/pdf', fileName: 'x.pdf', maxBytes: 1e6 })).toThrow(/real PDF/);
    expect(() => storage.inspectUpload({ buffer: pdf, mimeType: 'application/pdf', fileName: 'x.pdf', maxBytes: 10 })).toThrow(/limit/);
    expect(() => storage.inspectUpload({ buffer: pdf, mimeType: 'application/zip', fileName: 'x.zip', maxBytes: 1e6 })).toThrow(/PDF, PNG or JPEG/);
    const scripted = Buffer.from('%PDF-1.4\n<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>');
    expect(() => storage.inspectUpload({ buffer: scripted, mimeType: 'application/pdf', fileName: 'x.pdf', maxBytes: 1e6 })).toThrow(/scripts/);
  });
});
