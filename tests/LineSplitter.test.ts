import { describe, expect, it } from 'vitest';
import { LineSplitter } from '../src/main/backend/LineSplitter';

function collect() {
  const lines: string[] = [];
  const splitter = new LineSplitter((line) => lines.push(line));
  return { lines, splitter };
}

describe('LineSplitter', () => {
  it('emits every complete line', () => {
    const { lines, splitter } = collect();

    splitter.push('{"id":1}\n{"id":2}\n');

    expect(lines).toEqual(['{"id":1}', '{"id":2}']);
  });

  it('waits for the rest of a line that is split across chunks', () => {
    const { lines, splitter } = collect();

    splitter.push('{"method":"tra');
    expect(lines).toEqual([]);

    splitter.push('cking.position"}\n');
    expect(lines).toEqual(['{"method":"tracking.position"}']);
  });

  it('accepts Windows line endings', () => {
    const { lines, splitter } = collect();

    splitter.push('first\r\nsecond\r\n');

    expect(lines).toEqual(['first', 'second']);
  });

  it('skips empty lines', () => {
    const { lines, splitter } = collect();

    splitter.push('\n\nonly\n\r\n');

    expect(lines).toEqual(['only']);
  });

  it('decodes characters whose bytes arrive in different chunks', () => {
    const { lines, splitter } = collect();
    const bytes = Buffer.from('zażółć gęślą jaźń\n', 'utf8');

    splitter.push(bytes.subarray(0, 3));
    splitter.push(bytes.subarray(3));

    expect(lines).toEqual(['zażółć gęślą jaźń']);
  });

  it('emits the last line on end even without a trailing newline', () => {
    const { lines, splitter } = collect();
    splitter.push('done');

    splitter.end();

    expect(lines).toEqual(['done']);
  });
});
