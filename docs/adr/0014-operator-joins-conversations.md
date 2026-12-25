# ADR 0014: The operator joins conversations by text or on the site

**Status**: accepted (2026-12-25). Extends ADR 0013, which made email the only handoff alert.

## Context

With Slack gone, nobody on our side can step into a conversation. Vikas asked that the
operator gets a text and an email for every emergency and every handoff, can see all
conversations on the site, and can take part in them there.

## Decision

- **Alerts.** A handoff texts and emails the operator (and emails the admins). An emergency
  texts and emails the operator, at most once per half hour per conversation, whether the
  keyword list, the classifier or an emergency booking caught it. While the operator owns a
  conversation, each caller text is passed to their phone.
- **Answer by text.** A text from `personal_phone_e164` to the operator's own number goes to
  the caller waiting for them. With several waiting it must start with the caller's last 4
  digits; we never guess. `DONE` closes, `BOT` hands back. Carrier keywords (STOP, HELP...)
  are never passed on.
- **Answer on the site.** `/conversations` lists every conversation, and each page has a reply
  box. Replying to one the assistant has takes it over first (an escalation with
  `opened_by = 'operator'`), so the two never both answer. A banner on every signed-in page
  shows emergencies and waiting callers.
- **Emergencies stay flagged** (`conversations.emergency_at`, `emergency_handled_at`) until the
  operator replies, closes the conversation or presses "I've handled it".
- Operator texts are stored as `messages.role = 'operator'`. The assistant reads them as its
  own side's words when it gets the conversation back.

## Limits

- An operator trying the assistant from their own phone is treated as a caller while that
  test is less than a day old. Test with a second phone.
- `personal_phone_e164` is not SMS-verified yet, so a mistyped number receives these texts.
- Photos are not passed along in either direction.
- Health details stay out of insurance alerts: those texts and emails only link to the site.
