# ADR 0013: Randy's Wrench runs without Slack

**Status**: accepted (2026-12-25). Replaces ADR 0010. Extended by ADR 0014 (texts, and
replying from the phone or the site).

## Context

KeeprSteady staff watched every conversation in Slack, texted callers from there, booked
jobs by hand and claimed new signups. Vikas asked to remove Slack from Randy's Wrench.

## Decision

- **Handoffs go to the operator.** When the assistant can't finish, it goes silent and the
  operator and admins are emailed. The operator contacts the caller from their own phone,
  then closes the conversation (booked, no job, spam) or hands it back to the assistant on
  the conversation page. Texts the caller sends in the meantime are emailed to the operator.
- **Assistant failures** send the caller the fallback text and email the operator and admins.
- **New signups** email the admins. An admin assigns a lead to a sales rep on `/admin/leads`.
  Reps are Randy's Wrench accounts (`sales_reps`), not Slack members, and the signup
  reference is the rep's email.

## What this gives up

- Staff no longer see conversations live, text callers as the business, or book for an
  operator. Admins can still read any conversation in admin.
- Nobody follows up if the operator ignores the email.
- Email is the only handoff alert. Emergencies still text the operator's phone as well.
- The site, Terms and Privacy pages no longer say our team monitors conversations.

## Migration

`20261225000001_remove_slack.sql` drops the Slack columns. Never run it on the KeeprSteady
database while KeeprSteady is running: its code still reads them.
