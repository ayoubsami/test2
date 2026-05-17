# Signup flow fix

The registration page was submitting to `/api/auth/register`, but the client assumed every response would be reachable and JSON-formatted. If the request failed, returned an unexpected response, or the server encountered an error before sending JSON, the submit handler could throw before clearing the loading state or showing a useful message. That made clicking the create account button appear to do nothing.

The frontend submit handler now trims the email address before sending, prevents duplicate submissions while loading, handles network and malformed-response failures, and always clears the loading state in a `finally` block. It also displays a clear error when signup fails and a success message before redirecting to login.

The backend registration route now normalizes email addresses, validates the request body defensively, enforces the existing password expectation with an explicit minimum length error, and continues to create users through Prisma only after validation succeeds.
