/**
 * Inbox mail a member dealt with, for a mailbox that keeps mail in the inbox
 * (docs/designs/keep-mail-in-inbox.md, owner 2026-11-28). The inbox is the
 * team's list of what is left to do; when archive leaves mail there, this
 * record is what takes a message off that list, so a search of the inbox shows
 * only mail nobody has dealt with yet.
 *
 * Rows are keyed by the inbox's UIDVALIDITY and the message's uid: a message
 * keeps its uid while it stays in the inbox. A server that rebuilt the inbox
 * (a new UIDVALIDITY) starts a fresh record, and the older rows are dropped.
 */
import type Database from 'better-sqlite3';

/** What MailService needs from the record. Every call names one mailbox. */
export interface HandledMail {
  /** Whether rows can be read and written now (the store is open, an office is open). */
  ready(): boolean;
  /** The handled uids in this inbox. Rows under another UIDVALIDITY are
   *  dropped first; true in `restarted` when there were some. */
  handled(mailbox: string, uidValidity: string): { uids: Set<number>; restarted: boolean };
  /** Record messages as handled. Throws when the store cannot write. */
  mark(mailbox: string, uidValidity: string, uids: number[], label: string | undefined): void;
  /** Drop rows for messages no longer in the inbox (the owner moved them). */
  prune(mailbox: string, uidValidity: string, inInbox: ReadonlySet<number>): void;
  /** Every row of a mailbox, when it is removed in Settings. */
  forget(mailbox: string): void;
}

export class MailHandledStore implements HandledMail {
  constructor(
    private readonly db: () => Database.Database | null,
    private readonly office: () => string | null,
    private readonly now: () => number = () => Date.now()
  ) {}

  ready(): boolean {
    return !!this.db() && !!this.office();
  }

  private open(): { db: Database.Database; office: string } {
    const db = this.db();
    const office = this.office();
    if (!db || !office) throw new Error('the handled mail record is not open');
    return { db, office };
  }

  handled(mailbox: string, uidValidity: string): { uids: Set<number>; restarted: boolean } {
    const { db, office } = this.open();
    const gone = db.prepare('DELETE FROM mail_handled WHERE office = ? AND mailbox = ? AND uid_validity <> ?').run(office, mailbox, uidValidity);
    const rows = db.prepare('SELECT uid FROM mail_handled WHERE office = ? AND mailbox = ? AND uid_validity = ?').all(office, mailbox, uidValidity) as Array<{ uid: number }>;
    return { uids: new Set(rows.map((r) => Number(r.uid))), restarted: gone.changes > 0 };
  }

  mark(mailbox: string, uidValidity: string, uids: number[], label: string | undefined): void {
    const { db, office } = this.open();
    const at = this.now();
    const ins = db.prepare('INSERT OR REPLACE INTO mail_handled (office, mailbox, uid_validity, uid, label, at) VALUES (?, ?, ?, ?, ?, ?)');
    db.transaction(() => { for (const uid of uids) ins.run(office, mailbox, uidValidity, uid, label ?? null, at); })();
  }

  prune(mailbox: string, uidValidity: string, inInbox: ReadonlySet<number>): void {
    const { db, office } = this.open();
    const rows = db.prepare('SELECT uid FROM mail_handled WHERE office = ? AND mailbox = ? AND uid_validity = ?').all(office, mailbox, uidValidity) as Array<{ uid: number }>;
    const del = db.prepare('DELETE FROM mail_handled WHERE office = ? AND mailbox = ? AND uid_validity = ? AND uid = ?');
    const stale = rows.map((r) => Number(r.uid)).filter((u) => !inInbox.has(u));
    if (stale.length) db.transaction(() => { for (const uid of stale) del.run(office, mailbox, uidValidity, uid); })();
  }

  forget(mailbox: string): void {
    const db = this.db();
    const office = this.office();
    if (!db || !office) return;
    try { db.prepare('DELETE FROM mail_handled WHERE office = ? AND mailbox = ?').run(office, mailbox); }
    catch (e) { console.error('[mail] could not forget the handled record:', mailbox, e); }
  }
}
