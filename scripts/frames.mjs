#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

function run(tool, args, input) {
  const command = spawnSync(tool, ["-hide_banner", ...args], {
    input, timeout: 45_000, killSignal: "SIGKILL", maxBuffer: 16 * 1024 ** 2,
  });
  if (command.error?.code === "ENOENT") throw new Error(`Install ${tool} to inspect video frames.`);
  if (args.includes("-fps_mode") && command.stderr?.includes("Unrecognized option 'fps_mode'")) {
    args.splice(args.indexOf("-fps_mode"), 2, "-vsync", "0");
    return run(tool, args, input);
  }
  if (command.error || command.status !== 0) throw new Error(`${tool} could not process this clip within the limits.`);
  return command;
}

// A tiny bitmap clock keeps labels legible on FFmpeg builds without drawtext or fonts.
const digits = ["75557", "26227", "71747", "71717", "55711", "74717", "74757", "71111", "75757", "75717", "02020", "00002"];
function clock(pixels, width, x, y, time) {
  const centis = Math.round(time * 100);
  const two = (n) => String(n).padStart(2, "0");
  const label = two(Math.floor(centis / 6000)) + ":" + two(Math.floor(centis / 100) % 60) + "." + two(centis % 100);
  for (const char of label) {
    const glyph = digits["0123456789:.".indexOf(char)];
    for (let row = 0; row < 15; row++) for (let col = 0; col < 9; col++) {
      const pos = ((y + row) * width + x + col) * 3;
      if (glyph[Math.floor(row / 3)] & (4 >> Math.floor(col / 3))) pixels.fill(255, pos, pos + 3);
    }
    x += 12;
  }
}

function inspect(file, directory) {
  if (!file || !directory || process.argv.length !== 4) throw new Error("Usage: node scripts/frames.mjs <local video> <directory>");
  if ([file, directory].some((path) => /^(?:[a-z][\w+.-]*:\/\/|\/\/)/i.test(path))) throw new Error("Use local paths only.");
  const source = resolve(file);
  const info = statSync(source, { throwIfNoEntry: false });
  if (!info?.isFile() || !info.size || info.size > 512 * 1024 ** 2) throw new Error("Use a local video file up to 512 MiB.");
  // Restrict demuxers too, so a playlist cannot request secondary resources.
  const media = ["-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi", "-i", source];
  const probe = run("ffprobe", ["-v", "error", "-select_streams", "V:0", "-of", "json",
    "-show_entries", "stream=width,height,duration:stream_side_data=rotation:format=duration", ...media]);
  const { streams, format } = JSON.parse(probe.stdout);
  const stream = streams?.[0];
  const durationSeconds = Number(stream?.duration ?? format?.duration);
  if (!stream?.width || !stream.height || !(durationSeconds > 0 && durationSeconds <= 180) || stream.width * stream.height > 4096 ** 2) {
    throw new Error("Use a video up to 180 seconds and 16 megapixels per frame.");
  }

  const rotated = stream.side_data_list?.some((s) => Math.abs(s.rotation) === 90);
  const aspect = rotated ? stream.height / stream.width : stream.width / stream.height;
  const portrait = aspect < 1;
  const w = portrait ? 320 : 448;
  const h = 2 * Math.round(Math.max(160, Math.min(568, w / aspect)) / 2);
  // Sample the opening densely, then spread the remaining frames through the last beat.
  const opening = Math.min(3, durationSeconds * 0.4);
  const end = durationSeconds - Math.min(0.15, durationSeconds * 0.05);
  const cuts = [0.1, 0.25, 0.45, 0.7, 1].map((v) => opening * v);
  for (let i = 1; i <= 6; i++) cuts.push(opening + (end - opening) * i / 6);
  const gates = cuts.map((t) => `lt(prev_selected_t,${t})*gte(t,${t})`);
  const filter = `setpts=PTS-STARTPTS,select='isnan(prev_selected_t)+${gates.join("+")}',showinfo=checksum=0,` +
    `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  const { stdout, stderr } = run("ffmpeg", ["-nostdin", "-nostats", "-threads", "2", "-t", "180", ...media,
    "-map", "0:V:0", "-vf", filter, "-fps_mode", "passthrough", "-frames:v", "12", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]);
  const timestampsSeconds = [...stderr.toString().matchAll(/\bpts_time:\s*([\d.eE+-]+)/g)].map((m) => Number(m[1]));
  const count = timestampsSeconds.length;
  if (!count || stdout.length !== count * w * h * 3) throw new Error("Could not read timed frames from this video.");

  const columns = Math.min(portrait ? 4 : 3, count), rows = Math.ceil(count / columns);
  const width = columns * (w + 8), height = rows * (h + 32);
  const pixels = Buffer.alloc(width * height * 3, 24);
  timestampsSeconds.forEach((time, i) => {
    const x = i % columns * (w + 8) + 4, y = Math.floor(i / columns) * (h + 32) + 4;
    for (let line = 0; line < h; line++) {
      const start = (i * h + line) * w * 3;
      stdout.copy(pixels, ((y + line) * width + x) * 3, start, start + w * 3);
    }
    clock(pixels, width, x + 4, y + h + 7, time);
  });
  const jpeg = run("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${width}x${height}`,
    "-i", "pipe:0", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "3", "-f", "image2pipe", "pipe:1"], pixels);
  const sheet = join(resolve(directory), `frames-${randomUUID()}.jpg`);
  mkdirSync(resolve(directory), { recursive: true });
  writeFileSync(sheet, jpeg.stdout, { flag: "wx", mode: 0o600 });
  return { source, sheet, durationSeconds, columns, rows, timestampsSeconds };
}

try {
  console.log(JSON.stringify(inspect(...process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error.code ? "Check the local video and output directory permissions." : error.message);
  process.exitCode = 1;
}
