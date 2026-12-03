import { doseTimes } from './dose-times';

describe('doseTimes', () => {
  it.each([
    ['1-0-1', ['08:00', '21:00']],
    ['1 - 1 - 1', ['08:00', '14:00', '21:00']],
    ['0-0-1 after food', ['21:00']],
    ['½-0-½', ['08:00', '21:00']],
    ['1-1-1-1', ['08:00', '14:00', '18:00', '21:00']],
    ['Twice daily', ['08:00', '20:00']],
    ['BD', ['08:00', '20:00']],
    ['TDS', ['08:00', '14:00', '21:00']],
    ['Once daily', ['08:00']],
    ['Once daily at bedtime', ['21:00']],
    ['QID', ['08:00', '13:00', '18:00', '22:00']],
  ])('%s', (text, times) => expect(doseTimes(text)).toEqual(times));

  it.each([
    'SOS',
    'as needed',
    'once a week',
    'every other day',
    '',
    'per chart',
    null,
  ])('sets no reminder times for %s', (text) =>
    expect(doseTimes(text)).toEqual([]),
  );
});
