import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createLatex, buildFolder, findTool, searchPath } from '../server/latex.js';
import { definitionInsertion } from '../src/text/commentmacro.js';
import { tempDir } from './helpers.js';

const MAIN = '\\documentclass{article}\n\\begin{document}\n';
const log = { info() {}, error() {}, debug() {} };

function project(t, files) {
  const dir = tempDir(t);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** Stand-in for the process runner: records calls and plays `script(call)` instead of TeX. */
function fakeRun(script = () => ({ code: 0, stdout: '' })) {
  const calls = [];
  const run = async (command, args, options) => {
    const call = { command, args, cwd: options.cwd, env: options.env, outdir: args.find((a) => a.startsWith('-outdir='))?.slice(8) };
    calls.push(call);
    return { stdout: '', timedOut: false, ...(await script(call)) };
  };
  return { run, calls };
}
const tools = (name) => `/tex/bin/${name}`;

test('a build runs latexmk on the main file, in its folder, with every build file under the state folder', async (t) => {
  const dir = project(t, { 'main.tex': `${MAIN}\\include{sections/intro}\\end{document}`, 'sections/intro.tex': 'Intro' });
  const home = tempDir(t);
  const { run, calls } = fakeRun((call) => {
    // TeX cannot create this folder itself: without it \include stops the build.
    assert.ok(fs.statSync(path.join(call.outdir, 'sections')).isDirectory(), 'the folder for sections/intro.aux must exist before TeX runs');
    fs.writeFileSync(path.join(call.outdir, 'main.pdf'), '%PDF');
    return { code: 0, stdout: "Category 'changed_user':\n  sections/intro.tex\n\n" };
  });
  const result = await createLatex({ home, log, run, tools }).build(path.join(dir, 'sections/intro.tex'));

  assert.equal(calls.length, 1);
  const [{ command, args, cwd, outdir, env }] = calls;
  assert.equal(command, '/tex/bin/latexmk');
  assert.equal(cwd, dir);
  assert.equal(outdir, buildFolder(home, path.join(dir, 'main.tex')));
  assert.ok(outdir.startsWith(path.join(home, 'build') + path.sep), 'nothing is written next to the document');
  assert.deepEqual(args.filter((a) => !a.startsWith('-outdir=') && !a.startsWith('-usepretex=')), ['-pdf', '-synctex=1', '-interaction=nonstopmode', '-file-line-error', 'main.tex']);
  assert.ok(!args.join(' ').includes('shell-escape'), 'a document must not be able to run commands');
  assert.match(args.find((a) => a.startsWith('-usepretex=')), /\\DeclareRobustCommand\{\\cmt\}/);
  assert.equal(env.max_print_line, '10000', 'TeX wraps log lines at 79 characters otherwise, cutting file names in two');
  assert.equal(result.ok, true);
  assert.equal(result.root, path.join(dir, 'main.tex'));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.changed, ['sections/intro.tex'], 'which files made it build, so the page can say why');
  assert.equal(result.pdf, fs.statSync(path.join(outdir, 'main.pdf')).mtimeMs);
});

test('the engine is pdflatex unless the document or a latexmkrc says otherwise', async (t) => {
  const home = tempDir(t);
  const engineArgs = async (files) => {
    const { run, calls } = fakeRun();
    await createLatex({ home, log, run, tools }).build(path.join(project(t, files), 'main.tex'));
    return calls[0].args.filter((a) => /^-pdf/.test(a));
  };
  assert.deepEqual(await engineArgs({ 'main.tex': MAIN }), ['-pdf']);
  assert.deepEqual(await engineArgs({ 'main.tex': `% !TEX program = xelatex\n${MAIN}` }), ['-pdfxe']);
  // The project's own latexmk setup chooses the engine: a flag here would override it.
  assert.deepEqual(await engineArgs({ 'main.tex': MAIN, 'latexmkrc': '$pdf_mode = 4;\n' }), []);
  // A latexmkrc about something else leaves the default, which without a flag would be DVI.
  assert.deepEqual(await engineArgs({ 'main.tex': MAIN, '.latexmkrc': '$bibtex_use = 2;\n' }), ['-pdf']);
});

test('a paper whose preamble is written for LuaLaTeX or XeLaTeX is typeset with it', async (t) => {
  // pdfLaTeX stops on such a paper, or prints it in other fonts and without the characters it has no glyph for.
  const home = tempDir(t);
  const engineArgs = async (files) => {
    const { run, calls } = fakeRun();
    await createLatex({ home, log, run, tools }).build(path.join(project(t, files), 'main.tex'));
    return calls[0].args.filter((a) => /^-pdf/.test(a));
  };
  const fonts = '\\documentclass{article}\n\\usepackage{fontspec}\n\\begin{document}\n';
  assert.deepEqual(await engineArgs({ 'main.tex': fonts }), ['-pdflua']);
  assert.deepEqual(await engineArgs({ 'main.tex': fonts.replace('fontspec', 'xeCJK') }), ['-pdfxe']);
  // The preamble may be a file of its own.
  const main = '\\documentclass{article}\n\\input{preamble}\n\\begin{document}\n';
  assert.deepEqual(await engineArgs({ 'main.tex': main, 'preamble.tex': '\\usepackage{unicode-math}\n' }), ['-pdflua']);
  // The paper is one text: what only XeLaTeX has, in one file, outweighs fonts by name in another.
  assert.deepEqual(await engineArgs({ 'main.tex': `${main}\\input{chinese}`, 'preamble.tex': '\\usepackage{fontspec}', 'chinese.tex': '\\usepackage{xeCJK}' }), ['-pdfxe']);
  // What the paper says itself comes first.
  assert.deepEqual(await engineArgs({ 'main.tex': `% !TEX program = xelatex\n${fonts}` }), ['-pdfxe']);
  assert.deepEqual(await engineArgs({ 'main.tex': `% !TEX program = pdflatex\n${fonts}` }), ['-pdf']);
  assert.deepEqual(await engineArgs({ 'main.tex': fonts, 'latexmkrc': '$pdf_mode = 1;\n' }), []);
  // A file of the paper that is not there is for TeX to report, not a reason to fail before it runs.
  assert.deepEqual(await engineArgs({ 'main.tex': '\\documentclass{article}\n\\input{missing}\n\\begin{document}\n' }), ['-pdf']);
});

test('errors come back with absolute file paths, and a failed build is not ok', async (t) => {
  const dir = project(t, { 'main.tex': `${MAIN}\\input{sections/two}\\end{document}`, 'sections/two.tex': '\\oops' });
  const { run } = fakeRun((call) => {
    fs.writeFileSync(path.join(call.outdir, 'main.log'), './sections/two.tex:1: Undefined control sequence.\nl.1 \\oops\n\n');
    return { code: 12 };
  });
  const result = await createLatex({ home: tempDir(t), log, run, tools }).build(path.join(dir, 'main.tex'));
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [{ file: path.join(dir, 'sections/two.tex'), line: 1, message: 'Undefined control sequence.', context: '\\oops' }]);
  assert.equal(result.pdf, null);
  assert.equal(result.problem, undefined);
});

test('a failure that left no error in the log is reported with what latexmk said', async (t) => {
  const dir = project(t, { 'main.tex': MAIN });
  const { run } = fakeRun(() => ({ code: 10, stdout: 'Latexmk: applying rule\nLatexmk: Errors, so I did not complete making targets\nbibtex: could not open style file\n' }));
  const result = await createLatex({ home: tempDir(t), log, run, tools }).build(path.join(dir, 'main.tex'));
  assert.equal(result.ok, false);
  assert.match(result.problem, /bibtex: could not open style file/);
});

test('without TeX the build says what is missing and runs nothing', async (t) => {
  const dir = project(t, { 'main.tex': MAIN });
  const { run, calls } = fakeRun();
  const result = await createLatex({ home: tempDir(t), log, run, tools: () => null }).build(path.join(dir, 'main.tex'));
  assert.equal(result.ok, false);
  assert.match(result.problem, /latexmk was not found/);
  assert.match(result.problem, /TeX Live|MacTeX/);
  assert.equal(calls.length, 0);
});

test('a build that takes too long is stopped and reported', async (t) => {
  const dir = project(t, { 'main.tex': MAIN });
  const { run } = fakeRun(() => ({ code: null, timedOut: true }));
  const result = await createLatex({ home: tempDir(t), log, run, tools }).build(path.join(dir, 'main.tex'));
  assert.equal(result.ok, false);
  assert.match(result.problem, /took longer than \d+ s/);
});

test('one build at a time per document: requests made meanwhile share a single following build', async (t) => {
  // Two latexmk runs in the same folder corrupt each other's files; and five
  // saves in a row must not queue five builds.
  const dir = project(t, { 'main.tex': `${MAIN}\\input{a}\\end{document}`, 'a.tex': 'a' });
  let running = 0;
  let release;
  const { run, calls } = fakeRun(async () => {
    assert.equal(++running, 1, 'two builds ran at the same time');
    await new Promise((resolve) => { release = resolve; });
    running--;
    return { code: 0 };
  });
  const latex = createLatex({ home: tempDir(t), log, run, tools });
  const first = latex.build(path.join(dir, 'main.tex'));
  await new Promise((resolve) => setImmediate(resolve));
  const later = [latex.build(path.join(dir, 'a.tex')), latex.build(path.join(dir, 'main.tex')), latex.build(path.join(dir, 'a.tex'))];
  release();
  await first;
  await new Promise((resolve) => setImmediate(resolve));
  release();
  const results = await Promise.all(later);
  assert.equal(calls.length, 2);
  assert.ok(results.every((result) => result === results[0]));
});

test('a build from scratch clears the build files of the paper, and nothing else, before TeX runs', async (t) => {
  // A build file left broken by an earlier run (an .aux cut short) is read again by every later run:
  // the errors stay although the source is right. Before, the only way out was to delete the folder by hand.
  const dir = project(t, { 'main.tex': `${MAIN}\\include{sections/intro}\\end{document}`, 'sections/intro.tex': 'Intro' });
  const home = tempDir(t);
  const main = path.join(dir, 'main.tex');
  const other = path.join(buildFolder(home, path.join(dir, 'other.tex')), 'other.aux');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, 'of another paper');
  const seen = [];
  const { run } = fakeRun((call) => {
    seen.push(fs.readdirSync(call.outdir).sort());
    fs.writeFileSync(path.join(call.outdir, 'main.aux'), '\\broken{');
    fs.writeFileSync(path.join(call.outdir, 'main.pdf'), '%PDF');
    return { code: 0 };
  });
  const latex = createLatex({ home, log, run, tools });
  await latex.build(main);
  await latex.build(main);
  await latex.build(main, { fresh: true });
  await latex.build(main);

  assert.deepEqual(seen, [
    ['sections'],
    ['main.aux', 'main.pdf', 'sections'], // an ordinary build keeps what the last one wrote: that is what makes it fast
    ['sections'], // from scratch: nothing of the last one, and the folder TeX needs for sections/intro.aux is there again
    ['main.aux', 'main.pdf', 'sections'], // asked once, done once
  ]);
  assert.equal(fs.readFileSync(other, 'utf8'), 'of another paper', 'the build files of another paper stay');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['main.tex', 'sections'], 'the folder of the document is not touched');
  assert.equal(fs.readFileSync(path.join(dir, 'sections/intro.tex'), 'utf8'), 'Intro');
});

test('a build from scratch asked for during a build waits for it, then is the next build', async (t) => {
  // Clearing the folder under a running TeX would take its files away while it writes them.
  const dir = project(t, { 'main.tex': `${MAIN}\\end{document}` });
  const main = path.join(dir, 'main.tex');
  const seen = [];
  let release;
  const { run, calls } = fakeRun(async (call) => {
    seen.push(fs.readdirSync(call.outdir));
    fs.writeFileSync(path.join(call.outdir, 'main.aux'), 'x');
    await new Promise((resolve) => { release = resolve; });
    assert.ok(fs.existsSync(path.join(call.outdir, 'main.aux')), 'the folder was cleared while TeX was running in it');
    return { code: 0 };
  });
  const latex = createLatex({ home: tempDir(t), log, run, tools });
  const first = latex.build(main);
  await new Promise((resolve) => setImmediate(resolve));
  const later = [latex.build(main), latex.build(main, { fresh: true }), latex.build(main)];
  await new Promise((resolve) => setImmediate(resolve));
  release();
  await first;
  await new Promise((resolve) => setImmediate(resolve));
  release();
  const results = await Promise.all(later);
  assert.equal(calls.length, 2, 'the requests made meanwhile still share one build');
  assert.ok(results.every((result) => result === results[0]));
  assert.deepEqual(seen, [[], []], 'and that one starts from nothing, whichever of them asked for it');
});

// A book in volumes: two.tex reads the labels of one.tex (\externaldocument of the xr package).
const VOLUMES = {
  'one.tex': `${MAIN}\\section{First}\\label{sec:first}\n\\include{parts/deep}\n\\end{document}\n`,
  'parts/deep.tex': '\\section{Deep}\\label{sec:deep}\n',
  'two.tex': '\\documentclass{article}\n\\usepackage{xr}\n\\externaldocument[I-]{one}\n\\begin{document}\nSee \\ref{I-sec:first} and \\ref{I-sec:deep}.\n\\end{document}\n',
};
const built = (calls) => calls.map((call) => call.args.at(-1));

test('a document that reads the labels of another has that one built first, and TeX is told where its .aux is', async (t) => {
  // Each main document has its own build folder, so TeX finds no one.aux by
  // itself: every reference into the other volume printed as "??".
  const dir = project(t, VOLUMES);
  const home = tempDir(t);
  const { run, calls } = fakeRun((call) => {
    if (call.args.at(-1) === 'one.tex') assert.ok(fs.statSync(path.join(call.outdir, 'parts')).isDirectory(), 'the other document needs its folders too');
    return { code: 0 };
  });
  const result = await createLatex({ home, log, run, tools }).build(path.join(dir, 'two.tex'));

  assert.deepEqual(built(calls), ['one.tex', 'two.tex']);
  assert.equal(calls[0].outdir, buildFolder(home, path.join(dir, 'one.tex')));
  assert.equal(calls[1].env.TEXINPUTS, `${calls[0].outdir}:${process.env.TEXINPUTS ?? ''}`, 'the folder with one.aux, then what was searched before');
  assert.equal(calls[0].env.TEXINPUTS, process.env.TEXINPUTS, 'a document that reads no other is run as before');
  assert.deepEqual([result.root, result.ok, result.problem], [path.join(dir, 'two.tex'), true, undefined]);
});

test('a document typeset before the labels of the other could be read is typeset in full once more', async (t) => {
  // latexmk recorded "one.aux is missing" and does not look where TeX would
  // now find it: without -g it answers "nothing to do" and the "??" stay.
  const dir = project(t, VOLUMES);
  const home = tempDir(t);
  const forced = [];
  const { run } = fakeRun((call) => {
    const name = call.args.at(-1);
    if (name === 'one.tex') fs.writeFileSync(path.join(call.outdir, 'one.aux'), '');
    else {
      forced.push(call.args.includes('-g'));
      // What TeX records once it has read the file.
      if (forced.length === 2) fs.writeFileSync(path.join(call.outdir, 'two.fls'), `INPUT ${path.join(buildFolder(home, path.join(dir, 'one.tex')), 'one.aux')}\n`);
    }
    return { code: 0 };
  });
  const two = path.join(dir, 'two.tex');
  fs.mkdirSync(buildFolder(home, two), { recursive: true });
  fs.writeFileSync(path.join(buildFolder(home, two), 'two.fls'), 'INPUT two.tex\n'); // an earlier build that found no one.aux
  const latex = createLatex({ home, log, run, tools });
  await latex.build(two);
  await latex.build(two);
  await latex.build(two);
  assert.deepEqual(forced, [true, false, false], 'forced once; not again when the document turns out not to read the file, nor once it has');
});

test('when the other document does not build, this one still is, and the result says what may be missing', async (t) => {
  const dir = project(t, VOLUMES);
  const { run, calls } = fakeRun((call) => ({ code: call.args.at(-1) === 'one.tex' ? 12 : 0 }));
  const result = await createLatex({ home: tempDir(t), log, run, tools }).build(path.join(dir, 'two.tex'));
  assert.deepEqual(built(calls), ['one.tex', 'two.tex']);
  assert.equal(result.ok, true);
  assert.match(result.problem, /one\.tex did not build/);
});

test('documents that read each other: no document is typeset by two processes at once, and nothing waits forever', async (t) => {
  // Building one.tex for two.tex while one.tex is built for itself would run
  // two latexmk in one folder; making each wait for the other would hang both.
  const dir = project(t, { ...VOLUMES, 'one.tex': VOLUMES['one.tex'].replace('\\begin{document}', '\\externaldocument[II-]{two}\\begin{document}') });
  const running = new Set();
  const { run, calls } = fakeRun(async (call) => {
    const name = call.args.at(-1);
    assert.ok(!running.has(name), `two builds of ${name} ran at the same time`);
    running.add(name);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running.delete(name);
    return { code: 0 };
  });
  const latex = createLatex({ home: tempDir(t), log, run, tools });
  const results = await Promise.all(['one.tex', 'two.tex', 'one.tex', 'two.tex'].map((name) => latex.build(path.join(dir, name))));
  assert.deepEqual(results.map((result) => path.basename(result.root)), ['one.tex', 'two.tex', 'one.tex', 'two.tex']);
  assert.ok(calls.length >= 4);
});

test('lookups ask synctex with the built PDF and translate its answers', async (t) => {
  const dir = project(t, { 'main.tex': `${MAIN}\\input{sections/one}\\end{document}`, 'sections/one.tex': 'One' });
  const home = tempDir(t);
  const pdf = path.join(buildFolder(home, path.join(dir, 'main.tex')), 'main.pdf');
  const real = fs.realpathSync(dir);
  const { run, calls } = fakeRun((call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(pdf, '%PDF'); return { code: 0 }; }
    if (call.args[0] === 'view') return { code: 0, stdout: 'Output:x\nPage:2\nh:100\nv:300\nW:200\nH:10\n' };
    // TeX records the folder it ran in with links resolved, and "./" in the middle.
    return { code: 0, stdout: `Output:x\nInput:${real}/./sections/one.tex\nLine:7\nColumn:-1\n` };
  });
  const latex = createLatex({ home, log, run, tools });
  const file = path.join(dir, 'sections/one.tex');
  assert.equal(await latex.toPdf(file, 3), null, 'nothing was built yet');
  await latex.build(file);

  assert.deepEqual(await latex.toPdf(file, 3), { page: 2, x: 100, y: 290, width: 200, height: 10 });
  assert.deepEqual(calls.at(-1).args, ['view', '-i', '3:0:sections/one.tex', '-o', pdf]);
  assert.equal(calls.at(-1).cwd, dir);
  // The answer names the file the way the editor knows it, or the tab would reopen its own file.
  assert.deepEqual(await latex.toSource(file, 2, 150.5, 295), { file, line: 7 });
  assert.deepEqual(calls.at(-1).args, ['edit', '-o', `2:150.5:295:${pdf}`]);
});

test('a place in the PDF that comes from a generated file leads nowhere', async (t) => {
  // The bibliography is typeset from main.bbl in the build folder: not a file to open.
  const dir = project(t, { 'main.tex': MAIN });
  const home = tempDir(t);
  const folder = buildFolder(home, path.join(dir, 'main.tex'));
  const { run } = fakeRun((call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(path.join(folder, 'main.pdf'), '%PDF'); fs.writeFileSync(path.join(folder, 'main.bbl'), 'x'); return { code: 0 }; }
    return { code: 0, stdout: `Output:x\nInput:${fs.realpathSync(folder)}/main.bbl\nLine:3\n` };
  });
  const latex = createLatex({ home, log, run, tools });
  await latex.build(path.join(dir, 'main.tex'));
  assert.equal(await latex.toSource(path.join(dir, 'main.tex'), 1, 10, 10), null);
});

test('a place in the PDF that comes from a file outside the paper leads nowhere', async (t) => {
  // With LuaLaTeX, synctex gave the first page of a paper to a file of a package (pgflibraryfadings.code.tex):
  // a click there replaced the paper in the tab by that file, which then could not be built.
  const dir = project(t, { 'paper/main.tex': `${MAIN}\\input{../shared/macros}`, 'paper/drawn/figure.tex': 'x', 'shared/macros.tex': 'x', 'texmf/pgf/fadings.code.tex': 'x' });
  const home = tempDir(t);
  const main = path.join(dir, 'paper/main.tex');
  const real = fs.realpathSync(dir);
  let answer;
  const { run } = fakeRun((call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(path.join(buildFolder(home, main), 'main.pdf'), '%PDF'); return { code: 0 }; }
    return { code: 0, stdout: `Output:x\nInput:${real}/${answer}\nLine:17\n` };
  });
  const latex = createLatex({ home, log, run, tools });
  await latex.build(main);
  answer = 'texmf/pgf/fadings.code.tex';
  assert.equal(await latex.toSource(main, 1, 10, 10), null);
  // A file the paper names is one of its own wherever it is, and so is any file under its folder: one read by a
  // command txted does not know (\import, a macro of the authors) is still a place to go to.
  answer = 'shared/macros.tex';
  assert.deepEqual(await latex.toSource(main, 1, 10, 10), { file: path.join(dir, 'shared/macros.tex'), line: 17 });
  answer = 'paper/drawn/figure.tex';
  assert.deepEqual(await latex.toSource(main, 1, 10, 10), { file: path.join(dir, 'paper/drawn/figure.tex'), line: 17 });
});

test('places locates many lines in one call, a few lookups at a time, and answers in the order asked', async (t) => {
  // The notes beside the PDF need the place of every comment of the paper: one
  // process per line, all at once, would start hundreds of them together.
  const dir = project(t, { 'main.tex': `${MAIN}\\input{sections/one}\\end{document}`, 'sections/one.tex': 'One' });
  const home = tempDir(t);
  const pdf = path.join(buildFolder(home, path.join(dir, 'main.tex')), 'main.pdf');
  let running = 0;
  let most = 0;
  const { run, calls } = fakeRun(async (call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(pdf, '%PDF'); return { code: 0 }; }
    most = Math.max(most, ++running);
    await new Promise((resolve) => setImmediate(resolve));
    running--;
    const line = Number(call.args[2].split(':')[0]);
    // Line 13 is not in the PDF: synctex prints no result for it.
    return { code: 0, stdout: line === 13 ? 'SyncTeX result begin\nSyncTeX result end\n' : `Output:x\nPage:${line}\nh:10\nv:${100 + line}\nW:200\nH:10\n` };
  });
  const latex = createLatex({ home, log, run, tools });
  const main = path.join(dir, 'main.tex');
  const one = path.join(dir, 'sections/one.tex');
  const wanted = Array.from({ length: 30 }, (_, i) => ({ file: i % 2 ? one : main, line: 30 - i }));
  assert.deepEqual(await latex.places(main, wanted), wanted.map(() => null), 'nothing was built yet');
  await latex.build(main);

  const found = await latex.places(main, wanted);
  assert.deepEqual(found.map((place) => place?.page ?? null), wanted.map(({ line }) => (line === 13 ? null : line)));
  assert.deepEqual(found[0], { page: 30, x: 10, y: 120, width: 200, height: 10 });
  assert.ok(most > 1 && most <= 8, `${most} lookups ran at the same time`);
  const views = calls.filter((call) => call.args[0] === 'view');
  assert.equal(views.length, 30);
  assert.ok(views.some((call) => call.args[2] === '29:0:sections/one.tex'), 'files are named relative to the folder TeX ran in');
});

test('a line located once is not looked up again until the PDF is built anew', async (t) => {
  // Notes are redrawn at every change of a comment: that must cost nothing for lines already known.
  const dir = project(t, { 'main.tex': MAIN });
  const home = tempDir(t);
  const main = path.join(dir, 'main.tex');
  const pdf = path.join(buildFolder(home, main), 'main.pdf');
  let version = 0;
  const { run, calls } = fakeRun((call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(pdf, '%PDF'); fs.utimesSync(pdf, 1000 + version, 1000 + version); return { code: 0 }; }
    return { code: 0, stdout: `Output:x\nPage:${version + 1}\nh:1\nv:2\nW:3\nH:1\n` };
  });
  const latex = createLatex({ home, log, run, tools });
  const lookups = () => calls.filter((call) => call.args[0] === 'view').length;
  await latex.build(main);
  await latex.places(main, [{ file: main, line: 4 }, { file: main, line: 5 }, { file: main, line: 4 }]);
  assert.equal(lookups(), 2, 'the same line asked twice in one call is looked up once');
  assert.deepEqual((await latex.places(main, [{ file: main, line: 5 }, { file: main, line: 6 }])).map((p) => p.page), [1, 1]);
  assert.equal(lookups(), 3, 'only the line not seen before');
  assert.deepEqual(await latex.toPdf(main, 4), { page: 1, x: 1, y: 1, width: 3, height: 1 });
  assert.equal(lookups(), 3, 'the cursor mark uses the same memory');

  version = 1; // the document was saved and built again: every line may have moved
  await latex.build(main);
  assert.equal((await latex.places(main, [{ file: main, line: 4 }]))[0].page, 2);
  assert.equal(lookups(), 4);
});

test('a lookup that ran out of time is asked again, not remembered as a line missing from the PDF', async (t) => {
  // On a busy machine synctex can miss its time limit. Kept as an answer, that would
  // hide the note of the line until the next build.
  const dir = project(t, { 'main.tex': MAIN });
  const home = tempDir(t);
  const main = path.join(dir, 'main.tex');
  const pdf = path.join(buildFolder(home, main), 'main.pdf');
  let busy = true;
  const { run, calls } = fakeRun((call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(pdf, '%PDF'); return { code: 0 }; }
    return busy ? { code: null, timedOut: true } : { code: 0, stdout: 'Output:x\nPage:3\nh:1\nv:2\nW:3\nH:1\n' };
  });
  const latex = createLatex({ home, log, run, tools });
  await latex.build(main);
  assert.deepEqual(await latex.places(main, [{ file: main, line: 4 }, { file: main, line: 9 }]), [null, null]);
  busy = false;
  assert.deepEqual((await latex.places(main, [{ file: main, line: 4 }, { file: main, line: 9 }])).map((place) => place?.page), [3, 3]);
  assert.equal(calls.filter((call) => call.args[0] === 'view').length, 4);
});

test('findTool looks in the usual TeX folders too, since an app started from Finder has a bare PATH', (t) => {
  const bin = tempDir(t);
  fs.writeFileSync(path.join(bin, 'latexmk'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'notes.txt'), 'x', { mode: 0o644 });
  assert.equal(findTool('latexmk', `/nowhere:${bin}`), path.join(bin, 'latexmk'));
  assert.equal(findTool('notes.txt', bin), null, 'a file that cannot be run is not a tool');
  assert.equal(findTool('latexmk', '/nowhere'), null);
  const folders = searchPath({ PATH: '/usr/bin:/custom' }).split(':');
  assert.deepEqual(folders.slice(0, 2), ['/usr/bin', '/custom'], 'the user\'s own PATH comes first');
  assert.ok(folders.includes('/Library/TeX/texbin') && folders.filter((f) => f === '/usr/bin').length === 1);
});

const HAS_TEX = Boolean(findTool('latexmk', searchPath()) && findTool('synctex', searchPath()));
test('a real build: includes in sub-folders, comments without a macro definition, errors, lookups both ways', { skip: !HAS_TEX && 'needs latexmk and synctex' }, async (t) => {
  const dir = project(t, {
    'main.tex': `${MAIN}\\section{Intro}\nHello \\cmt{world}{greeting?} and $a+\\cmt{b}{sign?}=c$.\n\\include{sections/one}\n\\end{document}\n`,
    'sections/one.tex': '\\section{One}\nA first line.\n\nA \\cmt{claim}{cite} on line four.\n',
  });
  const home = tempDir(t);
  const latex = createLatex({ home, log });
  const one = path.join(dir, 'sections/one.tex');

  const good = await latex.build(one);
  assert.deepEqual([good.ok, good.errors, good.problem], [true, [], undefined], JSON.stringify(good));
  assert.equal(good.pdf, fs.statSync(latex.pdfFile(one)).mtimeMs);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['main.tex', 'sections'], 'the document folder gets no build files');

  const place = await latex.toPdf(one, 4);
  assert.ok(place && place.page >= 1 && place.width > 0 && place.height > 0, JSON.stringify(place));
  const back = await latex.toSource(one, place.page, place.x + 5, place.y + place.height / 2);
  assert.deepEqual(back, { file: one, line: 4 });

  fs.writeFileSync(one, '\\section{One}\nA first line.\n\nA \\brokenmacro on line four.\n');
  const bad = await latex.build(one);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors.map((e) => [e.file, e.line, e.message]), [[one, 4, 'Undefined control sequence.']]);
  assert.deepEqual(bad.changed, ['sections/one.tex']);
  assert.deepEqual((await latex.build(one)).changed, [], 'nothing changed: nothing is named');
});

test('a real build: references into another document are resolved, also for a document built before the other existed', { skip: !HAS_TEX && 'needs latexmk and synctex' }, async (t) => {
  const { 'one.tex': one, ...rest } = VOLUMES;
  const dir = project(t, rest);
  const home = tempDir(t);
  const latex = createLatex({ home, log });
  const two = path.join(dir, 'two.tex');
  const unresolved = () => fs.readFileSync(path.join(buildFolder(home, two), 'two.log'), 'utf8').match(/Reference `[^']*' on page \d+ undefined/g) ?? [];

  await latex.build(two);
  assert.equal(unresolved().length, 2, 'no one.tex yet: both references are unknown');

  fs.writeFileSync(path.join(dir, 'one.tex'), one);
  const result = await latex.build(two);
  assert.deepEqual([result.ok, result.errors, result.problem], [true, [], undefined], JSON.stringify(result));
  assert.deepEqual(unresolved(), [], 'the label of one.tex and the one in its \\include are both found');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['one.tex', 'parts', 'two.tex'], 'the document folder gets no build files');

  // A section added in front: the numbers in two.tex follow without any change to two.tex.
  fs.writeFileSync(path.join(dir, 'one.tex'), one.replace('\\section{First}', '\\section{Zero}\\section{First}'));
  const again = await latex.build(two);
  assert.match(fs.readFileSync(path.join(buildFolder(home, path.join(dir, 'one.tex')), 'one.aux'), 'utf8'), /\\newlabel\{sec:first\}\{\{2\}/);
  assert.notEqual(again.pdf, result.pdf, 'two.tex was typeset again');
});

test('a stretch of lines is located as a whole, and a line inside a built comment where TeX recorded it', async (t) => {
  // TeX records the text of a comment under the line the comment ends on. Asked for the line it starts on,
  // synctex answers with the nearest line it knows: the note of a comment on a paragraph sat beside the paragraph before.
  const text = `${MAIN}Before.\n\n\\cmt{One\ntwo\nthree}{note\nof two lines} after.\n\nNew one\nnew two\n\\end{document}\n`;
  const dir = project(t, { 'main.tex': text });
  const home = tempDir(t);
  const main = path.join(dir, 'main.tex');
  const pdf = path.join(buildFolder(home, main), 'main.pdf');
  const box = (v) => `Output:x\nPage:1\nh:10\nv:${v}\nW:200\nH:10\n`;
  const { run, calls } = fakeRun((call) => {
    if (call.command.endsWith('latexmk')) { fs.writeFileSync(pdf, '%PDF'); return { code: 0 }; }
    const line = Number(call.args[2].split(':')[0]);
    // The comment (lines 5 to 8) is on three typeset lines; every other line on one, at 10 times its number.
    return { code: 0, stdout: line === 8 ? box(300) + box(340) + box(320) : box(10 * line) }; // synctex lists them in no order
  });
  const latex = createLatex({ home, log, run, tools });
  await latex.build(main);
  const asked = () => calls.filter((call) => call.args[0] === 'view').map((call) => Number(call.args[2].split(':')[0]));
  const tops = (place) => place.lines.map((line) => line.y);

  // The note of the comment: asked from the line its text starts on to the line the comment ends on.
  const [note] = await latex.places(main, [{ file: main, line: 5, to: 8 }]);
  assert.deepEqual(asked(), [8], 'one lookup, at the line TeX recorded the text under');
  assert.deepEqual([note.y, tops(note)], [290, [290, 310, 330]], 'the note is level with the top typeset line, the bands cover all three, down the page');
  // The cursor on a line inside the comment: the place of the comment, not of a neighbouring paragraph.
  assert.deepEqual(await latex.toPdf(main, 6), { page: 1, x: 10, y: 290, width: 200, height: 10 });
  assert.deepEqual(asked(), [8], 'known already');
  // A comment typed since the build (lines 10 and 11 of the file TeX read are plain text): each of its lines is where it is.
  const [fresh] = await latex.places(main, [{ file: main, line: 10, to: 11 }]);
  assert.deepEqual([fresh.y, tops(fresh)], [90, [90, 100]]);
  assert.deepEqual(asked(), [8, 10, 11]);
  // A single line asked without "to" is answered as before, with no list.
  assert.deepEqual(await latex.places(main, [{ file: main, line: 3 }]), [{ page: 1, x: 10, y: 20, width: 200, height: 10 }]);
});

test('a real build: the note of a comment on a paragraph is placed on that paragraph, all of it', { skip: !HAS_TEX && 'needs latexmk and synctex' }, async (t) => {
  const sentence = 'A sentence that is long enough to fill most of a line of the page when it is typeset.';
  const body = `Before. ${sentence}\n\n\\cmt{${sentence}\n${sentence}\n${sentence}\n${sentence}}{why}\n\nAfter. ${sentence}\n`;
  const dir = project(t, { 'main.tex': `${MAIN}${body}\\end{document}\n` });
  const home = tempDir(t);
  const main = path.join(dir, 'main.tex');
  const latex = createLatex({ home, log });
  const result = await latex.build(main);
  assert.equal(result.ok, true, JSON.stringify(result));
  const [before, note, after] = await latex.places(main, [{ file: main, line: 3 }, { file: main, line: 5, to: 8 }, { file: main, line: 10 }]);
  assert.ok(note.lines.length >= 3, `the paragraph is on ${note.lines.length} typeset lines`);
  assert.ok(before.y < note.y && note.lines.every((line) => line.y > before.y && line.y < after.y), JSON.stringify({ before, note, after }));
});

test('a real build: with the definition txted writes, a paper with comments builds outside txted', { skip: !HAS_TEX && 'needs latexmk and synctex' }, (t) => {
  // The author's own build (a terminal, Overleaf) knows nothing of txted: without a definition it stops
  // at the first comment with "Undefined control sequence".
  const commented = 'Some \\cmt{commented words}{why} and $a + \\cmt{b}{sign}$.\n';
  const defined = (text) => { const { from, insert } = definitionInsertion(text, 'cmt'); return text.slice(0, from) + insert + text.slice(from); };
  const builds = (files) => spawnSync(findTool('latexmk', searchPath()), ['-pdf', '-interaction=nonstopmode', '-halt-on-error', 'main.tex'],
    { cwd: project(t, files), env: { ...process.env, PATH: searchPath() }, encoding: 'utf8' }).status === 0;
  const main = `${MAIN}${commented}\\end{document}\n`;
  assert.equal(builds({ 'main.tex': main }), false, 'the fault this is about');
  assert.equal(builds({ 'main.tex': defined(main) }), true, 'a document: the line after \\begin{document}');
  const reads = `${MAIN}Main.\n\\input{sections/one}\n\\end{document}\n`;
  assert.equal(builds({ 'main.tex': reads, 'sections/one.tex': defined(`% !TEX root = ../main.tex\n\\section{One}\n${commented}`) }), true, 'a chapter: the line at its top');
  // A paper that defines the macro where txted does not look: the line must leave that definition alone, and not clash with it.
  const styled = `\\documentclass{article}\n\\usepackage{own}\n\\begin{document}\n${commented}\\end{document}\n`;
  assert.equal(builds({ 'main.tex': defined(styled), 'own.sty': '\\newcommand{\\cmt}[2]{\\textbf{#1}}\n' }), true, 'a style file of the paper has a \\newcommand for it');
});

test('a real build: a comment builds in the preview wherever it builds with the paper\'s own definition', { skip: !HAS_TEX && 'needs latexmk and synctex' }, async (t) => {
  // Each of these builds with \newcommand{\cmt}[2]{#1}. The preview colored the text inside a group, and stopped on a comment
  // that starts in one cell and ends in another, that ends inside a formula or a list it did not start in, and on an exponent.
  const body = [
    'A whole formula \\cmt{$x^2$}{a}, a part $a + \\cmt{b}{a} + c$, an exponent $x^\\cmt{2}{a} + y_\\cmt{i}{a}$.',
    '\\cmt{\\begin{align}\n a &= b \\\\\n c &= d\n\\end{align}}{the whole of it}',
    '\\begin{align}\n \\cmt{a &= b}{across the sign} \\\\\n \\cmt{c &= d \\\\\n e &= f}{two rows}\n\\end{align}',
    '\\begin{tabular}{ll} a & b \\\\ \\cmt{c & d}{a row} \\\\ e & f \\end{tabular}',
    'Text \\cmt{and so\n\\[\n x}{into the formula} = 1\n\\]\nand \\(a + \\cmt{b\\) out}{out of the formula} of it.',
    'Text \\cmt{before\n\\begin{itemize}\n\\item one}{into the list} more\n\\item two\n\\end{itemize}',
    'Text\\footnote{A \\cmt{note}{a} here.} \\cmt{one\n\ntwo}{two paragraphs} after.',
  ].join('\n\n');
  const dir = project(t, { 'main.tex': `\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{hyperref}\n\\begin{document}\n\\tableofcontents\n\\section{A \\cmt{title}{rename} here}\n${body}\n\\end{document}\n` });
  const home = tempDir(t);
  const result = await createLatex({ home, log }).build(path.join(dir, 'main.tex'));
  assert.deepEqual([result.ok, result.errors, result.problem], [true, [], undefined], JSON.stringify(result));
  // The title reaches the table of contents and the bookmarks of the PDF as text, not as the code that colors it.
  const toc = fs.readFileSync(path.join(buildFolder(home, path.join(dir, 'main.tex')), 'main.toc'), 'utf8');
  assert.match(toc, /A \\cmt \{title\}\{rename\} here/);
  const out = fs.readFileSync(path.join(buildFolder(home, path.join(dir, 'main.tex')), 'main.out'), 'utf8');
  assert.ok(!/rename|txted/.test(out), out);
});

test('a real build: a file of the paper that writes its comments with another macro is typeset, colored like the rest', { skip: !HAS_TEX && 'needs latexmk and synctex' }, async (t) => {
  // The section of a colleague who set \note in place of \cmt: without a definition TeX stops at the first \note.
  const dir = project(t, {
    'main.tex': `${MAIN}Ours: \\cmt{a}{b}.\n\\input{theirs}\n\\end{document}\n`,
    'theirs.tex': '% txted comments (matched braces): \\note{TEXT}{COMMENT}\nTheirs: \\note{c}{d}.\n',
  });
  const home = tempDir(t);
  const result = await createLatex({ home, log }).build(path.join(dir, 'main.tex'));
  assert.deepEqual([result.ok, result.errors, result.problem], [true, [], undefined], JSON.stringify(result));
});
