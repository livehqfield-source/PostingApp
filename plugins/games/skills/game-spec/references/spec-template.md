# GAME_SPEC.md template

Copy this structure. Drop sections that truly don't apply. Keep every number tied to its source file.

```markdown
# <Game Title> — Game Spec

> One-sentence pitch: what you do and why it's fun.

**Genre:** …  **Platform(s):** …  **Engine / stack:** …  **Session length:** …

## 1. Overview
What the game is, who it's for, and the feeling it aims for. 3–5 sentences.

## 2. Core Loop
The moment-to-moment loop, as a short numbered cycle:
1. …
2. …
3. … → back to 1

## 3. Controls
| Action | Keyboard | Mouse / Touch | Gamepad |
|---|---|---|---|

## 4. Player
Stats and movement with exact values (speed, jump, health, lives, hitbox size). Source: `file:line`.

## 5. Mechanics & Rules
One subsection per mechanic: what triggers it, what it does, the values, edge cases.

## 6. Entities
| Name | Role | Stats (HP, speed, damage…) | Behaviour | Spawn rule |
|---|---|---|---|---|

## 7. Scoring, Win & Lose
How points are earned, win conditions, lose conditions, high-score handling.

## 8. Progression & Levels
Levels / waves / difficulty curve / unlocks. Include tables of level data where it exists.

## 9. Screens & UI
Each screen (title, menu, HUD, pause, settings, game over…) with what's on it and where it leads.

```text
Title → Menu → Game ⇄ Pause
                 ↓
             Game Over → Menu
```

## 10. Art & Audio
Resolution, sprite sizes, palette, fonts, animation list, sound effects and music list.

## 11. Save Data & Persistence
What's saved, where, and in what format.

## 12. Tech & Project Structure
- Engine/framework + version, key dependencies
- How to install, run and build
- Folder tree with one line per important file

## 13. Open Questions
Things the code didn't make clear, or that look unfinished/buggy.

## 14. Build Prompt
<one fenced block: a self-contained prompt for an AI coding agent>
```

## Build Prompt skeleton

```text
Build a <genre> game called "<title>" using <stack>.

GOAL
<pitch + what "done" means>

PROJECT STRUCTURE
<tree of files to create>

CORE LOOP
<numbered loop>

CONTROLS
<list>

MECHANICS (use these exact values)
- <mechanic>: <rule>, <values>
...

ENTITIES
- <name>: <stats>, <behaviour>, <spawn rule>

SCORING / WIN / LOSE
<rules>

LEVELS / PROGRESSION
<data>

SCREENS
<each screen and transitions>

ART & AUDIO
<style direction; use original assets or simple placeholder shapes/colors>

BUILD ORDER
1. Playable core loop with placeholder shapes
2. Entities, scoring, win/lose
3. Levels/progression
4. Menus, HUD, save data
5. Art, audio, juice, polish

ACCEPTANCE CHECKLIST
- [ ] Game runs with <run command> and no console errors
- [ ] <each core mechanic works as specified>
- [ ] Win and lose states both reachable
- [ ] High score / save data persists across reloads
```
