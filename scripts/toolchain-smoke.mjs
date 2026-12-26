#!/usr/bin/env node
import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versions = JSON.parse(await readFile(path.join(repositoryRoot, 'toolchain/versions.json'), 'utf8'));
const toolchainRoot = getToolchainRoot();
const manifestPath = path.join(toolchainRoot, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const require = createRequire(import.meta.url);
const ffmpegPath = require('ffmpeg-static');

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('The managed toolchain smoke test currently supports Windows x64 only.');
}
if (manifest.toolchainVersion !== versions.toolchainVersion || manifest.root !== toolchainRoot) {
  throw new Error(`Toolchain manifest does not match ${versions.toolchainVersion} at ${toolchainRoot}.`);
}

const paths = manifest.paths;
for (const name of ['python', 'manim', 'pdflatex', 'latex', 'dvisvgm', 'ffmpeg']) {
  if (typeof paths?.[name] !== 'string') throw new Error(`Toolchain manifest is missing the ${name} path.`);
  await access(paths[name]);
}
if (paths.ffmpeg !== ffmpegPath) {
  throw new Error('The FFmpeg executable in the manifest does not match this SlideForge installation.');
}

const childEnv = {
  ...process.env,
  PATH: [path.dirname(paths.python), paths.texBin, path.dirname(paths.ffmpeg), process.env.PATH]
    .filter(Boolean)
    .join(path.delimiter),
  openin_any: 'p',
  openout_any: 'p',
};
const workRoot = await mkdtemp(path.join(os.tmpdir(), 'SlideForge smoke é '));
const manimRoot = await mkdtemp(path.join(os.tmpdir(), 'slideforge-manim-smoke-'));
let succeeded = false;

try {
  const pdfRoot = path.join(workRoot, 'pdf output');
  await mkdir(pdfRoot);
  const texPath = path.join(pdfRoot, 'SlideForge-smoke.tex');
  const pdfPath = path.join(pdfRoot, 'SlideForge-smoke.pdf');
  await writeFile(
    texPath,
    [
      '\\documentclass{article}',
      '\\usepackage{amsmath}',
      '\\begin{document}',
      'SlideForge smoke test: $E=mc^2$.',
      '\\end{document}',
      '',
    ].join('\n'),
    'utf8',
  );
  await run(paths.pdflatex, [
    '-no-shell-escape',
    '-interaction=nonstopmode',
    '-halt-on-error',
    '-file-line-error',
    '-output-directory=.',
    path.basename(texPath),
  ], { cwd: pdfRoot, env: childEnv });
  const extracted = await run(paths.python, [
    '-c',
    'import json, sys; from pypdf import PdfReader; pdf = PdfReader(sys.argv[1]); print(json.dumps({"pages": len(pdf.pages), "text": "\\n".join(page.extract_text() or "" for page in pdf.pages)}))',
    pdfPath,
  ], { cwd: workRoot, env: childEnv });
  const pdfContent = JSON.parse(extracted.stdout.trim());
  if (!pdfContent.text.includes('SlideForge smoke test') || !pdfContent.text.includes('E=mc')) {
    throw new Error(`Extracted PDF text did not contain the expected content:\n${pdfContent.text}`);
  }
  if (pdfContent.pages !== 1) throw new Error(`Expected a one-page PDF, found ${pdfContent.pages} pages.`);
  console.log(`PASS LaTeX PDF: one page; extracted expected text (${formatBytes((await stat(pdfPath)).size)}).`);

  const dviPath = path.join(manimRoot, 'latex-smoke.dvi');
  const dviSource = path.join(manimRoot, 'latex-smoke.tex');
  await writeFile(
    dviSource,
    '\\documentclass{article}\\begin{document}$E=mc^2$\\end{document}\n',
    'utf8',
  );
  await run(paths.latex, [
    '-interaction=batchmode',
    '-output-format=dvi',
    '-halt-on-error',
    '-output-directory=.',
    path.basename(dviSource),
  ], { cwd: manimRoot, env: childEnv });
  await access(dviPath);
  console.log(`PASS LaTeX DVI: ${formatBytes((await stat(dviPath)).size)}.`);

  const scenePath = path.join(manimRoot, 'scene.py');
  await writeFile(
    scenePath,
    [
      'from manim import DOWN, MathTex, Scene, Text, Write, VGroup',
      '',
      'class ToolchainSmoke(Scene):',
      '    def construct(self):',
      '        title = Text("SlideForge smoke", font_size=42)',
      '        formula = MathTex(r"E=mc^2", font_size=48)',
      '        content = VGroup(title, formula).arrange(direction=DOWN)',
      '        self.play(Write(content), run_time=0.5)',
      '        self.wait(0.5)',
      '',
    ].join('\n'),
    'utf8',
  );
  await run(paths.python, [
    '-m', 'manim',
    '-ql',
    '--disable_caching',
    '--media_dir', '.',
    path.basename(scenePath),
    'ToolchainSmoke',
  ], { cwd: manimRoot, env: childEnv });
  const mp4Files = await findFilesWithExtension(manimRoot, '.mp4');
  const mp4Path = mp4Files[0];
  if (!mp4Path) throw new Error('Manim returned successfully but did not create an MP4 file.');
  const mp4Info = await inspectVideo(paths.python, mp4Path, childEnv);
  if (mp4Info.width !== 854 || mp4Info.height !== 480 || mp4Info.duration <= 0) {
    throw new Error(`Unexpected Manim MP4 stream: ${JSON.stringify(mp4Info)}.`);
  }
  console.log(`PASS Manim render: ${mp4Info.width}x${mp4Info.height}, ${mp4Info.duration.toFixed(2)}s (${formatBytes((await stat(mp4Path)).size)}).`);

  const webmPath = path.join(workRoot, 'converted smoke.webm');
  await run(paths.ffmpeg, [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-i', mp4Path,
    '-an',
    '-c:v', 'libvpx-vp9',
    '-deadline', 'realtime',
    '-cpu-used', '8',
    '-crf', '40',
    '-b:v', '0',
    webmPath,
  ], { cwd: workRoot, env: childEnv });
  const webmInfo = await inspectVideo(paths.python, webmPath, childEnv);
  if (webmInfo.width !== 854 || webmInfo.height !== 480 || webmInfo.duration <= 0) {
    throw new Error(`FFmpeg conversion produced an invalid WebM stream: ${JSON.stringify(webmInfo)}.`);
  }
  await run(paths.ffmpeg, [
    '-hide_banner',
    '-v', 'error',
    '-i', webmPath,
    '-f', 'null',
    '-',
  ], { cwd: workRoot, env: childEnv });
  console.log(`PASS FFmpeg WebM conversion and full decode: ${formatBytes((await stat(webmPath)).size)}.`);
  succeeded = true;
  console.log(`Smoke tests passed. LaTeX and FFmpeg used a path with spaces and a non-ASCII character: ${workRoot}`);
} finally {
  if (succeeded) {
    await rm(workRoot, { recursive: true, force: true });
    await rm(manimRoot, { recursive: true, force: true });
  } else {
    console.error(`Smoke test artifacts preserved at ${workRoot} and ${manimRoot}`);
  }
}

function getToolchainRoot() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.resolve(
    process.env.SLIDEFORGE_TOOLCHAIN_HOME ||
      path.join(localAppData, 'SlideForge', 'toolchains', 'windows-x64', versions.toolchainVersion),
  );
}

async function findFilesWithExtension(directory, extension) {
  const results = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) results.push(...await findFilesWithExtension(entryPath, extension));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) results.push(entryPath);
  }
  return results;
}

async function inspectVideo(python, filePath, env) {
  const result = await run(python, [
    '-c',
    [
      'import av, json, sys',
      'container = av.open(sys.argv[1])',
      'stream = next(stream for stream in container.streams if stream.type == "video")',
      'duration = container.duration / av.time_base if container.duration is not None else 0',
      'print(json.dumps({"width": stream.width, "height": stream.height, "duration": duration}))',
    ].join('; '),
    filePath,
  ], { env });
  return JSON.parse(result.stdout.trim());
}

function formatBytes(bytes) {
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 ** 2)).toFixed(1)} MiB`;
}

function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout = `${stdout}${chunk}`.slice(-32_768); });
    child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-32_768); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(executable)} ${args.join(' ')} failed (${code}): ${(stderr || stdout).trim()}`));
    });
  });
}
