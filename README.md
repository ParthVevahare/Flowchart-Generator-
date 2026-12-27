# Code to Flowchart

**[Open the live Flowchart Generator →](https://parthvevahare.github.io/Flowchart-Generator-/)**

A static, browser-based flowchart generator for structured C/C++, Python, and Java programs. Serve this directory with any static web server; no build step is required.

## Personal cloud library

**My Codes** adds Google Sign-In, private libraries with 300+ programs and no count cap, automatic saving, search/filter/sort, favorites, duplication, source download/copy and recoverable Trash. It reuses the existing editor and generator. Guest editing continues without Firebase.

Cloud features require the owner to finish [Firebase setup](FIREBASE_SETUP.md), populate `firebase-config.js`, and deploy the supplied Firestore rules/index settings. Email-update preferences are stored in Firebase; no mailing service is connected and no emails are sent.

Use Node.js 24.12+ for the full suite. Run `npm ci`, `npm test`, `npm run test:ui` (after `npx playwright install chromium`) and `npm run test:rules` (Java 21+) for the full regression, browser and isolated Firestore suites. The latter verifies 301 programs and account isolation without production data.

## Workspace

- Paste code or choose an example, open **Language and examples** (the sliders button) when needed, and choose **Generate Flowchart** (Ctrl/Cmd + Enter).
- The source editor colors keywords, strings, comments, numbers and function names for C/C++, Python and Java. Highlighting follows the selected or detected language and adapts to light/dark mode. Editing and copying preserve the exact original source.
- Each function gets its own naturally sized page, starting with the entry point when present. Switch pages with the function tabs or chevrons. Focus a tab and use the arrow keys, Home or End to navigate. Both PDF options include every page. Print PDF fits each function on A4 with at least 12 mm margins. Download PDF preserves natural dimensions. PNG, SVG and the algorithm follow the selected function. Pseudocode covers the whole program. Calls to known helpers use subprocess shapes; hover over a node for its call references. `RETURN` resumes at the calling step. Recursive functions are drawn once, and helper references are not drawn as execution paths between functions.
- In **Settings → Diagram theme**, choose **Academic** for plain black ink or **Handwritten** for curved strokes and ruled paper. Handwriting uses the device's available cursive fonts. Both styles apply to the preview and exported files.
- **Wrap long sequences into columns** is enabled by default for eligible straight-line top-to-bottom flows of at least 12 nodes. Follow the arrows down each column, then across to the next. Disable the setting for a single column. Decisions and loops retain their connected layouts. A4 orientation follows each page's proportions.
- Zoom, fit, pan, or enter fullscreen. When the canvas has keyboard focus, use `+`/`-` to zoom, `0` to fit, and arrow keys to pan.
- SVG keeps the original vectors. PNG renders at up to 300 DPI within browser memory limits (8,192 pixels per side and 24 million pixels). Both PDF options use raster images. Use SVG for the finest detail.
- Editing or resetting code invalidates the previous result and disables export until the next successful generation.

### Interactive workspace

- Drag the divider to resize the source panel. Double-click to reset, or focus it and use arrow keys. Collapse the editor with the split-panel button. Use Page Up and Page Down to move between functions in fullscreen.
- Turn **Live** on to generate 750 ms after typing stops. Source changes invalidate the previous result immediately. The splitter, live setting, mini-map and collapsed state are stored locally.
- Click a source line or diagram node to see its counterpart. On the canvas, use the bracket keys to select nodes, Enter to follow a call, and Escape to clear. Dragging pans without selecting text. The mini-map supports click and drag navigation.
- **Functions** shows direct calls. Click a function to jump there, then use the back arrow. A selected call also has an Open button.
- **Edit** lets you drag nodes, change labels and undo up to 30 changes. Arrows follow the shape during a drag. Moving or undoing a move keeps the current zoom and pan. A move is rejected when the router cannot find a clear path. Label changes reflow that page. These are visual edits for the current diagram and exports. Regeneration clears them and leaves the original source in charge of simulation and explanations.
- **History** tracks up to 24 generated or saved versions of the open document. It is temporary by default. Keeping copies on this device is opt-in per program and limited to 450,000 source characters. Copies may remain after signing out. Turn off local history to remove the stored copies. Restoring a library version follows normal autosave behavior.

### Simulation

Choose **Simulate**, enter input values separated by commas or whitespace, and press **Run**. Play, step or drag the timeline. **Table** shows variable snapshots, decisions and output. Click a row number to revisit a step. A run starts at the program entry point even if a helper tab is open. If there is no entry point, the selected function runs alone. Each call has its own local variables.

The simulator walks the original control-flow graph with a restricted expression interpreter. It supports common integer programs, comparisons, basic I/O, loops, switch, direct calls, recursion and a subset of Python lists and strings. It does not run native code or provide full language semantics. For C, the simulator supports one-dimensional integer arrays (up to 256 elements), indexed input, and integer references passed to helpers. It does not model arbitrary C memory, type overflow, Python imports, arbitrary classes or advanced parser constructs. A run stops at 800 graph nodes, 24 call frames or the data limits. Unsupported operations may produce a partial trace. Check a real compiler or interpreter for authoritative results.

### Sharing and offline use

**Export → Read-only link** creates a snapshot of the active page. The compressed SVG is in the URL fragment. It can contain sensitive diagram labels. Anyone with the link can read it, and copies cannot be recalled. The viewer uses a passive image and needs a modern browser with gzip support. For oversized links use Download SVG or PNG.

On HTTPS or localhost choose **Offline → Save for offline use**. The service worker caches an allowlist of public app files for this project only. The editor, generator, simulator and image exports work without the network. Sign-in, cloud sync and the on-demand PDF library need connectivity. Run `npm run version:assets` after editing workspace assets to refresh the offline manifest.

## Supported syntax

The parser deliberately accepts a structured subset rather than silently turning unfamiliar text into process boxes:

- Typed C/C++ functions and Java methods in simple class containers; Python functions and top-level scripts.
- Variable declarations and assignments, arithmetic and comparisons, function calls, arrays/indexing, and common input/output operations.
- C `struct`, `union`, and `enum` definitions, forward declarations, `typedef` aliases, designated initializers, compound literals, member access, and common function pointer declarations.
- Conditions, `while`, `for`, `do/while` (C/Java), `break`, `continue`, `return`, and conventional `switch/case` statements (C/Java).
- Python literals, tuples, lists, dictionaries, basic type annotations in function signatures, and imports.

### Advanced programs

The browser also includes Lezer grammars for Java, Python and C++. The advanced parser converts grammar nodes into structured statements shared by the graph, algorithm and pseudocode views. Source expressions remain visible inside their enclosing step.

| Language | Examples covered by regression tests |
| --- | --- |
| Java | Generic interface signatures, implementation methods, an unqualified recursive method call, returned and initialized switch expressions with arrow expression arms and block yields |
| Python | Classes with decorated async methods, list comprehensions, iteration, yield/await, exceptions with typed handlers, returns through finally |
| C++ | Template structs, pointer members and dereferences, STL vector initialization, references in range loops, local lambda definitions, indirect calls, continue in a counted loop |

Each executable method or lambda body has its own function panel. Interface signatures and uninitialized fields have no executable steps. The advanced writer displays collection operations, comprehensions, generator expressions and await as source expressions. It does not expand library implementations, comprehension iteration, coroutine scheduling, or generator resumption. A call through a receiver or callable value retains its spelling. Only an unqualified Java self-call receives a recursion reference in the advanced path.

Java class and instance field initializers appear in separate initialization panels with their initializer blocks in source order. These panels show the source operations for each phase. JVM class-loading triggers, compile-time constant folding, and constructor or superclass dispatch are outside the model. In nested Java try-with-resources blocks, acquisitions run left to right. Each exit closes successfully acquired, non-null resources in reverse order before its catch or finally. A close failure during propagation is suppressed on the pending exception. The JDBC fixture exercises this without connecting to a database.

Protected evaluations have a conservative exception edge. Typed handlers are tested in source order. Unmatched exceptions propagate, and finally runs on ordinary and abrupt exits. The analysis does not infer runtime types or the exact set of exceptions an expression can raise.

Unsupported constructs include overload resolution, macros requiring preprocessing, C++ destructor unwinding, switch patterns and switch expressions embedded inside larger expressions, Python context managers, nested Python function definitions and dynamic dispatch. Initialized C++ fields and top-level C++ object initialization require separate modeling. Unsupported statement forms and grammar errors identify their source line. The grammars recognize syntax without compiler type checking or full semantic validation.

The input limit is 50,000 characters. The original parser limits programs to 12,000 tokens, 20 functions and 500 steps. The advanced path bounds syntax tree depth and size, limits executable definitions to 20, and caps each expanded control-flow graph at 5,000 nodes.

Run `npm run build:parser` after editing `advanced-parser.js`, followed by `npm run version:assets`. Commit the generated browser bundle with the source. Its dependencies and versions are recorded in the npm lockfile, and their MIT notice is in `vendor/LEZER-LICENSE`.

## Checks

Requires Node.js 22 or later for the dependency-free regression suite:

```sh
node --test tests/core.test.cjs
```

Run `npm test` for the full core, graph and library checks. The suite covers all built-in examples, valid and invalid syntax, language detection, control-flow context, separate function pages, recursive calls, renderer isolation from the parsed program, branch joins, nested transfers, switch fallthrough, graph/source execution comparisons and layout geometry.

## Generation pipeline

`syntax.js` and the existing parsers produce validated statement structures. `flowchart.js` builds a separate graph with explicit successors: branches share continuations, loops have dedicated condition/update targets, and abrupt transfers have no fallthrough. Consecutive assignments/declarations are grouped up to three statements, keeping calls and input/output separate. Unreachable nodes are removed; graph validation checks successor counts, branch labels, terminal exits and edge destinations.

The locally bundled ELK.js 0.11.0 engine calculates node positions, orthogonal connector routes and edge-label positions. Layout-only reversal of loop feedback edges keeps the entry above the body; arrows are restored to their original direction before rendering. For decision graphs of up to 100 edges with visible crossings, the renderer tries a second ordering and keeps it only if it reduces crossings. Complex graphs can still have crossings. `diagram-export.js` supplies proportional raster dimensions, custom PDF page sizes and PNG density metadata. Layout does not change semantic graph edges or execute user code. Graph validation checks structural control flow, rather than proving satisfiability of arbitrary runtime predicates.

The browser interaction suite additionally requires Playwright and Chromium:

```sh
npm install --no-save playwright
npx playwright install chromium
node --test tests/ui.test.cjs
```

It checks keyboard navigation, contrast in both themes, short-window errors, long-file error positioning, Reset recovery, PDF loading/retry, stale-export protection, and mobile control sizing. External services are intercepted during these checks.

Tab and Shift+Tab move between controls; Ctrl/Command + ] inserts four spaces in the editor. Reset exposes a Restore action, and Ctrl/Command + Z also recovers the cleared source until the next edit or example selection.

The page loads its existing jsPDF CDN dependency only when PDF export is requested, with retry feedback if loading fails. Visit-counter/analytics services remain unchanged. Custom interface icons are inline SVG with no external icon library.

## Diagram settings

Use **Settings** in the diagram toolbar for custom true/false labels, statement
grouping, decorated edge labels, five themes, four directions, font size,
width/height scales and compact spacing. Every setting has a local SVG icon.
Apply commits changes, Cancel/Escape discards the draft, and Reset restores the
draft defaults. Settings persist only in the current browser when storage is
available. They affect preview and exports without editing source code.

## Guides and search discovery

The [guide index](https://parthvevahare.github.io/Flowchart-Generator-/guides/)
contains C, C++, Python and Java walkthroughs, control-flow explanations,
algorithm/pseudocode help and an export guide. Use **Try this example** to load
a checked example directly into the generator. Edit `scripts/guide-content.cjs`
and run `npm run build:guides` to update the static pages and sitemap.

The [sitemap](https://parthvevahare.github.io/Flowchart-Generator-/sitemap.xml)
contains 11 public URLs. If Search Console already displays the project prefix
ending in `/`, enter `sitemap.xml` with **no leading slash**. See [SEO.md](SEO.md)
for the exact submission and deployment checks.

## Browser cache compatibility

After editing JavaScript or CSS, run `npm run build:guides`, then
`npm run version:assets`. Entry-point script and stylesheet URLs carry content
fingerprints so a fresh page cannot reuse an older incompatible module from
the browser cache. `npm run check:assets` and the asset-cache regression tests
prevent stale fingerprints from being deployed. Fingerprints normalize Git
text line endings so Windows and Linux produce the same versions.
