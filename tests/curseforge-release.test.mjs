import assert from "node:assert/strict";
import test from "node:test";
import { releaseInfo, submit } from "../scripts/curseforge-release.mjs";

const candidate = { version: "0.0.81", changelog: "Clearer dungeon markers." };
const token = "test-token";
const zip = new Blob(["fixture"], { type: "application/zip" });
const versions = [{ name: "1.60.1", gameVersionTypeID: 88568, id: 17053 }];

test("only the matching addon tag determines the release channel", () => {
  assert.equal(releaseInfo("0.0.81", "addon-v0.0.81").channel, "release");
  for (const channel of ["alpha", "beta"]) {
    const version = `0.0.81-${channel}.1`;
    assert.equal(releaseInfo(version, `addon-v${version}`).channel, channel);
  }
  for (const tag of ["v0.0.81", "addon-v0.0.80", "addon-v0.0.81-beta.1"]) {
    assert.throws(() => releaseInfo("0.0.81", tag), /tag/i);
  }
  assert.throws(() => releaseInfo("../file"), /version/i);
});

test("a preview checks the Forever version without submitting a file", async () => {
  const calls = [];
  const request = async (url, options) => {
    calls.push(url);
    assert.equal(options.headers["X-Api-Token"], token);
    assert.equal(options.redirect, "error");
    return Response.json(versions);
  };
  const result = await submit({ ...candidate, zip, token, request });
  assert.deepEqual(calls, ["https://wow.curseforge.com/api/game/versions"]);
  assert.match(result, /preview/i);
});

test("a release sends exactly the addon ZIP and Forever metadata to the project's upload API", async () => {
  const calls = [];
  const request = async (url, options) => {
    calls.push(url);
    if (calls.length === 1) return Response.json(versions);
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["X-Api-Token"], token);
    const metadata = JSON.parse(options.body.get("metadata"));
    assert.deepEqual(metadata.gameVersions, [17053]);
    assert.equal(metadata.changelog, candidate.changelog);
    assert.equal(metadata.releaseType, "release");
    const file = options.body.get("file");
    assert.equal(file.name, "QuestRelay-0.0.81-Forever.zip");
    assert.equal(await file.text(), "fixture");
    return Response.json({ id: 123 });
  };
  const result = await submit({ ...candidate, zip, token, request, tag: "addon-v0.0.81", publish: true });
  assert.equal(calls[1], "https://wow.curseforge.com/api/projects/1855798/upload-file");
  assert.match(result, /123/);
});

test("invalid release inputs and ambiguous game versions stop ahead of upload", async () => {
  const request = async () => { throw new Error("unexpected HTTP request"); };
  await assert.rejects(submit({ ...candidate, zip, token, request, publish: true }), /tag/i);
  await assert.rejects(submit({ ...candidate, zip, request }), /token/i);
  for (const list of [[], [...versions, ...versions]]) {
    const lookupOnly = async (url) => {
      assert.match(url, /game\/versions$/);
      return Response.json(list);
    };
    await assert.rejects(submit({ ...candidate, zip, token, request: lookupOnly, tag: "addon-v0.0.81", publish: true }), /Forever/);
  }
});
