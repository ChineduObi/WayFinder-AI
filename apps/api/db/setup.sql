-- One-time setup, run by a database administrator with psql.
-- The owner role runs migrations. The app role can only read and write rows.
-- Set passwords afterwards with \password wayfinder_owner and \password wayfinder_app.

CREATE ROLE wayfinder_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE wayfinder_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE wayfinder OWNER wayfinder_owner;
REVOKE ALL ON DATABASE wayfinder FROM PUBLIC;
GRANT CONNECT ON DATABASE wayfinder TO wayfinder_app;
