-- Run once in pgAdmin's Query Tool, connected to vpic_lite as postgres.
-- Replace the password before running. This role can only read the vpic schema.
CREATE ROLE vpic_reader LOGIN PASSWORD 'choose-a-password';
GRANT CONNECT ON DATABASE vpic_lite TO vpic_reader;
GRANT USAGE ON SCHEMA vpic TO vpic_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA vpic TO vpic_reader;
