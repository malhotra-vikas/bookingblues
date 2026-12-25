-- Texts the operator sends the caller during a handoff (from their phone or the
-- conversation page) are stored apart from the assistant's own (ADR 0014).
alter type public.message_role add value if not exists 'operator';
