SELECT 'CREATE DATABASE cnc_command_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'cnc_command_test')\gexec
