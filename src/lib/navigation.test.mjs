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
