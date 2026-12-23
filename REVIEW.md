# Review instructions

- Always read the PR description and all its comments.
- Report a finding when you can prove it.
- For a correctness finding, show what is wrong, the failure scenario and a fix.
- For a complexity finding, show a simpler version with the same behavior.
- An empty review is the correct review when nothing is wrong.
- Do not add summaries, praise or padding.

## What to skip

- Nits, such as style, formatting, naming and requests to refactor working code.
- Generated files, expected images, dependency lock files.
- Anything that CI enforces.

## What to look for

- An uncaught exception, map crash, broken rendering.
- Broken public API or the style specification.
- A regression in rendering performance.
- A regression in bundle size.
- A flaky test.
- Each new abstraction must hide real work or serve more than one case. Flag indirection that does neither.
- Flag complexity when a simpler version with the same behavior exists.
- New code in the core that belongs in a lazy-loaded module under `modules/`.
- A new public class, method, property or type that has neither a clear JSDoc description nor a `@private` or `@experimental` tag.
- New comments, other than public API docs, that repeat the code or describe what it does not do.
- A PR description without a meaningful public commit message or a changelog, unless the change is not public-facing.

