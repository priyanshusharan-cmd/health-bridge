# Policies

- [Privacy Policy](privacy-policy.md)
- [Terms and Conditions](terms-and-conditions.md)
- [Help](help.md)

These are the pages every installation shows at `/privacy`, `/terms` and `/help`. The text lives in
`frontend/src/features/site/content`, and the files here are written from it by a test, so the two cannot drift apart:

```bash
npx --prefix frontend vitest run --root frontend markdown -u
```

**Before you run HealthBridge for real patients**, have the policies reviewed by a lawyer who knows the health and
privacy law of your country, and set the operator and contact details in the server's settings. When you change a
policy, also update its date in `backend/app/services/policies.py`. Each account stores the version it accepted when it was created.
