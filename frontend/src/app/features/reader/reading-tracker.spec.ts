import { DWELL_MS, ReadingTracker } from './reading-tracker';

describe('ReadingTracker', () => {
  const DAY = '2026-12-01';
  let time: number;
  let tracker: ReadingTracker;
  const wait = (ms: number) => (time += ms);

  beforeEach(() => {
    time = new Date(2026, 11, 1, 12).getTime();
    tracker = new ReadingTracker(() => time);
  });

  it('counts a page only after five seconds on screen', () => {
    tracker.show({ from: 0, to: 0.1 });
    wait(DWELL_MS - 1);
    tracker.show({ from: 0.1, to: 0.2 });
    wait(DWELL_MS);
    tracker.show({ from: 0.5, to: 0.6 });

    expect(tracker.drain()).toEqual([{ from: 0.1, to: 0.2, day: DAY }]);
  });

  it('delivers the page still on screen once it has been read, and only once', () => {
    tracker.show({ from: 0, to: 0.1 });
    expect(tracker.hasRead).toBeFalse();
    wait(DWELL_MS);

    expect(tracker.drain()).toEqual([{ from: 0, to: 0.1, day: DAY }]);
    expect(tracker.hasRead).toBeTrue();
    wait(DWELL_MS);
    tracker.show(null);
    expect(tracker.drain()).toEqual([]);
  });

  it('does not restart the count when the same page is reported again', () => {
    tracker.show({ from: 0, to: 0.1 });
    wait(3000);
    tracker.show({ from: 0, to: 0.1 });
    wait(2000);

    expect(tracker.drain()).toHaveSize(1);
  });

  it('does not count the time the tab is hidden', () => {
    tracker.show({ from: 0, to: 0.1 });
    wait(2000);
    tracker.pause();
    wait(60_000);
    expect(tracker.drain()).toEqual([]);

    tracker.resume();
    wait(DWELL_MS - 2001);
    expect(tracker.drain()).toEqual([]);
    wait(1);
    expect(tracker.drain()).toHaveSize(1);
  });

  it('joins consecutive pages and keeps each day apart', () => {
    for (const [from, to] of [[0.2, 0.3], [0.1, 0.2], [0, 0.1]]) {
      tracker.show({ from, to });
      wait(DWELL_MS);
    }
    tracker.show(null);
    time = new Date(2026, 11, 2, 0, 5).getTime();
    tracker.show({ from: 0.3, to: 0.4 });
    wait(DWELL_MS);

    expect(tracker.drain()).toEqual([
      { from: 0, to: 0.3, day: DAY },
      { from: 0.3, to: 0.4, day: '2026-12-02' }
    ]);
  });

  it('ignores empty stretches', () => {
    tracker.show({ from: 0.4, to: 0.4 });
    wait(DWELL_MS);

    expect(tracker.drain()).toEqual([]);
  });
});
