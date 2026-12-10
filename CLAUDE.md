@AGENTS.md
@../greek_brevets_tracker/CLAUDE.md

## App parity log

At the start of each session, read
`C:\Users\nikos\Documents\Flutter Projects\greek_brevets_tracker\docs\web_sync.md`
and list the entries still marked `[ ]`, Requested ones first. Implement only what the
user confirms. Afterwards set the entry to `[x]` (with the site commit) or `[-]` (with
the reason) in that file, but change nothing else in the app repo. If site work
changes shared data (Firestore fields/rules), tell the user so the app session can
check it.
