Hi, and thanks in advance for contributing to Mapbox GL. Here's how we work. Please follow these conventions when submitting an issue or pull request.

## Preparing your Development Environment

### OSX

Install the Xcode Command Line Tools Package
```bash
xcode-select --install
```

Install [nvm](https://github.com/nvm-sh/nvm) following the instructions [here](https://github.com/nvm-sh/nvm?tab=readme-ov-file#install--update-script)

Clone the repository
```bash
git clone git@github.com:mapbox/mapbox-gl-js.git
```

Install the node version defined in `.nvmrc`
```bash
nvm install
```

Install node module dependencies
```bash
npm install
```

### Linux

Install [git](https://git-scm.com/), [GNU Make](http://www.gnu.org/software/make/), and libglew-dev
```bash
sudo apt-get update
sudo apt-get install build-essential git libglew-dev libxi-dev
```

Install [nvm](https://github.com/nvm-sh/nvm) following the instructions [here](https://github.com/nvm-sh/nvm?tab=readme-ov-file#install--update-script)

Clone the repository
```bash
git clone git@github.com:mapbox/mapbox-gl-js.git
```

Install the node version defined in `.nvmrc`
```bash
nvm install
```

Install node module dependencies
```bash
npm install
```

### Windows

Install [git](https://git-scm.com/), [npm and node-gyp](https://github.com/Microsoft/nodejs-guidelines/blob/master/windows-environment.md#compiling-native-addon-modules) and [nvm](https://github.com/nvm-sh/nvm)

Clone the repository
```bash
git clone git@github.com:mapbox/mapbox-gl-js.git
```

Install the node version defined in `.nvmrc`
```bash
nvm install
```

Install node module dependencies
```bash
npm install
```

## Serving the Debug Pages

Start the debug server

```bash
MAPBOX_ACCESS_TOKEN={YOUR_MAPBOX_ACCESS_TOKEN} npm start
```

Open the catalog of debug pages at [http://localhost:9966/debug/](http://localhost:9966/debug/)

The catalog is generated on request from the `description` and `mapbox:*` meta tags each page
declares, so a page you add or annotate shows up on reload. It is not a committed file. To write
it out for serving `debug/` some other way:

```bash
npm run generate-debug-index
```

## Adding a Debug Page

Every page under `debug/` declares what it is for, so the catalog can list it. The catalog is what keeps the folder discoverable and reviewable.

Add the following to the page's `<head>`. CI fails if either required tag is missing or malformed:
- `description`: One sentence about what the page shows and when you would reach for it. Describe purpose, not mechanism.
- `mapbox:role`: What kind of page it is. Each role becomes a section in the catalog.
- `mapbox:in-release-testing` (optional): Records that the page is loaded by `test/release/index.js`. That file is the authoritative list, so add the page there first.
- `mapbox:issue` (optional): Link to the GitHub issue, if there is one.

| role | the page is |
|---|---|
| `tool` | an instrument you open to debug or to get a job done: a stats or log readout, a test harness, a local-vs-released comparison, a deliberately blank starting point |
| `feature` | a demonstration of a documented API, style property or behavior |
| `env` | a page about build artifacts or host-environment integration |
| `perf` | a throughput or stress page, read by eye |
| `repro` | a page tied to one issue |

```html
<meta name="description" content="`map.getBounds()` drawn back onto the map as a polygon and refreshed on `rotateend` — where bounds go wrong under pitch and terrain.">
<meta name="mapbox:role" content="feature">
<meta name="mapbox:in-release-testing" content="true">
```

And for a repro page:

```html
<meta name="mapbox:issue" content="https://github.com/mapbox/mapbox-gl-js/issues/7517">
```

### Notes
- Filenames are kebab-case: `camera-for-bounds.html`, not `cameraForBounds.html` or
`camera_for_bounds.html`.
- Name repro pages after the issue number and put them under `debug/repro/`. Add tests too, so the
page can be retired once the fix is verified.
- Consider whether the page really belongs in `debug/`. Do the tests already cover it? Will it still
be interesting once your change lands? If you are unsure, leave it out.

## Creating a Standalone Build

A standalone build allows you to turn the contents of this repository into `mapbox-gl.js` and `mapbox-gl.css` files that can be included on an html page.

To create a standalone build, run
```bash
npm run build-prod
npm run build-css
```

Once those commands finish, you will have a standalone build at `dist/mapbox-gl.js` and `dist/mapbox-gl.css`

## Writing & Running Tests

See [`test/README.md`](./test/README.md).

## Code Conventions

* We use [`error` events](https://www.mapbox.com/mapbox-gl-js/api/#Map.event:error) to report user errors.
* We use [`assert`](https://nodejs.org/api/assert.html) to check invariants that are not likely to be caused by user error. These `assert` statements are stripped out of production builds.
* We use the following ES6 features:
  * `let`/`const`
  * `for...of` loops
  * Arrow functions
  * Classes
  * Template strings
  * Computed and shorthand object properties
  * Default parameters
  * Rest parameters
  * Destructuring
  * Modules
  * Spread (`...`) operator
  * Iterators and generators
  * "Library" features such as `Map`, `Set`, `array.find`, etc.

The conventions for module exports are:

* No exported "namespace objects" -- modules should export either classes or functions, with an occasional exception as needed for stubbing.
* If a module exports something with the same name as the file name (modulo case), it should be the default export.
* Anything else should be a named export.

### Version Control Conventions

* We use [rebase merging](https://git-scm.com/book/en/v2/Git-Branching-Rebasing) (as opposed to [basic merging](https://git-scm.com/book/en/v2/Git-Branching-Basic-Branching-and-Merging#Basic-Merging)) to merge branches

Here is a recommended way to get setup:
1. Fork this project
2. Clone your new fork, `git clone git@github.com:GithubUser/mapbox-gl-js.git`
3. `cd mapbox-gl-js`
4. Add the Mapbox repository as an upstream repository: `git remote add upstream git@github.com:mapbox/mapbox-gl-js.git`
5. Create a new branch `git checkout -b your-branch` for your contribution
6. Write code, open a PR from your branch when you're ready
7. If you need to rebase your fork's PR branch onto main to resolve conflicts: `git fetch upstream`, `git rebase upstream/main` and force push to Github `git push --force origin your-branch`

### Syncing with Mapbox Internal Codebase

* We use [Copybara](https://github.com/google/copybara) to sync changes between this public GitHub repository and the Mapbox internal codebase
* After your PR is approved and reviewed, the GL JS team manually merges it into the Mapbox internal codebase
* Once merged internally, Copybara automatically syncs the changes back to this public repository
* **Note:** Your PR will appear as "Closed" rather than "Merged" on GitHub after it has been merged internally. This is expected - the changes are included via our internal sync process
* **PR Policy Check:** A required status check prevents direct merges to this repository. This is intentional - your PR will be reviewed here first, then imported and reviewed internally if approved. Changes are synced back to this repository after internal merge.

```mermaid
flowchart TB
    A[New PR] --> B[Review]
    B --> C[Approved]
    C --> D[Merge to Internal]
    D --> E[Copybara Sync]
    E --> F[Public Repo]
    F --> G[PR Closed]
```

## Changelog Conventions

`CHANGELOG.md` is a valuable document many people read. It contains a formatted, lightly editorialized history of changes in the project. Pull requests are the unit of change and are normally categorized and summarized when reviewed. The `Unreleased` section is updated in each pull request and curated during release preparation.

Every pull request must either add a top-level bullet to the `Unreleased` section of `CHANGELOG.md` or have the `skip_gl_js_changelog` label. The repo-wide `skip changelog` label also bypasses the check. CI enforces this requirement.

What warrants a changelog entry?

- Any change that affects the public API, visual appearance or user security *must* have a changelog entry
- Any performance improvement or bugfix *should* have a changelog entry
- Any contribution from a community member *may* have a changelog entry, no matter how small (accompanied by a hat-tip in the final changelog: `(h/t [<user>](https://github.com/<user>))`)
- Any documentation related changes *should not* have a changelog entry
- Any regression change introduced and fixed within the same release *should not* have a changelog entry
- Any internal refactoring, technical debt reduction, render test, unit test or benchmark related change *should not* have a changelog entry
- Any PR labeled `skip_gl_js_changelog` or `skip changelog` *should not* have a changelog entry

A changelog entry should:

- be descriptive and concise; it should explain the change to a reader without context
- describe the surface bug and not the underlying problem. This might require some research.

## Documentation Conventions

API documentation is written as [JSDoc comments](http://usejsdoc.org/) and processed with [documentationjs](http://documentation.js.org/) in the source code of [mapbox-gl-js](https://github.com/mapbox/mapbox-gl-js).

* Classes, methods, events, and anything else in the public interface must be documented with JSDoc comments. Everything outside of the public interface may be documented and must be tagged as `@private`.
* Text within JSDoc comments may use markdown formatting. Code identifiers must be surrounded by \`backticks\`.
* Documentation must be written in grammatically correct sentences ending with periods.
* Documentation must specify measurement units when applicable.
* Documentation descriptions must contain more information than what is obvious from the identifier and JSDoc metadata.
* Class descriptions should describe what the class *is*, or what its instances *are*. They do not document the constructor, but the class. They should begin with either a complete sentence or a phrase that would complete a sentence beginning with "A `T` is..." or "The `T` class is..." Examples: "Lists are ordered indexed dense collections." "A class used for asynchronous computations."
* Function descriptions should begin with a third person singular present tense verb, as if completing a sentence beginning with "This function..." If the primary purpose of the function is to return a value, the description should begin with "Returns..." Examples: "Returns the layer with the specified id." "Sets the map's center point."
* `@param`, `@property`, and `@returns` descriptions should be capitalized and end with a period. They should begin as if completing a sentence beginning with "This is..." or "This..."
* Functions that do not return a value (return `undefined`), should not have a `@returns` annotation.
* Member descriptions should document what a member represents or gets and sets. They should also indicate whether the member is read-only.
* Event descriptions should begin with "Fired when..." and so should describe when the event fires. Event entries should clearly document any data passed to the handler, with a link to MDN documentation of native Event objects when applicable.

### Github Issue Labels

Our labeling system is

 - **minimalistic:** Labels' usefulness are inversely proportional to how many we have.
 - **objective:** Labels should be objective enough that any two people would agree on a labeling decision.
 - **useful:** Labels should track state or capture semantic meaning that would otherwise be hard to search.

## Recommended Reading

### Learning WebGL

- [Greggman's WebGL articles](http://webglfundamentals.org/)
- [WebGL reference card](http://www.khronos.org/files/webgl/webgl-reference-card-1_0.pdf)

### GL Performance

- [Debugging and Optimizing WebGL applications](https://docs.google.com/presentation/d/12AGAUmElB0oOBgbEEBfhABkIMCL3CUX7kdAPLuwZ964)
- [Graphics Pipeline Performance](http://developer.download.nvidia.com/books/HTML/gpugems/gpugems_ch28.html)

### Misc

- [Drawing Antialiased Lines with OpenGL](https://blog.mapbox.com/drawing-antialiased-lines-with-opengl-8766f34192dc)
- [Drawing Text with Signed Distance Fields in Mapbox GL](https://blog.mapbox.com/drawing-text-with-signed-distance-fields-in-mapbox-gl-b0933af6f817)
- [Map Label Placement in Mapbox GL](https://blog.mapbox.com/map-label-placement-in-mapbox-gl-c6f843a7caaa)
- [Signed Distance Fields](http://bytewrangler.blogspot.com/2011/10/signed-distance-fields.html)

## Restricted locations

Mapbox cannot accept contributions that were written in Russia, Belarus, or China. This applies to where you were located when you wrote the change.

When you open a pull request, confirm this in the pull request template. Mapbox reviewers make reasonable efforts to establish where contributors are located.
