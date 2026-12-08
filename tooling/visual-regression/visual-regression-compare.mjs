import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const digest = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const metrics = ["x", "y", "w", "h", "scrollWidth", "clientWidth"];
const nonempty = (s) => typeof s === "string" && s.trim().length > 0;

function scenes(doc) {
  assert.equal(doc.schemaVersion, 1);
  assert.ok(nonempty(doc.pluginId) && nonempty(doc.runtime) && nonempty(doc.fixture));
  assert.match(doc.sourceCommit, commit);
  for (const f of ["main.js", "styles.css", "manifest.json"])
    assert.match(doc.artifacts[f], digest);
  assert.ok(Array.isArray(doc.scenes) && doc.scenes.length > 0);
  const rows = new Map();
  for (const scene of doc.scenes) {
    assert.ok(nonempty(scene.id) && !rows.has(scene.id), "Missing or duplicate scene ID");
    assert.ok(["light", "dark"].includes(scene.theme));
    assert.ok(nonempty(scene.platform));
    assert.ok(Number.isFinite(scene.viewport.width) && scene.viewport.width > 0);
    assert.ok(Number.isFinite(scene.viewport.height) && scene.viewport.height > 0);
    assert.ok(Array.isArray(scene.labels) && scene.labels.every((s) => typeof s === "string"));
    assert.ok(Object.keys(scene.elements).length > 0, "Empty scene geometry");
    assert.match(scene.screenshotSha256, digest);
    for (const rect of Object.values(scene.elements)) {
      for (const metric of metrics) assert.ok(Number.isFinite(rect[metric]), "Invalid geometry");
      for (const metric of metrics.slice(2)) assert.ok(rect[metric] >= 0, "Negative dimensions");
    }
    rows.set(scene.id, scene);
  }
  return rows;
}

export function compareVisualEvidence(baseline, candidate, tolerance = 2) {
  assert.ok(
    nonempty(baseline.approval?.reviewedBy) && nonempty(baseline.approval?.reviewedAt),
    "Baseline requires an independent visual approval",
  );
  assert.ok(
    Number.isFinite(tolerance) && tolerance >= 0 && tolerance <= 2,
    "Unreviewed tolerance escalation",
  );
  const before = scenes(baseline),
    after = scenes(candidate);
  for (const key of ["pluginId", "runtime", "fixture"])
    assert.equal(candidate[key], baseline[key], "Incomparable evidence: " + key);
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort(), "Scene coverage differs");
  const regressions = [],
    changedScreenshots = [];
  for (const [id, a] of before) {
    const b = after.get(id);
    for (const key of ["theme", "platform", "viewport"])
      assert.deepEqual(b[key], a[key], id + ": environment differs");
    assert.deepEqual(
      Object.keys(b.elements).sort(),
      Object.keys(a.elements).sort(),
      id + ": geometry coverage differs",
    );
    if (JSON.stringify(a.labels) !== JSON.stringify(b.labels))
      regressions.push({ id, metric: "labels" });
    for (const key of Object.keys(a.elements)) {
      for (const metric of metrics) {
        const delta = b.elements[key][metric] - a.elements[key][metric];
        if (Math.abs(delta) > tolerance) regressions.push({ id, element: key, metric, delta });
      }
    }
    if (a.screenshotSha256 !== b.screenshotSha256) changedScreenshots.push(id);
  }
  return { regressions, changedScreenshots };
}

function loadEvidence(file) {
  const bytes = readFileSync(file);
  const doc = JSON.parse(bytes);
  const directory = realpathSync(path.dirname(file));
  for (const scene of scenes(doc).values()) {
    assert.ok(nonempty(scene.screenshot) && !path.isAbsolute(scene.screenshot));
    const actual = realpathSync(path.resolve(directory, scene.screenshot));
    assert.ok(actual.startsWith(directory + path.sep), "Screenshot outside evidence directory");
    const image = readFileSync(actual);
    assert.ok(
      image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "Expected PNG evidence",
    );
    assert.equal(sha(image), scene.screenshotSha256, "Screenshot bytes differ from evidence");
  }
  return { doc, hash: sha(bytes) };
}

export function evaluateReview(result, review, baselineHash, candidateHash) {
  if (result.regressions.length) return false;
  if (!result.changedScreenshots.length) return true;
  if (!review || !nonempty(review.reviewedBy) || !nonempty(review.reviewedAt)) return false;
  if (review.baselineSha256 !== baselineHash || review.candidateSha256 !== candidateHash)
    return false;
  return (
    Array.isArray(review.approvedSceneIds) &&
    JSON.stringify([...review.approvedSceneIds].sort()) ===
      JSON.stringify([...result.changedScreenshots].sort())
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [baselineFile, candidateFile, reviewFile] = process.argv.slice(2);
    assert.ok(
      baselineFile && candidateFile,
      "Usage: visual-regression-compare.mjs BASELINE.json CANDIDATE.json [REVIEW.json]",
    );
    const baseline = loadEvidence(path.resolve(baselineFile));
    const candidate = loadEvidence(path.resolve(candidateFile));
    const result = compareVisualEvidence(baseline.doc, candidate.doc);
    const review = reviewFile ? JSON.parse(readFileSync(reviewFile, "utf8")) : null;
    const passed = evaluateReview(result, review, baseline.hash, candidate.hash);
    console.log(
      JSON.stringify(
        { ...result, baselineSha256: baseline.hash, candidateSha256: candidate.hash, passed },
        null,
        2,
      ),
    );
    if (!passed) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
