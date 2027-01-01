# Skills added from outside

Copied from these repositories on 2027-01-01, each with its licence kept in its folder.
To update one, copy its folder again from the repository.

| Skill | From | Commit | Licence | Use it for |
|---|---|---|---|---|
| humanizer | github.com/blader/humanizer | 4440bf2 | MIT | Any text people read: site copy, emails, Discord, captions |
| impeccable (+ 2 agents in ../agents) | github.com/pbakaus/impeccable | b6ac55d | Apache-2.0 | Critique, audit and polish existing pages |
| hallmark | github.com/nutlope/hallmark | 04977e1 | MIT | Designing new pages (themes, openly licensed photos, sloplint) |
| ponytail, ponytail-review, -audit, -debt, -help, -gain, -task-to-pr | github.com/DietrichGebert/ponytail | c018488 | MIT | Coding: small changes, reviews, repo audits |

Deliberately not installed:
- Impeccable's hooks (its .claude/settings.json): they run the detector after every edit in every session,
  including other sessions that push to main. Run `/impeccable` by name instead.
- Hallmark's install-hook / lint-hook: same reason. Its imagegen.mjs needs a Together AI key we don't have, so it isn't used.
- ponytail-task-to-pr opens pull requests: only use it when asked for a PR.
