import { draftTransitions, packSteps, unpackSelected, unpackSteps } from '../draft';

describe('draft wire format', () => {
  it('round-trips a staged turn, including the bar and bearing off', () => {
    const steps = [
      { from: 24, to: 20 },
      { from: 5, to: -1 },
      { from: 12, to: 9 },
      { from: 9, to: 6 },
    ];
    expect(packSteps(steps)).toBe('24:20,5:-1,12:9,9:6');
    expect(unpackSteps(packSteps(steps))).toEqual(steps);
  });

  it('treats an empty draft as no steps', () => {
    expect(packSteps([])).toBe('');
    expect(unpackSteps('')).toEqual([]);
  });

  it('ignores anything malformed rather than guessing', () => {
    for (const bad of [undefined, null, 7, 'abc', '1:2,', '1:2;3:4', '1:2,3:4,5:6,7:8,9:10', '100:2']) {
      expect(unpackSteps(bad)).toEqual([]);
    }
  });
});

describe('draft transitions', () => {
  const a = { from: 12, to: 9 };
  const b = { from: 9, to: 6 };
  const c = { from: 23, to: 20 };

  it('plays new steps forward', () => {
    const t = draftTransitions([a], [a, b]);
    expect(t).toEqual([{ step: b, reverse: false, before: [a], after: [a, b] }]);
  });

  it('shows an undo as the checker going back', () => {
    const t = draftTransitions([a, b], [a]);
    expect(t).toEqual([{ step: b, reverse: true, before: [a, b], after: [a] }]);
  });

  it('undoes to the shared prefix, last step first, then plays the new line', () => {
    const t = draftTransitions([a, b], [c]);
    expect(t.map((x) => [x.step, x.reverse])).toEqual([
      [b, true],
      [a, true],
      [c, false],
    ]);
    expect(t[2].before).toEqual([]);
  });

  it('has nothing to show for an unchanged draft', () => {
    expect(draftTransitions([a, b], [a, b])).toEqual([]);
  });
});

describe('selected point on the wire', () => {
  it('accepts a point or the bar and rejects everything else', () => {
    expect(unpackSelected(0)).toBe(0);
    expect(unpackSelected(24)).toBe(24);
    for (const bad of [-1, 25, 1.5, '3', null, undefined]) expect(unpackSelected(bad)).toBeNull();
  });
});
