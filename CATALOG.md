# Skill catalog

Every skill in supernova, grouped by the repository it comes from.
`npm run catalog` generates this file from `skills/` and `sources.json`. Do not edit it by hand.

Auto-invoke `no` means that the skill sets `disable-model-invocation: true`. An agent that supports this field does not load the skill on its own, so you invoke it yourself.

## [backnotprop/pstack](https://github.com/backnotprop/pstack)

| Skill | Summary | Commit | Auto-invoke | Local patches | License |
|---|---|---|---|---|---|
| [bro](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/bro) | Restate the last reply in plain words, without jargon. | `8dc8b6a` | no | none | MIT |
| [how](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/how) | Explain how a part of the codebase works, through a read-only subagent. | `8dc8b6a` | no | none | MIT |
| [in-your-own-words](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/in-your-own-words) | Restate the user's goal and problem in the agent's own words. | `8dc8b6a` | no | none | MIT |
| [ketchup](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/ketchup) | Catch the user up on what changed and list every call that waits on them. | `8dc8b6a` | no | none | MIT |
| [technical-writing](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/technical-writing) | Write docs, PR descriptions and commit messages to a layered style standard. | `8dc8b6a` | no | Link unslop by its SKILL.md path, since agents cannot invoke a manual-only skill by name. | MIT |
| [unslop](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/unslop) | Edit text against 33 numbered rules that remove common AI writing patterns. | `8dc8b6a` | no | none | MIT |
| [why](https://github.com/backnotprop/pstack/tree/8dc8b6a4d148e04599f0f09ea5043e7a8f87a343/skills/why) | Explain why code is shaped as it is, citing its commits and PR discussions. | `8dc8b6a` | no | none | MIT |

## [mattpocock/skills](https://github.com/mattpocock/skills)

| Skill | Summary | Commit | Auto-invoke | Local patches | License |
|---|---|---|---|---|---|
| [grilling](https://github.com/mattpocock/skills/tree/6634aff3416b6cd9cc6ac825ab68349096ff35eb/skills/productivity/grilling) | Interview the user in rounds of numbered questions until a plan is settled. | `6634aff` | yes | none | MIT |

## [obra/superpowers](https://github.com/obra/superpowers)

| Skill | Summary | Commit | Auto-invoke | Local patches | License |
|---|---|---|---|---|---|
| [receiving-code-review](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/receiving-code-review) | Verify review feedback against the code before agreeing or changing it. | `522986d` | yes | none | MIT |
| [systematic-debugging](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/systematic-debugging) | Find the root cause in four phases before proposing any fix. | `522986d` | yes | Call test-driven-development and verification-before-completion as stardust: skills. | MIT |
| [test-driven-development](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/test-driven-development) | Write a failing test first, watch it fail, then write the minimal code. | `522986d` | yes | none | MIT |
| [verification-before-completion](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/verification-before-completion) | Run the check and read its output before claiming that work is done. | `522986d` | yes | none | MIT |
