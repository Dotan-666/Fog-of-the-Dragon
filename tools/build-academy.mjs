#!/usr/bin/env node
/**
 * Dungeon Master Academy: turns the course text in docs/academy/ (Markdown with YAML front matter) into the data the
 * Academy pages load (Assets/Data/academy/). The Markdown stays the source of truth; run this after editing it:
 *
 *   node tools/build-academy.mjs
 *
 * Output
 *   Assets/Data/academy/catalog.json   stages → modules → lessons (titles, minutes, objectives, FOD features), quizzes, practice
 *   Assets/Data/academy/stage-N.json   lesson HTML and structured quizzes of one stage (loaded when the stage is opened)
 *   Assets/Data/academy/practice.json  worksheets, the starter one-shot, drills (HTML)
 *
 * The Markdown converter covers what the course uses (headings, paragraphs, lists, tables, quotes, rules, code, bold,
 * italic, inline code, http(s) links). All text is escaped first, so the course files can't inject HTML.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'docs/academy');
const OUT = path.join(ROOT, 'Assets/Data/academy');

const STAGES = [
  // expected: the lessons in the curriculum (docs/planning/dungeon-master-academy.md §2.3); a stage opens once they're all written
  { n: 1, expected: 18, title: 'First-Time DM', goal: 'From zero to running your first session.', outcome: 'Run the core rules loop, hold a session zero, prepare and run a one-shot for 3–5 players, handle a simple combat and end the night on time.' },
  { n: 2, expected: 17, title: 'Confident DM', goal: 'Consistent, engaging sessions.', outcome: 'Write memorable NPCs and locations, build balanced encounters, keep combat moving, pace a session around tension, use music and atmosphere, and prepare a session in under an hour.' },
  { n: 3, expected: 14, title: 'Advanced DM', goal: 'Improvisation, storytelling and sophisticated design.', outcome: 'Improvise confidently, structure non-linear adventures, design multi-stage and non-combat encounters, run a setting that reacts to the players, and manage table dynamics.' },
  { n: 4, expected: 10, title: 'Master DM', goal: 'Your personal style and exceptional experiences.', outcome: 'Plan a long-term campaign with arcs and payoffs, handle difficult situations with care, and develop your own style through deliberate reflection.' },
];

// ------------------------------------------------------------------------------------------------ Markdown
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function inline(text) {
  // a few HTML entities authors type in Markdown become their characters first (everything is escaped afterwards)
  let s = esc(String(text).replace(/&nbsp;/g, ' ').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&amp;/g, '&'));
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + '</a>');
  s = s.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_([^_\s][^_]*?)_(?=[^\w]|$)/g, '$1<em>$2</em>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + codes[Number(i)] + '</code>');
  return s;
}
function slug(t) { return String(t).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }

/** Markdown → { html, headings } */
export function markdown(src) {
  const lines = String(src).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const headings = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6} |> ?|\s*([-*]|\d+\.) |\||```|---\s*$)/.test(l);
  function list(start) {
    // a list, with nested items indented by 2+ spaces
    const ordered = /^\s*\d+\. /.test(lines[start]);
    const baseIndent = lines[start].match(/^\s*/)[0].length;
    const items = [];
    let j = start;
    while (j < lines.length) {
      const l = lines[j];
      const m = l.match(/^(\s*)([-*]|\d+\.) (.*)$/);
      if (m && m[1].length === baseIndent) {
        const check = m[3].match(/^\[( |x)\] (.*)$/i);
        items.push({ text: check ? check[2] : m[3], check: check ? check[1].toLowerCase() === 'x' ? 'done' : 'todo' : null, sub: [] });
        j++;
      } else if (m && m[1].length > baseIndent && items.length) {
        const r = list(j);
        items[items.length - 1].sub.push(r.html);
        j = r.end;
      } else if (l.trim() && !isBlockStart(l) && items.length && /^\s{2,}/.test(l)) {
        items[items.length - 1].text += ' ' + l.trim(); // continuation line
        j++;
      } else break;
    }
    const tag = ordered ? 'ol' : 'ul';
    const hasChecks = items.some((it) => it.check);
    const html = '<' + tag + (hasChecks ? ' class="ac-checklist"' : '') + '>' + items.map((it) => '<li' + (it.check ? ' class="is-' + it.check + '"' : '') + '>' +
      (it.check ? '<span class="ac-box" aria-hidden="true"></span>' : '') + inline(it.text) + it.sub.join('') + '</li>').join('') + '</' + tag + '>';
    return { html, end: j };
  }
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,6}) (.*)$/))) {
      const level = m[1].length;
      const text = m[2].trim();
      const id = slug(text);
      if (level === 2 || level === 3) headings.push({ level, text: text.replace(/[*_`]/g, ''), id });
      out.push('<h' + level + ' id="' + id + '">' + inline(text) + '</h' + level + '>');
      i++;
    } else if (/^---\s*$/.test(l)) { out.push('<hr>'); i++; }
    else if (/^```/.test(l)) {
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push('<pre><code>' + esc(body.join('\n')) + '</code></pre>');
    } else if (/^> ?/.test(l)) {
      const body = [];
      while (i < lines.length && /^> ?/.test(lines[i])) body.push(lines[i++].replace(/^> ?/, ''));
      out.push('<blockquote>' + markdown(body.join('\n')).html + '</blockquote>');
    } else if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      const head = cells(rows[0]);
      const bodyRows = rows.slice(/^\|[\s:|-]+\|?\s*$/.test(rows[1] || '') ? 2 : 1);
      out.push('<div class="ac-table"><table><thead><tr>' + head.map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' +
        bodyRows.map((r) => '<tr>' + cells(r).map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
    } else if (/^\s*([-*]|\d+\.) /.test(l)) {
      const r = list(i);
      out.push(r.html);
      i = r.end;
    } else {
      const para = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++].trim());
      if (!para.length) { para.push(lines[i++].trim()); }
      out.push('<p>' + inline(para.join(' ')) + '</p>');
    }
  }
  return { html: out.join('\n'), headings };
}

// ------------------------------------------------------------------------------------------------ front matter
function frontMatter(text) {
  const m = String(text).replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  let key = null;
  m[1].split('\n').forEach((line) => {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && key) { (meta[key] = Array.isArray(meta[key]) ? meta[key] : []).push(unquote(item[1])); return; }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) return;
    key = kv[1];
    const v = kv[2].replace(/\s+#.*$/, '').trim();
    if (v === '') meta[key] = [];
    else if (/^\[.*\]$/.test(v)) meta[key] = v.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean);
    else if (/^-?\d+(\.\d+)?$/.test(v)) meta[key] = Number(v);
    else meta[key] = unquote(v);
  });
  return { meta, body: m[2] };
}
function unquote(v) { return String(v).replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'); }

// ------------------------------------------------------------------------------------------------ quizzes
function quiz(body) {
  const blocks = body.split(/\n(?=### \d+\. )/);
  const intro = blocks.shift();
  const questions = blocks.map((b) => {
    const q = (b.match(/^### \d+\. (.*)$/m) || [])[1] || '';
    const choices = [];
    b.replace(/^- ([A-F])\. (.*)$/gm, (_, k, t) => { choices.push({ key: k, html: inline(t.trim()) }); return ''; });
    const answer = (b.match(/\*\*Answer:\s*([A-F])\*\*/) || [])[1] || null;
    const why = (b.match(/\*\*Why:\*\*\s*([\s\S]*?)(?:\n---|\s*$)/) || [])[1] || '';
    return { html: inline(q), choices, answer, whyHtml: markdown(why.trim()).html };
  }).filter((x) => x.choices.length && x.answer);
  const introHtml = markdown(intro.replace(/^# .*$/m, '').replace(/\n---\s*$/, '')).html;
  return { introHtml, questions };
}

// ------------------------------------------------------------------------------------------------ build
function readDir(dir) { return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : []; }
function minutesFor(words) { return Math.max(3, Math.round(words / 200)); }
function stripTitle(body) { return body.replace(/^\s*# .*\n/, ''); }

fs.mkdirSync(OUT, { recursive: true });
const catalog = { builtAt: new Date().toISOString(), stages: [], practice: [] };
const practice = {};

function addPractice(dir, stage) {
  readDir(dir).forEach((f) => {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    const { meta, body } = frontMatter(raw);
    const title = meta.title || (body.match(/^# (.*)$/m) || [])[1] || f.replace(/\.md$/, '');
    const id = 'p' + (stage || 0) + '-' + f.replace(/\.md$/, '');
    const md = markdown(stripTitle(body));
    const words = body.split(/\s+/).length;
    practice[id] = { title: title.replace(/[*_`]/g, ''), html: md.html, headings: md.headings };
    const kind = /music/i.test(f) ? 'music' : /worksheet|checklist|plan/i.test(f) ? 'worksheet' : /drill/i.test(f) ? 'drills' : /one-shot|adventure/i.test(f) ? 'adventure' : /character/i.test(f) ? 'characters' : 'guide';
    catalog.practice.push({ id, stage: stage || 1, title: practice[id].title, kind, minutes: minutesFor(words) });
  });
}

STAGES.forEach((st) => {
  const dir = path.join(SRC, 'stage-' + st.n);
  const files = readDir(dir);
  const stageData = { lessons: {}, quizzes: {} };
  const modules = {};
  files.forEach((f) => {
    const { meta, body } = frontMatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!meta.id) return;
    const modTitle = String(meta.module || '');
    const modNo = (modTitle.match(/^(\d+\.\d+)/) || [])[1] || (f.match(/^m(\d+)-(\d+)/) || []).slice(1).join('.');
    const mod = modules[modNo] = modules[modNo] || { id: modNo, title: modTitle.replace(/^\d+\.\d+\s*/, ''), lessons: [], quiz: null };
    if (meta.type === 'quiz' || /quiz/.test(f)) {
      const qz = quiz(stripTitle(body));
      stageData.quizzes[meta.id] = qz;
      mod.quiz = { id: meta.id, title: String(meta.title || 'Knowledge check').replace(/^Knowledge check:\s*/i, 'Knowledge check: '), questions: qz.questions.length, minutes: meta.minutes || 5 };
    } else {
      const md = markdown(stripTitle(body));
      // the page header already shows the module, lesson number and minutes
      stageData.lessons[meta.id] = { html: md.html.replace(/^<p><em>Module [^<]*<\/em><\/p>\n?/, ''), headings: md.headings };
      mod.lessons.push({
        id: meta.id, n: meta.lesson || mod.lessons.length + 1, title: meta.title, minutes: meta.minutes || minutesFor(body.split(/\s+/).length),
        objectives: Array.isArray(meta.objectives) ? meta.objectives : [], fod: Array.isArray(meta.fod_features) ? meta.fod_features : [],
      });
    }
  });
  const mods = Object.values(modules).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  mods.forEach((m) => m.lessons.sort((a, b) => a.n - b.n));
  const lessonCount = mods.reduce((n, m) => n + m.lessons.length, 0);
  catalog.stages.push(Object.assign({}, st, { available: lessonCount > 0 && lessonCount >= st.expected, writing: lessonCount > 0 && lessonCount < st.expected, lessons: lessonCount, minutes: mods.reduce((n, m) => n + m.lessons.reduce((k, l) => k + l.minutes, 0) + (m.quiz ? m.quiz.minutes : 0), 0), modules: mods }));
  const stageFile = path.join(OUT, 'stage-' + st.n + '.json');
  if (lessonCount >= st.expected) fs.writeFileSync(stageFile, JSON.stringify(stageData));
  else if (fs.existsSync(stageFile)) fs.unlinkSync(stageFile); // a stage that's still being written isn't published
  addPractice(path.join(dir, 'practice'), st.n);
});
addPractice(path.join(SRC, 'practice'), 1);

fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 1));
fs.writeFileSync(path.join(OUT, 'practice.json'), JSON.stringify(practice));
const total = catalog.stages.reduce((n, s) => n + s.lessons, 0);
console.log('Academy built: ' + total + ' lessons in ' + catalog.stages.filter((s) => s.available).length + ' stage(s), ' +
  catalog.stages.reduce((n, s) => n + s.modules.filter((m) => m.quiz).length, 0) + ' quizzes, ' + catalog.practice.length + ' practice materials → ' + path.relative(ROOT, OUT));
