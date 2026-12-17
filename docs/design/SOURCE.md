# Source

Copied from the 桃園公車 design system (https://claude.ai/artifact/MZbKCQbGjfLT9Ex9uRZYBz),
version 1797389119-a43b, on 2026-12-16. `tokens.css` is the system's
`tokens.css` and `components/bundle.css` its `components/bundle.css`, byte
for byte. The app imports both in `src/main.ts`; there is no other copy.

| File | sha256 |
| --- | --- |
| `tokens.css` | `10ffdc869b5fed19606126fa0c133e22114ef94a438beb6d296723c467de7c8f` |
| `components/bundle.css` | `50c20dae94fc0819277fa6b2c30d31594d127738a828a10df60de20b775a116f` |

Edit the design system first, then copy the two files here unchanged and
update the version, date and hashes above. `list_files` on the artifact gives
each file's sha256.

Prototype canvas: https://claude.ai/artifact/373SnuqC5f8KQtEEYX3jiv. How to
set one of its boards beside the app is in `board-vs-app.md`.

Both are private claude.ai artifacts. The owner's sessions, cloud sessions
included, open and edit them with the claude-artifacts MCP tools. 桃園公車 is
the design system; Taoyuan Bus is the prototype canvas, where a board for an
owner's decision on an issue is named `Proto<issue>-<option>`.

The canvas keeps its own copy of the design system in `project/ds/taoyuanbus/`.
Before drawing a board, compare that copy's sha256 with the table above, and
copy the design system's files over a stale copy.
