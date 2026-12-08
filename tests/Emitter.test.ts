import { describe, expect, it, vi } from 'vitest';
import { Emitter } from '../src/shared/Emitter';

interface Events {
  saved: string;
  closed: void;
}

describe('Emitter', () => {
  it('delivers the payload to every listener of an event', () => {
    const emitter = new Emitter<Events>();
    const first = vi.fn();
    const second = vi.fn();
    emitter.on('saved', first);
    emitter.on('saved', second);

    emitter.emit('saved', 'file.txt');

    expect(first).toHaveBeenCalledWith('file.txt');
    expect(second).toHaveBeenCalledWith('file.txt');
  });

  it('does not deliver other events', () => {
    const emitter = new Emitter<Events>();
    const listener = vi.fn();
    emitter.on('closed', listener);

    emitter.emit('saved', 'file.txt');

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops delivering after the returned unsubscribe is called', () => {
    const emitter = new Emitter<Events>();
    const listener = vi.fn();
    const unsubscribe = emitter.on('saved', listener);

    unsubscribe();
    emitter.emit('saved', 'file.txt');

    expect(listener).not.toHaveBeenCalled();
  });

  it('lets a listener unsubscribe itself while the event is being delivered', () => {
    const emitter = new Emitter<Events>();
    const later = vi.fn();
    const unsubscribe = emitter.on('saved', () => unsubscribe());
    emitter.on('saved', later);

    emitter.emit('saved', 'file.txt');

    expect(later).toHaveBeenCalledTimes(1);
  });

  it('removes all listeners at once', () => {
    const emitter = new Emitter<Events>();
    const listener = vi.fn();
    emitter.on('saved', listener);

    emitter.removeAll();
    emitter.emit('saved', 'file.txt');

    expect(listener).not.toHaveBeenCalled();
  });
});
