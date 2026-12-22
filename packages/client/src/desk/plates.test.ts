import { expect, it } from "vitest";

import { platesFor } from "./plates.ts";

it.each([
  [0, []],
  [4, [1, 1, 1, 1]],
  [47, [25, 20, 1, 1]],
  [66, [25, 25, 15, 1]],
])("loads %i as %j", (count, plates) => {
  expect(platesFor(count)).toEqual(plates);
});
