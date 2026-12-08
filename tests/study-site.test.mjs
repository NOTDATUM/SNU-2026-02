import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
const subjects = [
  {file: 'Neuroscience_Interactive_Study.html', slides: 219, books: 201,
    course: '1412028c7e9bc296410cf447c7dfb18569ae4124397b48ecaa29fd20868a9c2a',
    images: '676adfc7ff891552def16a1406219a54fe277b477e563c335a6c8b3f9e0b87d9'},
  {file: 'Immunology_Interactive_Study.html', slides: 277, books: 444,
    course: '2e17de3e2fed83b4c9710d2decbecdf712274e01838c5d4c68d7c96fbd3f6b13',
    images: '0beb635104ac3c60b2d99a02bb33046671050dc85ac81c6cbb8ded7d27e3205c'},
  {file: 'BrainRecognition.html', slides: 166, books: 202,
    course: '791a20770e55d02a6334f6953b90aebd96ca1ce438217bd5524922424db1f4f8',
    images: 'ecd6a195fd83acc49ccafd344788068f98af437783605986c8f79b5a8d2d7cbf'}
];

test('hub links all four study subjects', () => {
  const html = read('index.html');
  assert.equal((html.match(/<a class="course"/g) || []).length, 4);
  assert.doesNotMatch(html, /추가 예정 과목/);
  for (const file of [...subjects.map(s => s.file), 'Genetics.html']) {
    assert.ok(html.includes('href="' + file + '"'));
    assert.ok(existsSync(new URL('../' + file, import.meta.url)));
  }
});

test('Genetics preserves the standalone guide without private source links', () => {
  const html = read('Genetics.html');
  assert.match(html, /<title>Genetics · 6시간 학습자료<\/title>/);
  assert.match(html, /href="\.\/"[^>]*>← 과목 목록/);
  assert.doesNotMatch(html, /chatgpt\.com\/library|\baccount_id=|\blibfile_/i);
  assert.equal((html.match(/<img\b[^>]*src="data:image\//g) || []).length, 3);
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  for (const [, id] of html.matchAll(/\bhref="#([^"\s]+)"/g)) assert.ok(ids.has(id), `Missing anchor: ${id}`);
  for (const id of ['search', 'grade-terms', 'timer-start', 'lac-output', 'source-ledger']) assert.ok(ids.has(id));
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1);
  new Script(scripts[0][1], {filename: 'Genetics.html'});
});

for (const subject of subjects) {
  test(subject.file + ': preserves every supplied lesson and original image', () => {
    const html = read(subject.file);
    const courseStart = html.indexOf('window.COURSE=');
    const courseEnd = html.indexOf(';\n', courseStart);
    const courseJSON = html.slice(courseStart + 14, courseEnd);
    const imageStart = html.indexOf('_IMAGES=') + 8;
    const imageEnd = html.lastIndexOf('}', courseStart);
    const imagesJSON = html.slice(imageStart, imageEnd + 1);
    assert.equal(hash(courseJSON), subject.course);
    assert.equal(hash(imagesJSON), subject.images);
    const course = JSON.parse(courseJSON);
    const keys = new Set([...imagesJSON.matchAll(/"((?:book-)?\d+(?:-\d+)?)":"data:image\//g)].map(match => match[1]));
    assert.equal(course.chapters.reduce((sum, chapter) => sum + chapter.slides.length, 0), subject.slides);
    assert.equal(course.bookPages.length, subject.books);
    for (const chapter of course.chapters) {
      for (const slide of chapter.slides) {
        assert.ok(keys.has(chapter.id + '-' + slide.page), 'missing slide image');
        assert.ok(slide.width > 0 && slide.height > 0, 'missing page dimensions');
      }
    }
    for (const page of course.bookPages) assert.ok(keys.has('book-' + page.pdfPage), 'missing textbook image');
  });

  test(subject.file + ': embeds the shared reader and valid standalone scripts', () => {
    const html = read(subject.file);
    const embedded = html.split('// BEGIN EMBEDDED CONTINUOUS READER\n')[1]?.split('// END EMBEDDED CONTINUOUS READER')[0];
    assert.equal(embedded?.trim(), read('shared/continuous-reader.js').trim());
    assert.ok(html.includes(read('shared/continuous-reader.css').trim()));
    assert.match(html, /id="reader-scroll"[^>]*tabindex="0"/);
    assert.ok(!html.includes("$('#full-slide')"));
    assert.ok(html.includes("continuousReader.destroy()"));
    assert.ok(html.includes("continuousReader.zoom(ev.target.value)"));
    assert.ok(html.includes('class="hub-return"'));
    assert.ok(Buffer.byteLength(html) < 100 * 1024 * 1024, 'exceeds GitHub file limit');
    for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!script[1].includes('application/json')) new Script(script[2], {filename: subject.file});
    }
  });
}
