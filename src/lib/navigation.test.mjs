import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupedNavItems, visibleNavItems } from './navigation.ts';

describe('Meetings navigation', () => {
  it('shows Meetings under Studies for Advising Students, not Schedule', () => {
    const sections = groupedNavItems(visibleNavItems('Student', 'Advising Student'));
    const studies = sections.find(({ group }) => group === 'Studies');
    const schedule = sections.find(({ group }) => group === 'Schedule');

    assert.ok(studies?.items.some(({ to }) => to === '/meetings'));
    assert.ok(!schedule?.items.some(({ to }) => to === '/meetings'));
  });
});

describe('AI Academic Path navigation', () => {
  for (const studentType of ['Normal Student', 'Advising Student']) {
    it(`shows AI Academic Path to ${studentType}s`, () => {
      const items = visibleNavItems('Student', studentType);
      assert.ok(items.some(({ to }) => to === '/academic-path'));
    });
  }

  it('does not show AI Academic Path to staff', () => {
    for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
      assert.ok(!visibleNavItems(role).some(({ to }) => to === '/academic-path'));
    }
  });
});

describe('Group Projects navigation', () => {
  it('shows Group Projects under Studies for every role and both student types', () => {
    for (const studentType of ['Normal Student', 'Advising Student']) {
      const sections = groupedNavItems(visibleNavItems('Student', studentType));
      const studies = sections.find(({ group }) => group === 'Studies');
      assert.ok(studies?.items.some(({ to }) => to === '/projects'));
    }
    for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
      const sections = groupedNavItems(visibleNavItems(role));
      const studies = sections.find(({ group }) => group === 'Studies');
      assert.ok(studies?.items.some(({ to }) => to === '/projects'));
    }
  });
});
