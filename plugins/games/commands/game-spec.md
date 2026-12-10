---
description: Analyze a game repo (GitHub owner/repo, URL, or local path) and write GAME_SPEC.md plus a build prompt
argument-hint: <owner/repo | github URL | local path> [--target <tool name>] [--commit]
---

Use the `game-spec` skill to analyze this game and produce its spec and build prompt.

Arguments: $ARGUMENTS

- The first argument is the game source. If none is given, use the current working directory.
- `--target <tool>` names the AI tool the build prompt is for (e.g. Claude Code, Cursor, Lovable, Replit). Default: a tool-neutral prompt.
- `--commit` means: after writing GAME_SPEC.md, commit it to a new branch in the repo and push. Without it, only write the file locally.
