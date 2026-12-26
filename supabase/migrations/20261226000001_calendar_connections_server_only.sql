-- calendar_connections holds the encrypted Google refresh token and a live access
-- token. The web app never reads it (GET /v1/operators/me reports the connection), so
-- take it away from browser clients: with the token, anyone who gets hold of an
-- operator's session could read and change their calendar directly.
drop policy if exists calendar_connections_select_own on public.calendar_connections;
revoke all on public.calendar_connections from anon, authenticated;
