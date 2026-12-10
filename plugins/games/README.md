# games — a Claude Code plugin

Point it at a game repo. It reads the code and writes **`GAME_SPEC.md`**: what the game is, the core loop,
controls, mechanics (with the real numbers from the code), entities, scoring, levels, screens, art/audio,
tech stack and file structure. It ends with a **ready-to-paste Build Prompt** for an AI coding agent.

## Use

```
/game-spec your-username/your-game
/game-spec https://github.com/your-username/your-game --target "Claude Code"
/game-spec ./my-local-game --commit
```

Or just ask: "make a game spec for my repo X".

- `--target <tool>` tailors the Build Prompt to a specific AI tool.
- `--commit` commits `GAME_SPEC.md` on a `docs/game-spec` branch and pushes it. It never pushes to main.

## Install

From a checkout of this repo, in Claude Code:

```
/plugin marketplace add ./plugins/games
/plugin install games@livehq-games
```

## Files

```
.claude-plugin/plugin.json        plugin manifest
.claude-plugin/marketplace.json   lets the repo be added as a marketplace
commands/game-spec.md             the /game-spec slash command
skills/game-spec/SKILL.md         the analysis workflow
skills/game-spec/references/spec-template.md   GAME_SPEC.md + Build Prompt template
```

## Note

This is for your own games, or original games in a genre. If a repo is a clone of a commercial game, the
spec still documents the mechanics, but the Build Prompt describes them generically and asks for original
names, art and audio.

The same workflow is built into the LiveHQ backend as the **Games** page (`src/games.ts`).
