# Handoff between parallel agents

One file per agent or topic: `docs/handoff/<topic>.md` (`light.md`, `hirise.md`, `pause-menu.md`, ...). Yours is the
only one you write to, so handoffs never conflict in a merge. Dated lines (`- YYYY-MM-DD: ...`): what you changed
outside your lane, what you need from whom (name their file: "-> light"), what is in progress and where.

- `tools/handoff.sh` prints the index (topic, last change, first line) straight from the files; it is not committed,
  because a committed index would be the one file everybody edits.
- `tools/handoff.sh new <topic>` starts a file; `tools/handoff.sh <topic>` prints one.
- `archive-2026-12.md` is the old single-file log (everything up to 2026-12-23). Read-only.
