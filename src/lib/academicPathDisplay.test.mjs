// AI Academic Path: the "how far from Fastest" line on a route card.
//   npm test        (or: node --test src/lib/academicPathDisplay.test.mjs)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gapToFastest, monthNumber, plural } from './academicPathDisplay.ts';

describe('monthNumber', () => {
  it('turns "Month Year" into a number that sorts and subtracts', () => {
    assert.equal(monthNumber('January 2030') - monthNumber('December 2029'), 1);
    assert.equal(monthNumber('June 2030') - monthNumber('January 2030'), 5);
  });

  it('refuses anything that is not a month and a year', () => {
    assert.equal(monthNumber(null), null);
    assert.equal(monthNumber(''), null);
    assert.equal(monthNumber('Smarch 2030'), null);
    assert.equal(monthNumber('January'), null);
  });
});

describe('gapToFastest', () => {
  it('says "same finish" when the dates match', () => {
    assert.equal(gapToFastest('January 2030', 'January 2030'), 'Same finish as Fastest');
  });

  it('counts months when under a year, in the right direction', () => {
    assert.equal(gapToFastest('June 2030', 'January 2030'), '5 months later than Fastest');
    assert.equal(gapToFastest('August 2029', 'January 2030'), '5 months sooner than Fastest');
    assert.equal(gapToFastest('February 2030', 'January 2030'), '1 month later than Fastest');
  });

  it('counts whole years, and years plus months', () => {
    assert.equal(gapToFastest('January 2031', 'January 2030'), '1 year later than Fastest');
    assert.equal(gapToFastest('January 2029', 'January 2030'), '1 year sooner than Fastest');
    assert.equal(gapToFastest('June 2028', 'January 2030'), '1 year 7 months sooner than Fastest');
    assert.equal(gapToFastest('January 2033', 'January 2031'), '2 years later than Fastest');
  });

  it('says nothing when either date is missing', () => {
    assert.equal(gapToFastest(null, 'January 2030'), null);
    assert.equal(gapToFastest('January 2030', null), null);
  });
});

describe('plural', () => {
  it('only adds an s when the count is not one', () => {
    assert.equal(plural(1, 'semester'), '1 semester');
    assert.equal(plural(0, 'semester'), '0 semesters');
    assert.equal(plural(3, 'Summer round'), '3 Summer rounds');
  });
});
