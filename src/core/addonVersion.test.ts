import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { GUIDE_ADDON_VERSION } from "./addon";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

it("keeps the app's addon version in step with the addon itself", () => {
  const toc = read("addon/QuestRelay_Guide/QuestRelay_Guide.toc").match(/^## Version: (\S+)/m)?.[1];
  const core = read("addon/QuestRelay_Guide/Core.lua").match(/^QuestRelay\.VERSION = "([^"]+)"/m)?.[1];
  expect(toc).toBe(GUIDE_ADDON_VERSION);
  expect(core).toBe(GUIDE_ADDON_VERSION);
});
