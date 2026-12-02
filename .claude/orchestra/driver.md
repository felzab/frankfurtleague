# Driver: this repository

- Install, and run each check you drive, by the commands of [the writer's addendum](writer.md): its
  sections "Installs" and "The targeted set" give them, and its "Traps" bind your runs too.
- The interpreter that caches compiled files here is Python, so each Python run takes a fresh cache
  folder of its own under your scratch folder, its path typed out:
  `PYTHONPYCACHEPREFIX=<scratch folder>/pycache-<n> uv run --project fl_backend --frozen pytest <paths>`.
  Delete those folders before your report is final.
