<!-- The rules are in CONTRIBUTING.md. CI blocks the merge if this PR breaks one. -->

## Summary

<!-- What changes and why. One to three sentences, at most 400 characters. -->

## Type of change

<!-- If the title type is sync, check "Upstream sync". -->

- [ ] New skill
- [ ] Upstream sync
- [ ] Local patch to an upstream skill
- [ ] Remove a skill
- [ ] Harness, CI or docs

## Source & license

<!-- Fill this in if you check "New skill" or "Upstream sync", or if the title type is feat or sync.
     Add one row per skill. Write the upstream as "https://... @ <commit sha>".
     Use an allowed SPDX license id from CONTRIBUTING.md. -->

| Skill | Upstream (URL @ commit) | License |
|---|---|---|
| | | |

## Checklist

<!-- Check every box. If an item does not apply, check it and add "(N/A)". -->

- [ ] The title, this description and every commit message are in English and follow Conventional Commits
- [ ] I read the LICENSE file inside every added or synced skill folder
- [ ] I read every script in the added or synced skills (network calls, file deletion, secrets)
- [ ] I checked that each skill triggers as expected with `claude --plugin-dir`
