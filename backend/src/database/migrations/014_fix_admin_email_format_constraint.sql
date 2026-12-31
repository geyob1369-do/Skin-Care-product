-- 014_fix_admin_email_format_constraint.sql
-- Correct the email regex: the dot between domain labels must be escaped
-- once in a PostgreSQL standard string literal.
ALTER TABLE admins
  DROP CONSTRAINT IF EXISTS admins_email_format;

ALTER TABLE admins
  ADD CONSTRAINT admins_email_format
  CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$');
