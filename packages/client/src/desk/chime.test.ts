import { afterEach, expect, it, vi } from "vitest";

import { chime } from "./chime.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("plays two notes, the second higher, and stops both", () => {
  const notes: { frequency: { value: number }; stop: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal(
    "AudioContext",
    class {
      currentTime = 0;
      destination = {};
      resume = () => Promise.resolve();
      createOscillator() {
        const note = {
          frequency: { value: 0 },
          connect: (next: unknown) => next,
          start: vi.fn(),
          stop: vi.fn(),
        };
        notes.push(note);
        return note;
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
    },
  );

  chime();

  expect(notes).toHaveLength(2);
  expect(notes[1]!.frequency.value).toBeGreaterThan(notes[0]!.frequency.value);
  expect(notes.every(({ stop }) => stop.mock.calls.length === 1)).toBe(true);
});
