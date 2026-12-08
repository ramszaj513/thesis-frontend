import { describe, expect, it } from 'vitest';
import { fileNameOf, formatClock, formatEventPosition, formatNumber } from '../src/renderer/src/util/format';
import { makeEvents } from './helpers/fixtures';

describe('formatEventPosition', () => {
  const event = makeEvents(8)[6]!;

  it('shows measures and beats counted from one', () => {
    expect(formatEventPosition(event)).toBe('Measure 2, beat 3');
  });

  it('has a short form', () => {
    expect(formatEventPosition(event, true)).toBe('m. 2, beat 3');
  });

  it('shows a dash when there is no event', () => {
    expect(formatEventPosition(undefined)).toBe('—');
  });

  it('shows beats that fall between whole beats', () => {
    expect(formatEventPosition({ ...event, offsetInMeasureQ: 1.5 })).toBe('Measure 2, beat 2.5');
  });
});

describe('formatNumber', () => {
  it.each([
    [1, '1'],
    [2.5, '2.5'],
    [1 / 3, '0.33'],
    [2.999, '3'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatNumber(value)).toBe(expected);
  });
});

describe('formatClock', () => {
  it.each([
    [0, '00:00'],
    [9.9, '00:09'],
    [75, '01:15'],
    [3600, '60:00'],
    [-4, '00:00'],
  ])('formats %s seconds as %s', (seconds, expected) => {
    expect(formatClock(seconds)).toBe(expected);
  });
});

describe('fileNameOf', () => {
  it.each([
    ['/home/kuba/scores/piece.musicxml', 'piece.musicxml'],
    ['C:\\Users\\Kuba\\take.wav', 'take.wav'],
    ['piece.xml', 'piece.xml'],
  ])('takes the file name from %s', (path, expected) => {
    expect(fileNameOf(path)).toBe(expected);
  });
});
