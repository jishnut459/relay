# Authentication

The identity foundation stores normalized email addresses with bcrypt password hashes. Sessions use opaque, random tokens; only a SHA-256 token hash is stored in PostgreSQL. Session cookies must be HttpOnly, Secure, and SameSite=Lax.

Authentication endpoints will use /api/v1/auth. Login and reset flows must return generic credential-rejection responses so accounts cannot be enumerated. Rate limiting is required before exposing endpoints publicly.
