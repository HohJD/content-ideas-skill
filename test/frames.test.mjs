import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/frames.mjs", import.meta.url));
const inspect = (path, directory, env) => spawnSync(process.execPath, [script, path, directory], { encoding: "utf8", env });
const available = ["ffprobe", "ffmpeg"].every((tool) => spawnSync(tool, ["-version"]).status === 0);

test("local files only, with actionable failures for missing tools", () => {
  assert.equal(inspect("https://example.org/post.mp4", ".").status, 1);
  const missing = inspect(script, ".", { PATH: "" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ffprobe/);
});

test("samples a local portrait video from opening to end and writes one readable JPEG", { skip: !available }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "frames-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const video = join(dir, "my clip.mp4"), output = join(dir, "sheets");
  writeFileSync(video, "invalid");
  assert.equal(inspect(video, output).status, 1);
  const clip = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=90x160:r=20:d=10", "-c:v", "mpeg4", video]);
  assert.equal(clip.status, 0, clip.stderr.toString());
  const result = inspect(video, output);
  assert.equal(result.status, 0, result.stderr);
  const { source, sheet, durationSeconds, timestampsSeconds: times, columns, rows } = JSON.parse(result.stdout);
  assert.equal(source, video);
  assert.equal(dirname(sheet), output);
  assert.equal(durationSeconds, 10);
  assert.equal(times.length, 12);
  assert.equal(columns * rows, times.length);
  assert.ok(times.every((time, i) => i === 0 ? time === 0 : time > times[i - 1]));
  assert.ok(times[4] <= 3 && times.some((s) => s >= 4 && s <= 6) && times.at(-1) >= 9.5);
  const image = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", sheet]);
  assert.equal(image.stdout.toString().trim(), "mjpeg");
});
