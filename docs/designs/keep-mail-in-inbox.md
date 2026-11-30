# Keep mail in the inbox: a per mailbox choice

Status: built 2026-11-28 on the running branch (mit/remove-dead-bits). See Build notes at the end.
Owner brief (2026-11-28): an owner complained that every email leaves their inbox. Add a choice on
each mailbox, "Keep mail in the inbox", enforced in the app's mail code so it holds for every member
and every office, whatever a Work style says.

## Today

- Every pack's front desk Work style keeps the inbox at zero: each message gets one outcome, then
  `archive` marks it read and moves it out (`resources/packs/*.json`, `agents[].workStyle`).
- The first task archives everything older than 30 days that needs no action under the label Older
  (`src/shared/legacyFirstTasks.ts`, pack `firstTask`). The starter schedule "Inbox to zero" repeats
  the outcome pass (`starterMissions`).
- `MailService.organize` (`src/main/mail.ts:784`):
  - Gmail: adds the label, marks read, moves to All Mail (the Inbox label goes).
  - Others: marks read, moves to the label folder (made when missing) or Archive.
  - `mark_junk` marks read and moves to junk. `mark_read` only marks read.
  - Nothing is ever deleted.
- The inbox is the team's to do list: `search` with folder inbox lists what is not dealt with yet.
  Nothing else records that a message was handled.
- Who may organize: any member who owns the mailbox (`MAIL_TOOL_OPS`, `organize` op,
  `src/shared/mailboxes.ts:106`). No owner setting changes what archive does.
- Pulse keeps the private organized mail list from each organize result (`hive.recordOrganized`,
  `src/shared/organizedRecord.ts`).

## The problem the choice creates

If mail stays in the inbox, the inbox stops being the to do list. Without a handled marker the
"Inbox to zero" job would read the same mail on every run, and a member could answer a client twice.
So the choice needs two parts: archive that does not move, and a record of what is handled.

## Design

### Setting

- `MailboxRecord.keepInInbox?: boolean` (`src/shared/mailboxes.ts`). Absent reads as false: today's
  behavior, so existing mailboxes do not change.
- Settings, Connections, Mailboxes: a switch on each mailbox row, "Keep mail in the inbox", with an
  InfoTip: "The team labels mail it has dealt with and leaves it in your inbox." No other visible
  text (less verbose UI rule).
- Only the owner changes it (Settings). Agents read it, never set it.

### What the mail tools do with it on

| Tool | Off (today) | On |
|---|---|---|
| `archive` with a label, Gmail | adds label, marks read, moves to All Mail | adds label, marks read, records handled; stays in the inbox |
| `archive` with a label, other servers | marks read, moves to the label folder | marks read, records handled with the label; stays in the inbox (no folders made) |
| `archive` without a label | marks read, moves to the archive | marks read, records handled; stays in the inbox |
| `mark_read` | marks read | unchanged |
| `mark_junk` | marks read, moves to junk | unchanged: junk still leaves the inbox |
| `search`, folder inbox | everything in the inbox | only mail not yet handled, unless `include_handled: true` |
| `search`, other folders | unchanged | unchanged |

Archive still marks mail read (owner, D1). Read state is not the handled marker: the owner opening a
message marks it read too, and that must not hide it from the team.

Other servers have no labels, so the label lives only in the app's handled record and in Pulse's
organized mail list. Copying the message into a label folder would leave two copies in the owner's
mail; not done.

### Handled record

- A table in the office database (`harness.db`, `PersistStore`, `src/main/db.ts`):
  `mail_handled(office, mailbox, uid_validity, uid, label, agent_id, at)`, primary key
  `(office, mailbox, uid_validity, uid)`.
- Written by `organize` in the same call that labels, only when the mailbox keeps mail.
- `searchIds` drops handled uids for folder inbox before paging, so totals and pages stay right. A
  message stays in the INBOX folder, so its uid is stable; a changed UIDVALIDITY (rare: the server
  rebuilt the folder) starts a fresh record, and the team sees that mailbox's inbox as new once.
  Accepted; the log line `[mail] inbox rebuilt on <mailbox>, handled record restarts` says so.
- Rows for uids no longer in the inbox (the owner moved or deleted them) are pruned on the next
  inbox search of that mailbox.
- Turning the choice off keeps the table, and inbox searches still leave out the mail it names:
  that mail is still in the inbox, already answered, and must not come back as new work (ship
  review, 2026-11-28). Archive moves mail out again; rows for mail that left the inbox are pruned.
  Turning it back on reuses the table. Removing the mailbox drops
  its rows. Reset and start over erase them with the office's other Pulse data.

### What agents are told

- `list_mailboxes` "how" for a keeping mailbox (`src/main/mail.ts:1718`): "This mailbox keeps mail
  in the inbox, the owner's choice in Settings. archive labels a message, marks it read and handled; it
  stays in the inbox, and a search of the inbox shows only mail not yet handled." The archive
  result repeats it: "Kept in the inbox (the owner's choice): labelled, marked read and handled."
- The `archive` tool description (`resources/md-mail-mcp.cjs:86`) gains: "When the mailbox keeps mail
  in the inbox, it labels the messages and marks them read and handled instead, and they stay."
- The empty inbox hint gains the keeping case: "Nothing new in the inbox. Handled mail stays there:
  search with include_handled to see it."
- Work styles are not edited (pack updates merge rule). Their words ("leaves the inbox") are
  overridden by the tool's own answer, which the house rules already say to follow ("call this
  first and follow its how").

## Behavior changes (for the owner)

| Rule today | Proposed | Who | What the owner sees |
|---|---|---|---|
| archive always moves mail out of the inbox | with Keep mail in the inbox on, archive labels and leaves it | every member who reads that mailbox, Michael included | mail stays in the inbox; Gmail shows the team's labels on it |
| the inbox is the team's to do list | the to do list is the inbox minus handled mail | same | no change in what the team works on |
| junk leaves the inbox | unchanged | same | unchanged |

## Not in scope

- Moving already archived mail back to the inbox (owner, D3).
- Gmail through the owner's Claude account connector: that is Claude's tool, not the app's mail
  code, and the setting cannot reach it. The Mailboxes InfoTip says the choice covers mailboxes added
  here.

## Tests

| What | Test | Fails when |
|---|---|---|
| organize with keep on, Gmail | `mail-service.test.cjs` fake ImapLike: label added, no `messageMove`, row written | archive still moves, or no row |
| organize with keep on, other server | no `mailboxCreate`, no move, row has the label | a folder is made or mail moves |
| mark_junk with keep on | still moves to junk | junk stays |
| search inbox hides handled | `mail-search-paging.test.cjs`: totals and pages count only unhandled; `include_handled` shows all | paging counts handled mail |
| UIDVALIDITY change | new validity ignores old rows, logs once | old rows hide new mail |
| keep off is today | existing organize and search tests unchanged | any of them changes |
| list_mailboxes how and archive result | wording present, no dashes | text missing |
| Settings switch | `multi-mailbox-ui.test.cjs`: switch writes `keepInInbox`, InfoTip text, no dashes | switch missing or writes nothing |
| erase | reset and mailbox removal drop `mail_handled` rows | rows outlive the mailbox |

## Effort

Main and store about half a day for a person, about an hour here; the Settings switch and strings
about an hour, about 15 minutes here. Risk low: off is today's path, untouched.

## Decisions (owner, 2026-11-28)

- **D1. Read state.** With the choice on, archive still marks mail read, as today, minus the move.
- **D2. Default.** Off for every mailbox, new ones included. The owner turns it on on the mailbox row.
- **D3. Mail already archived.** Not in this change: the owner opens a label in Gmail and moves the
  messages back to the inbox.

## Build notes (2026-11-28)

- Store: `src/main/mailHandled.ts` (`MailHandledStore`, migration 8 in `src/main/db.ts`, `mail_handled`
  in `OFFICE_TABLES` so a reset, a folder move and a restore carry it like the other office rows).
  The table has no member column: Pulse's organized list already says who.
- `MailService.organize` and `search` (`src/main/mail.ts`): with the switch on and the record
  closed, archive and an inbox search refuse and change nothing; `include_handled` still lists the
  whole inbox. A kept archive writes the record before it labels.
- The inbox search answer carries `handled_not_shown`, the count it left out.
- The mail tools' intro (`resources/md-mail-mcp.cjs`) names this as the one owner choice besides
  Sending, so agents stop calling every limit "built into the app".
- Pulse's organized list says "Labelled Finance, kept in the inbox" for kept mail
  (`OrganizedRow.kept`).
- Settings: the switch is on each mailbox row in Mailboxes, saved at once (`mail:setKeepInInbox`).
  A password fix through Edit keeps it.
- Tests: `test/keep-mail-in-inbox.test.cjs` (service, broker, settings, words) and
  `test/mail-handled-store.test.cjs` (SQLite, run under Electron's Node). Migration count tests moved
  from 7 to 8; the Mailboxes "no switch" check now allows only this switch.
- Ship review fixes (2026-11-28): handled mail stays hidden with the switch off; a record failure is
  reported as the app's, never the mail server's, and a prune failure never fails a search; any first
  page inbox search prunes (filtered ones ask the server for the whole inbox); in keep mode an
  `archive:` or `label:` id is pointed at include_handled; saving the switch never hides an earlier
  failure alert.
- Second ship review (2026-11-28): `MailboxRecord.keptMailBefore` is set once the switch was ever on
  (and for a record saved on by the first build when it is turned off); an inbox search of such a
  mailbox refuses when the record cannot be read, so answered mail never shows as new, while a
  mailbox that never kept mail searches as before. After the switch goes off, a search that leaves
  mail out says why (`handled_note`). The search tool's include_handled text covers both cases.
