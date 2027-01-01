# Using stardust skills

Before you act on a request, check whether one of these skills fits. If one does, load it before you read files, run commands, or edit. Use your skill tool, or read the skill's `SKILL.md` if you have no such tool.

When several fit, load them in this order:

1. `stardust:systematic-debugging`: a bug, a failing test, or unexpected behavior.
2. `stardust:receiving-code-review`: review feedback to act on.
3. `stardust:test-driven-development`: before you write or change implementation code.
4. `stardust:verification-before-completion`: before you say that work is done, fixed, or passing, and before a commit or PR.

Load `stardust:grilling` when the user wants a plan, decision, or idea challenged.

Small tasks count too. Skip skills for plain questions that need no code change and no claim about completed work. The user's instructions take precedence over skills.

## Skills that name other skills

A stardust skill can name another one as **name**, `/name`, "the name skill", or `<plugin>:name`, where the plugin can be the one that the skill came from. When the step you are on names another skill, read `<name>/SKILL.md` in the stardust skills folder in full and follow it, even if your skill list does not show it. If that file does not exist, skip the reference.
