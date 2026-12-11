const {
  computeAutofillPlan,
  applyCoordinatorOverride,
  buildNoticeStatusForStudent,
} = require('../services/projectAutofillService');

const makeStudents = (count) =>
  Array.from({ length: count }, (_, i) => ({
    _id: `s${i + 1}`,
    fullName: `Student ${i + 1}`,
    studentId: `64-1000${i + 1}`,
    email: `s${i + 1}@student.guc.edu.eg`,
    major: 'Computer Science',
  }));

const makeTeam = (id, name, memberIds, extra = {}) => ({
  _id: id,
  name,
  visibility: 'Public',
  leaderId: memberIds[0],
  members: memberIds.map((studentId) => ({ studentId })),
  status: 'Active',
  acceptedUnderMin: false,
  origin: 'student',
  ...extra,
});

describe('projectAutofillService', () => {
  it('merges a smaller incomplete team into a larger incomplete team and keeps the larger leader', () => {
    const enrolledStudents = makeStudents(4);
    const project = { minTeamSize: 3, maxTeamSize: 4, autofillEnabled: true, autofillSeed: 'seed-1' };
    const teams = [
      makeTeam('t1', 'BigTwo', ['s1', 's2']),
      makeTeam('t2', 'SoloOne', ['s3']),
    ];

    const plan = computeAutofillPlan({ project, teams, enrolledStudents, autofillOptIns: [{ studentId: 's4' }] });
    const big = plan.teams.find((t) => t.id === 't1');
    const solo = plan.teams.find((t) => t.id === 't2');

    expect(big.proposedAction).toBe('receive_merge');
    expect(big.leaderId).toBe('s1');
    expect(big.memberIds).toEqual(expect.arrayContaining(['s1', 's2', 's3', 's4']));
    expect(solo.proposedAction).toBe('merge_into');
    expect(solo.mergeTargetTeamId).toBe('t1');
    expect(solo.memberIds).toHaveLength(0);
    expect(plan.unassignedStudentIds).toHaveLength(0);
  });

  it('randomly selects the surviving leader when two equal-sized incomplete teams merge (stable per seed)', () => {
    const enrolledStudents = makeStudents(4);
    const project = { minTeamSize: 3, maxTeamSize: 4, autofillEnabled: true };
    const teams = [
      makeTeam('t1', 'Alpha', ['s1', 's2']),
      makeTeam('t2', 'Beta', ['s3', 's4']),
    ];

    const winners = new Set();
    for (let i = 0; i < 20; i += 1) {
      const plan = computeAutofillPlan({ project, teams, enrolledStudents, randomSeed: `try-${i}` });
      const surviving = plan.teams.find((t) => t.memberIds.length === 4);
      expect(surviving).toBeTruthy();
      expect(surviving.leaderSelectionReason).toMatch(/randomly selected/i);
      winners.add(surviving.id);
    }
    // Across 20 distinct seeds both Alpha and Beta should be picked at least once.
    expect(winners.size).toBe(2);

    // Same seed is deterministic across reloads during the 1-day notice.
    const run1 = computeAutofillPlan({ project, teams, enrolledStudents, randomSeed: 'fixed-seed' });
    const run2 = computeAutofillPlan({ project, teams, enrolledStudents, randomSeed: 'fixed-seed' });
    expect(run1.teams.find((t) => t.memberIds.length === 4).id).toBe(run2.teams.find((t) => t.memberIds.length === 4).id);
  });

  it('never merges two incomplete teams whose combined size exceeds maxTeamSize', () => {
    const enrolledStudents = makeStudents(6);
    const project = { minTeamSize: 4, maxTeamSize: 5, autofillEnabled: true, autofillSeed: 'cap-seed' };
    const teams = [
      makeTeam('t1', 'ThreeA', ['s1', 's2', 's3']),
      makeTeam('t2', 'ThreeB', ['s4', 's5', 's6']),
    ];

    const plan = computeAutofillPlan({ project, teams, enrolledStudents });
    // Combined is 6 > max 5, so they cannot merge whole; smallest/tie breaks up or warns without exceeding maxTeamSize.
    for (const t of plan.teams) {
      expect(t.memberIds.length).toBeLessThanOrEqual(5);
    }
    expect(plan.teams.some((t) => t.proposedAction === 'merge_into')).toBe(false);
  });

  it('prioritizes filling incomplete teams with unassigned students before filling valid teams', () => {
    const enrolledStudents = makeStudents(6);
    const project = { minTeamSize: 3, maxTeamSize: 5, autofillEnabled: true, autofillSeed: 'prio-seed' };
    const teams = [
      makeTeam('t1', 'AlphaValid', ['s1', 's2', 's3']), // alphabetically first, already meets min 3, has 2 spare seats
      makeTeam('t2', 'ZetaIncomplete', ['s4', 's5']),   // under min 3 -> MUST receive s6 first!
    ];

    const plan = computeAutofillPlan({
      project,
      teams,
      enrolledStudents,
      autofillOptIns: [{ studentId: 's6', optedInAt: new Date(1000) }],
    });

    const incomplete = plan.teams.find((t) => t.id === 't2');
    const valid = plan.teams.find((t) => t.id === 't1');
    expect(incomplete.memberIds).toContain('s6');
    expect(incomplete.memberIds).toHaveLength(3);
    expect(valid.memberIds).toHaveLength(3);
  });

  it('breaks up the smallest still-incomplete team first and redistributes its members into larger teams', () => {
    const enrolledStudents = makeStudents(8);
    const project = { minTeamSize: 3, maxTeamSize: 4, autofillEnabled: true, autofillSeed: 'breakup-seed' };
    // t1 (3) and t2 (3) are valid with 1 seat each; t3 (2) cannot merge with any incomplete team (it's the only one)
    // -> t3 breaks up and distributes s7 and s8 into t1 and t2!
    const teams = [
      makeTeam('t1', 'TeamOne', ['s1', 's2', 's3']),
      makeTeam('t2', 'TeamTwo', ['s4', 's5', 's6']),
      makeTeam('t3', 'TinyPair', ['s7', 's8']),
    ];

    const plan = computeAutofillPlan({ project, teams, enrolledStudents });
    const tiny = plan.teams.find((t) => t.id === 't3');
    const t1 = plan.teams.find((t) => t.id === 't1');
    const t2 = plan.teams.find((t) => t.id === 't2');

    expect(tiny.proposedAction).toBe('break_up');
    expect(tiny.memberIds).toHaveLength(0);
    expect(t1.memberIds).toHaveLength(4);
    expect(t2.memberIds).toHaveLength(4);

    // Students in TinyPair see exact breakup notice status + destination team.
    const fateS7 = buildNoticeStatusForStudent(plan, 's7');
    expect(fateS7.kind).toBe('breaking_up');
    expect(fateS7.finalTeamId).toBeTruthy();
    expect(fateS7.headline).toMatch(/TinyPair will be broken up/);
  });

  it('produces a manual review snapshot without merging or filling when autofillEnabled is false', () => {
    const enrolledStudents = makeStudents(5);
    const project = { minTeamSize: 3, maxTeamSize: 4, autofillEnabled: false };
    const teams = [
      makeTeam('t1', 'SmallA', ['s1', 's2']),
      makeTeam('t2', 'SmallB', ['s3']),
    ];

    const plan = computeAutofillPlan({ project, teams, enrolledStudents });
    expect(plan.autofillEnabled).toBe(false);
    expect(plan.memberMoves).toHaveLength(0);
    expect(plan.unassignedStudentIds).toEqual(['s4', 's5']);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });

  it('allows Coordinator to accept a small team slated for breakup and recalculates cleanly', () => {
    const enrolledStudents = makeStudents(8);
    const project = { minTeamSize: 3, maxTeamSize: 4, autofillEnabled: true, autofillSeed: 'override-seed' };
    const teams = [
      makeTeam('t1', 'TeamOne', ['s1', 's2', 's3']),
      makeTeam('t2', 'TeamTwo', ['s4', 's5', 's6']),
      makeTeam('t3', 'TinyPair', ['s7', 's8']),
    ];

    project.proposedPlan = computeAutofillPlan({ project, teams, enrolledStudents });
    expect(project.proposedPlan.teams.find((t) => t.id === 't3').proposedAction).toBe('break_up');

    const { plan } = applyCoordinatorOverride({
      project,
      teams,
      enrolledStudents,
      autofillOptIns: [],
      command: { action: 'accept_small', teamId: 't3' },
      actorId: 'coord-1',
    });

    const tiny = plan.teams.find((t) => t.id === 't3');
    expect(tiny.acceptedUnderMin).toBe(true);
    expect(tiny.proposedAction).toBe('accept_small');
    expect(tiny.memberIds).toEqual(['s7', 's8']);
    expect(buildNoticeStatusForStudent(plan, 's7').kind).toBe('accepted_small');
  });
});
