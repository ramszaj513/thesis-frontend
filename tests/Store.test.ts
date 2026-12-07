import { describe, expect, it, vi } from 'vitest';
import { Store } from '../src/renderer/src/state/Store';

interface Counter {
  count: number;
  label: string;
}

const initial: Counter = { count: 0, label: 'start' };

describe('Store', () => {
  it('merges a partial update into the current state', () => {
    const store = new Store(initial);

    store.update({ count: 5 });

    expect(store.get()).toEqual({ count: 5, label: 'start' });
  });

  it('accepts an update computed from the current state', () => {
    const store = new Store(initial);

    store.update((state) => ({ count: state.count + 1 }));
    store.update((state) => ({ count: state.count + 1 }));

    expect(store.get().count).toBe(2);
  });

  it('never mutates the previous state object', () => {
    const store = new Store(initial);

    store.update({ count: 1 });

    expect(initial.count).toBe(0);
  });

  it('calls a new subscriber immediately with the current state', () => {
    const store = new Store(initial);
    const listener = vi.fn();

    store.subscribe(listener);

    expect(listener).toHaveBeenCalledWith(initial, initial);
  });

  it('passes the new and the previous state on every update', () => {
    const store = new Store(initial);
    const listener = vi.fn();
    store.subscribe(listener);

    store.update({ label: 'next' });

    expect(listener).toHaveBeenLastCalledWith({ count: 0, label: 'next' }, initial);
  });

  it('stops notifying after unsubscribing', () => {
    const store = new Store(initial);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.update({ count: 1 });

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
