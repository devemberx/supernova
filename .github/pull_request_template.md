<!--
Write everything in English. The PR title must follow Conventional Commits,
e.g. "sync(docs/unslop): upstream a1b2c3d -> e4f5g6h". CI blocks the merge otherwise.
See CONTRIBUTING.md.
-->

## Summary

<!-- What changes and why, in one to three sentences. -->

## Type of change

- [ ] New skill
- [ ] Upstream sync
- [ ] Local patch to an upstream skill
- [ ] Remove a skill
- [ ] Harness, CI or docs

## Source & license

<!-- Required for "New skill" and "Upstream sync": one row per skill.
     License must be an SPDX id: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, CC-BY-4.0. -->

| Skill | Upstream (URL @ commit) | License |
|---|---|---|
| | | |

## Checklist

<!-- Check every box. For an item that does not apply, check it and add "(N/A)". -->

- [ ] The title, this description and every commit message are in English and follow Conventional Commits
- [ ] I read the LICENSE file inside every added or synced skill folder
- [ ] I read every script in the added or synced skills (network calls, file deletion, secrets)
- [ ] I checked that each skill triggers as expected with `claude --plugin-dir`
