const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

// Each fixture starts with slug | question | answer | output | alternate first line | alternate output.
const examples = [];
let group;
for (const block of fs.readFileSync(path.join(__dirname, 'walkthroughs.txt'), 'utf8')
    .replace(/\r\n/g, '\n').trim().split('\n\n')) {
  if (block.startsWith('# ')) {
    group = block.slice(2);
    continue;
  }
  const [header, ...lines] = block.split('\n');
  const [slug, question, answer, output, alternate, other] = header.split('|');
  if (!group || !other || !lines.length || !/^[a-z0-9-]+$/.test(slug)) throw Error(header);
  examples.push({slug, group, question, answer, output, alternate, other,
    source: lines.join('\n'), file: 'guides/' + slug + '.html'});
}

function traces() {
  const run = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
    ['-I', path.join(__dirname, 'trace-examples.py')],
    {input: JSON.stringify(examples), encoding: 'utf8', timeout: 15000});
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error(run.stderr);
  return JSON.parse(run.stdout);
}
module.exports = {examples, traces};
