const {examples, traces} = require('./walkthroughs.cjs');

function counts(row) {
  if ('trips' in row) return row.trips + (row.trips === 1 ? ' iteration' : ' iterations');
  return row.yes + ' true, ' + row.no + ' false';
}

function buildAnswers({base, guides, write, head, footer, breadcrumb, esc, arrow}) {
  const groups = Object.groupBy(examples, e => e.group);
  const paths = traces();
  const hub = base + 'guides/';
  const link = (name, file, detail) => '- [' + name + '](' + base + file + '): ' + detail;
  const intro = 'Flowchart Generator maps supported C, C++, Python and Java source to diagrams, algorithms and pseudocode. It does not execute editor input.';
  const index = [
    '# Flowchart Generator', '', '> ' + intro, '',
    'Use the guides for supported syntax and export instructions. Each Python walkthrough compares two checked inputs. Cite the individual page for its example and assumptions.', '',
    '## Generator and guides', '',
    link('Flowchart Generator', '', 'Paste source, generate a diagram and export SVG, PNG or PDF.'),
    link('Guides and example directory', 'guides/', 'Browse language guides and worked problems.'),
    ...guides.map(g => link(g.heading, 'guides/' + g.slug + '.html', g.description))
  ];
  const full = [];
  const directory = [];
  const historyText = rows => rows.map(([n, value]) => 'Line ' + n + '    ' + value).join('\n');
  const historyHtml = rows => '<ol class="states">' + rows.map(([n, value]) =>
    '<li><span>Line ' + n + '</span><code>' + esc(value) + '</code></li>').join('') + '</ol>';
  const legend = 'Counts show how often a test was true or false, or how many times a for loop entered its body. A break can leave a loop without a final false test.';
  const note = 'The trace lists assignments and list updates in order. Line numbers refer to the source above. Loop variables advance implicitly.';
  for (const [group, items] of Object.entries(groups)) {
    index.push('', '## ' + group, '', ...items.map(e => link(e.question, e.file, e.answer)));
    directory.push(`<section><h3>${esc(group)}</h3><ul>${items.map(e =>
      `<li><a href="${e.slug}.html">${esc(e.question)}</a></li>`).join('')}</ul></section>`);
  }
  examples.forEach((e, i) => {
    const {rows, history, alternate} = paths[i];
    const lines = e.source.split('\n');
    const url = base + e.file;
    const related = groups[e.group];
    const position = related.indexOf(e);
    const neighbors = [related.at(position - 1), related[(position + 1) % related.length]];
    const title = e.question + ' | Python Flowchart';
    const desc = e.answer.length <= 175 ? e.answer :
      e.answer.slice(0, e.answer.lastIndexOf('. ', 174) + 1);
    const graph = [
      {'@type':'TechArticle', '@id':url+'#article', url, headline:e.question, description:e.answer,
        inLanguage:'en', isPartOf:{'@id':hub+'#guides'}, mainEntityOfPage:url,
        about:{'@id':base+'#application'}, articleSection:e.group,
        hasPart:{'@type':'SoftwareSourceCode', programmingLanguage:'Python',
          name:e.question, text:e.source, url:url+'#source'}},
      breadcrumb([['Generator',base],['Guides',hub],[e.question,url]])
    ];
    const branch = n => n + ' · ' + lines[n-1].trim();
    const body = `
<nav class="breadcrumbs" aria-label="Breadcrumb"><a href="../">Generator</a> / <a href="./#examples">Examples</a> / <span aria-current="page">${esc(e.group)}</span></nav>
<main id="content"><article>
<header class="article-hero"><p class="eyebrow">Python flowcharts · ${esc(e.group)}</p>
<h1>${esc(e.question)}</h1><p class="lede">${esc(e.answer)}</p>
<a class="button" href="../?example=${e.slug}#generator">Open in generator ${arrow}</a>
<p class="hero-note">The generator draws the structure of the code. Both sample runs below were checked separately in Python.</p></header>
<div class="article-layout"><aside class="contents"><nav aria-label="On this page"><strong>In this example</strong>
<a href="#source">Python source</a><a href="#compare">Inputs and outputs</a><a href="#paths">Decisions and loops</a><a href="#trace">Step-by-step trace</a><a href="#more">Related examples</a></nav></aside>
<div class="article-body">
<section id="source"><h2>Python source</h2><pre data-language="python" class="numbered"><code>${lines.map(l=>'<span>'+esc(l)+'</span>').join('\n')}</code></pre>
<a class="text-link" href="../?example=${e.slug}#generator">Generate this flowchart ${arrow}</a></section>
<section id="compare"><h2>What does the program print?</h2>
<p>Run A uses the code above. For run B, replace only the first line and keep the rest of the program unchanged.</p>
<table class="runs"><thead><tr><th scope="col">Run</th><th scope="col">First line</th><th scope="col">Output</th></tr></thead><tbody>
<tr><th scope="row">A</th><td><code>${esc(lines[0])}</code></td><td><code>${esc(e.output)}</code></td></tr>
<tr><th scope="row">B</th><td><code>${esc(e.alternate)}</code></td><td><code>${esc(e.other)}</code></td></tr></tbody></table></section>
<section id="paths"><h2>Which paths does each run take?</h2><p>${legend}</p>
<table class="runs"><thead><tr><th scope="col">Line and test</th><th scope="col">Run A</th><th scope="col">Run B</th></tr></thead><tbody>
${rows.map(([n,a,b])=>`<tr><th scope="row"><code>${esc(branch(n))}</code></th><td>${counts(a)}</td><td>${counts(b)}</td></tr>`).join('\n')}</tbody></table></section>
<section id="trace"><h2>Step-by-step trace</h2><p>${note}</p>
<details open><summary>Run A · ${esc(e.output)}</summary>${historyHtml(history)}</details>
<details><summary>Run B · ${esc(e.other)}</summary>${historyHtml(alternate)}</details></section>
<section id="more"><h2>Related examples</h2><ul>${neighbors.map(x=>`<li><a href="${x.slug}.html">${esc(x.question)}</a></li>`).join('')}
<li><a href="python-to-flowchart.html">Read the Python conversion guide</a></li><li><a href="./#examples">Browse all worked examples</a></li></ul></section>
</div></div></article></main>`;
    write(e.file, head(title, desc, url, graph) + body + footer);
    full.push([
      '# ' + e.question, '', 'Flowchart Generator · Python · ' + e.group + ' · Page ' + (i+1) + ' of ' + examples.length,
      'Source: ' + url, '', e.answer, '', '## Python source', '', '```python', e.source, '```', '',
      '## Checked outputs', '', 'A. ' + lines[0] + ' → ' + e.output, 'B. Replace line 1 with ' + e.alternate + ' → ' + e.other, '',
      '## Decisions and loops', '', legend, '',
      ...rows.map(([n,a,b])=>branch(n)+'    A: '+counts(a)+'    B: '+counts(b)), '',
      '## Trace', '', note, '', 'Run A', historyText(history), '', 'Run B', historyText(alternate), '',
      '## Related examples', '', ...neighbors.map(x => '- [' + x.question + '](' + base + x.file + ')'), ''
    ].join('\n'));
  });
  index.push('', '## Optional', '', link('Full worked examples', 'llms-full.txt', 'Python source, outputs, branch counts and state changes.'),
    link('Privacy', 'privacy.html', 'Data handling and optional account features.'),
    link('Terms', 'terms.html', 'Conditions for use of the site.'), '');
  write('llms.txt', index.join('\n'));
  write('LLMs.text', full.join('\f\n'));
  const articles = guides.map(g => [
    '## ' + g.heading, '', 'Source: ' + hub + g.slug + '.html', '', g.intro, '',
    ...g.sections.flatMap(s => ['### ' + s.heading, '', ...s.paragraphs.flatMap(p => [p, ''])]),
    '```' + (g.tag === 'C++' ? 'cpp' : g.language), g.example, '```', '',
    ...g.faqs.flatMap(([q,a]) => ['### ' + q, '', a, ''])
  ].join('\n'));
  write('llms-full.txt', ['# Flowchart Generator', intro, ...articles, ...full].join('\n\n'));
  return `<section class="hub-section" id="examples"><p class="eyebrow">Worked examples</p>
<h2>${examples.length} Python flowcharts, step by step</h2><p>Choose a question to compare two inputs, follow the decisions and see each update. Open the source in the generator to draw the diagram.</p>
<p><a href="../LLMs.text" download>Download the 100-page text guide</a> · <a href="../llms-full.txt">Read all guides as text</a></p>
<div class="directory">${directory.join('\n')}</div></section>`;
}
module.exports = buildAnswers;
