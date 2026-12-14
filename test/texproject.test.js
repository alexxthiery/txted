import { test } from 'node:test';
import assert from 'node:assert/strict';
import { includesOf, externalsOf, magicRoot, magicProgram, writtenFor, isRootDocument, subfileMain, pretexFor, definedCommands } from '../src/text/texproject.js';
import { TEX } from './helpers.js';

test('includesOf lists the files a LaTeX text pulls in, with the extension TeX would add', () => {
  const text = [
    '\\input{preamble}',
    '\\include{sections/intro}  \\input {sections/method.tex}',
    '\\subfile{chapters/one}',
    '\\bibliography{refs,extra/more}',
    '\\addbibresource{lit.bib}',
  ].join('\n');
  assert.deepEqual(includesOf(text), [
    { kind: 'input', file: 'preamble.tex', line: 0 },
    { kind: 'include', file: 'sections/intro.tex', line: 1 },
    { kind: 'input', file: 'sections/method.tex', line: 1 },
    { kind: 'input', file: 'chapters/one.tex', line: 2 },
    { kind: 'bib', file: 'refs.bib', line: 3 },
    { kind: 'bib', file: 'extra/more.bib', line: 3 },
    { kind: 'bib', file: 'lit.bib', line: 4 },
  ]);
});

test('includesOf ignores commented-out lines and commands that only start the same way', () => {
  // A prefix match would take \includegraphics for \include and send the
  // search for the main file after a picture.
  const text = [
    '% \\input{old}',
    'Growth of 50\\% \\input{kept} % \\input{dropped}',
    '\\includegraphics[width=3cm]{figures/plot}',
    '\\includeonly{sections/intro}',
    '\\inputencoding{utf8}',
  ].join('\n');
  assert.deepEqual(includesOf(text), [{ kind: 'input', file: 'kept.tex', line: 1 }]);
});

test('externalsOf lists the documents whose labels a text reads, in each spelling of the command', () => {
  // A book in volumes: Volume II names Volume I this way, and its references
  // there print as "??" unless Volume I is built first.
  const text = [
    '\\externaldocument{one}',
    '\\externaldocument[I-]{two}[two.pdf] \\externaldocument [II-][nocite] {volumes/three}',
    '\\zexternaldocument*[z:]{four}',
    '% \\externaldocument{old}',
    'a later volume adds its own \\externaldocumentation{no} and \\externaldocument{ }',
  ].join('\n');
  assert.deepEqual(externalsOf(text), ['one.tex', 'two.tex', 'volumes/three.tex', 'four.tex']);
});

test('magicRoot reads "% !TEX root" near the top of the file, and only there', () => {
  assert.equal(magicRoot('% !TEX root = ../main.tex\n\\section{A}'), '../main.tex');
  assert.equal(magicRoot('%!TeX root=thesis main.tex  \ntext'), 'thesis main.tex');
  assert.equal(magicRoot('\\section{A}\ntext'), null);
  // Further down it is prose about the convention, not a directive.
  assert.equal(magicRoot(`${'line\n'.repeat(30)}% !TEX root = main.tex\n`), null);
});

test('writtenFor tells a preamble made for LuaLaTeX or XeLaTeX from one any engine reads', () => {
  // A paper made by Pandoc for XeLaTeX was typeset with pdfLaTeX: "Unicode character (U+2500) not set up for use with LaTeX".
  const pandoc = '\\usepackage{iftex}\n\\ifPDFTeX\n  \\usepackage[utf8]{inputenc}\n\\else\n  \\usepackage{unicode-math} % this also loads fontspec\n\\fi\n';
  assert.equal(writtenFor(pandoc), 'lualatex');
  // Fonts by name are read by both engines, but XeLaTeX finds only those installed in the system: a syllabus set in
  // "Source Serif Pro", a font of the TeX installation, was typeset with XeLaTeX and stopped on "installed font not found".
  assert.equal(writtenFor('\\usepackage[no-math]{fontspec}'), 'lualatex');
  assert.equal(writtenFor('\\usepackage{amsmath, polyglossia}'), 'lualatex');
  assert.equal(writtenFor('\\setmainfont{Source Serif Pro}'), 'lualatex');
  assert.equal(writtenFor('\\usepackage{luacode}'), 'lualatex');
  assert.equal(writtenFor('\\directlua{tex.print(1)}'), 'lualatex');
  // What only XeLaTeX has decides for it, fonts or not.
  assert.equal(writtenFor('\\usepackage{fontspec}\n\\RequirePackage{xeCJK}'), 'xelatex');
  assert.equal(writtenFor('\\usepackage{fontspec}\n\\XeTeXlinebreaklocale "zh"'), 'xelatex');
  assert.equal(writtenFor('\\usepackage{fontspec}\n\\ifXeTeX\\fi Set with \\XeTeX{} or \\XeLaTeX.'), 'lualatex', 'a test for the engine and its logo ask for nothing');
  // Nothing that asks for one of them: any engine will do.
  assert.equal(writtenFor('\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amsmath,iftex}'), null);
  assert.equal(writtenFor('% \\usepackage{fontspec}\n\\usepackage{myfontspec}\nThe fontspec package is not used.'), null);
});

test('magicProgram reads the engine a file asks for, and nothing else', () => {
  assert.equal(magicProgram('% !TEX program = xelatex\n'), 'xelatex');
  assert.equal(magicProgram('% !TeX TS-program = lualatex\n'), 'lualatex');
  assert.equal(magicProgram('% !TEX program = rm -rf\n'), null);
  assert.equal(magicProgram('\\documentclass{article}'), null);
});

test('isRootDocument: a file is a main document when \\documentclass is not commented out', () => {
  assert.equal(isRootDocument('% notes\n\\documentclass[11pt]{article}\n'), true);
  assert.equal(isRootDocument('% \\documentclass{article}\n\\section{A}'), false);
  assert.equal(isRootDocument('We discuss the \\textbackslash documentclass line.'), false);
});

test('pretexFor colors comments in the PDF without the document defining the macro', () => {
  const pretex = pretexFor(TEX, '#d9a400');
  // \providecommand first: the macro must exist where no color package could be loaded.
  assert.match(pretex, /\\providecommand\{\\cmt\}\[2\]\{#1\}\\ifdefined\\color\\DeclareRobustCommand\{\\cmt\}\[2\]\{/);
  assert.match(pretex, /\\color\[rgb\]\{0\.851,0\.643,0\.000\}#1/, 'rgb is the one color model every color package knows');
  assert.match(pretex, /\\AtBeginDocument\{/, 'defined at \\begin{document}, after the document\'s own definition');
  // A group around the text stopped the build of a comment on a row of an alignment or of a table ("Extra }, or forgotten \endgroup").
  assert.ok(!/\\begingroup|\\bgroup/.test(pretex), 'no group around the commented text');
  // In a formula the macro is the paper's own "#1": anything put before the text stops "x^\cmt{2}{...}" ("Missing { inserted").
  assert.match(pretex, /\\ifmmode\\expandafter\\@firstoftwo\\else\\expandafter\\@secondoftwo\\fi\{#1\}/);
  assert.ok(!/[%\n]/.test(pretex), 'one line and no %: it is an argument of the command line, read by TeX as one line');
});

test('pretexFor adds nothing when the comment syntax is not a two-argument macro', () => {
  // Defining a macro for some other syntax would change what the document prints.
  assert.equal(pretexFor({ open: '<<', mid: '|', close: '>>', balanced: true }, '#d9a400'), '');
  assert.equal(pretexFor({ open: '\\note{', mid: '}[', close: ']', balanced: true }, '#d9a400'), '');
  assert.match(pretexFor({ open: '\\todo{', mid: '}{', close: '}', balanced: true }, '#3B82F6'), /\{0\.231,0\.510,0\.965\}.*\\DeclareRobustCommand\{\\todo\}\[2\]/);
});

test('definedCommands lists what a LaTeX text defines, however it is defined', () => {
  // A comment macro among these needs no definition from txted.
  const text = ['\\newcommand{\\R}{\\mathbb{R}}', '\\newcommand*\\E{\\mathbb{E}}', '\\renewcommand{\\vec}[1]{\\mathbf{#1}}', '\\providecommand{\\cmt}[2]{#1}',
    '\\DeclareRobustCommand{\\strong}[1]{\\textbf{#1}}', '\\NewDocumentCommand{\\note}{mm}{#1}', '\\def\\a{\\b}', '\\gdef\\g{}', '\\let\\old\\new',
    '% \\newcommand{\\hidden}{}', 'Text with \\used and 50\\% \\newcommand{\\after}{}'].join('\n');
  assert.deepEqual([...definedCommands(text)].sort(), ['E', 'R', 'a', 'after', 'cmt', 'g', 'note', 'old', 'strong', 'vec']);
  assert.deepEqual([...definedCommands('No definition here.')], []);
});

test('subfileMain names the main file a subfile takes its preamble from', () => {
  // The comment macro of a subfile is the one that main file defines.
  assert.equal(subfileMain('% a part\n\\documentclass[../main.tex]{subfiles}\n\\begin{document}'), '../main.tex');
  assert.equal(subfileMain('\\documentclass [ main ] {subfiles}'), 'main.tex');
  assert.equal(subfileMain('\\documentclass[11pt]{article}'), null);
  assert.equal(subfileMain('% \\documentclass[main]{subfiles}\n\\documentclass{article}'), null, 'a commented line names nothing');
});
