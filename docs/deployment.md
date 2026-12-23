# Deployment

HealthBridge needs three things: a place to run one container, MongoDB with a replica set, and Redis. Email is needed
before people can create accounts.

- [On one machine](#on-one-machine)
- [On Render with MongoDB Atlas](#on-render-with-mongodb-atlas)
- [The website on GitHub Pages](#the-website-on-github-pages)
- [Email](#email)
- [All settings](#all-settings)
- [Before real patients](#before-real-patients)
- [Looking after it](#looking-after-it)

## On one machine

```bash
docker compose up --build
```

Open <http://localhost:8080>. This starts MongoDB, Redis, the API with the website, and a separate worker. It is set up for
trying things out: one-time codes are printed in the app's log (`docker compose logs app`), and the demo is on.

## On Render with MongoDB Atlas

`render.yaml` describes the web service and its Redis.

1. **Atlas.** Create a cluster and a database user with read and write access to one database only. Under *Network Access*,
   allow your Render service's outbound addresses. Copy the connection string.
2. **Render.** Choose *New*, then *Blueprint*, and select this repository. Render asks for the values marked as private:
   `MONGODB_URI`, the mail settings and the contact details. `SECRET_KEY` is generated for you. Keep a copy of it.
3. **Check.** Open `/api/v1/ready`. It answers `200` once MongoDB and Redis are both reachable.
4. **Address in links.** `PUBLIC_URL` in `render.yaml` is the address people open, and links in emails use it. Change it to
   your own GitHub Pages address or domain.

Render's free plan stops the service when nobody uses it, so the first visit after a pause is slow, and its free Redis
forgets everything when it restarts. People stay signed in, but a file that was being read at that moment may have to be
added again. Use paid plans for a real clinic.

## The website on GitHub Pages

The service on Render contains the website too, and works without this step. GitHub Pages opens at once even while a free
Render service is asleep. It holds only the website, so the API and the data stay on Render and Atlas.

1. In the repository on GitHub, open *Settings*, then *Pages*, and choose *GitHub Actions* as the source.
2. Under *Settings*, *Secrets and variables*, *Actions*, *Variables*, add `API_URL` with the address Render gave the
   service, without a path: `https://name.onrender.com`. Check that the service is yours, because people's sign-in details
   are sent there.
3. Set `PUBLIC_URL` on Render to the address of the website, with its path: `https://name.github.io/health-bridge`.
4. Run the *Website* workflow once. After that it runs whenever the checks on `main` pass.

**Browsers.** With two addresses the sign-in cookie belongs to another site than the page. Current browsers keep it, limited
to this website, but older ones, mainly Safari, refuse it. The sign-in page links to the Render address for that case. With
your own domain, such as `app.example.com` for the website and `api.example.com` for Render, this limit is gone.

**Shared address.** All GitHub Pages of one account share one address, so its other pages could act as a person who is signed
in here. Publish only pages you trust under that account, or use your own domain.

## Email

Sign-up, password resets and codes for new devices depend on email. Without it, a production server keeps sign-up closed
and only the demo and existing accounts work.

| Provider | Settings |
| --- | --- |
| Any mail server | `MAIL_PROVIDER=smtp`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` |
| [Brevo](https://www.brevo.com) | `MAIL_PROVIDER=brevo`, `MAIL_FROM`, `BREVO_API_KEY` |

Some hosts, including Render's free plan, block mail ports. Brevo works there because it uses HTTPS. The address in
`MAIL_FROM` must be verified with your provider, or messages are refused or land in spam.

## All settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `ENVIRONMENT` | `development` | `production` turns on the safety checks at start. The Docker image sets it |
| `MONGODB_URI` | local replica set | Connection string |
| `MONGODB_DATABASE` | `healthbridge_clinic` | Database name |
| `REDIS_URL` | local | Connection string. Use `rediss://` over a public network |
| `SECRET_KEY` | none | At least 32 characters. Required in production |
| `PUBLIC_URL` | Render's address | Address people open, used in links. May be another site than the API |
| `CORS_ORIGINS` | local website | Other addresses that may call the API, separated by commas |
| `COOKIE_SECURE` | `false` | Set to `true` with HTTPS |
| `CLIENT_IP_HEADER` | none | Header in which your proxy puts the caller's address |
| `MAIL_PROVIDER` and the mail settings | none | See [Email](#email) |
| `OPERATOR_NAME`, `CONTACT_EMAIL`, `CONTACT_PHONE`, `CONTACT_ADDRESS`, `CONTACT_HOURS`, `GRIEVANCE_OFFICER` | none | Shown on the contact page and in the policies |
| `EMERGENCY_NUMBER` | `112` | Shown wherever urgent problems are mentioned |
| `DEFAULT_TIMEZONE` | `Asia/Kolkata` | Used until a clinic or doctor chooses one |
| `DEMO_ENABLED` | `true` | Shows the demo clinic on the sign-in page |
| `RUN_WORKER` | `true` | Reads uploads inside the API. Set to `false` when you run `python -m app.worker` |
| `AI_BACKEND` | `extractive` | `extractive` uses no model. `ollama`, `rocm` and `openai-compatible` use `AI_BASE_URL` |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | local Ollama | Record text is sent there. Use only a server you may share health records with |
| `SESSION_HOURS`, `SESSION_IDLE_MINUTES` | `12`, `60` | How long people stay signed in |
| `UPLOAD_MAX_BYTES` | 15 MB | Largest file |

## Before real patients

- [ ] HTTPS works and `COOKIE_SECURE` is `true`
- [ ] `SECRET_KEY` is set and a copy is kept somewhere safe
- [ ] Email arrives, including at a Gmail and an Outlook address
- [ ] Operator name, contact details and grievance officer are set
- [ ] Terms and privacy policy are reviewed by a lawyer
- [ ] MongoDB has automated backups, and restoring one has been tried
- [ ] `DEMO_ENABLED` is `false`, unless you want the demo to be public
- [ ] Every administrator uses two-step sign-in, and there are at least two
- [ ] The points in [Security](security.md#what-the-operator-has-to-do) are done

## Looking after it

**Health checks.** `/api/v1/health` says the process is running. `/api/v1/ready` also checks MongoDB and Redis.

**Updates.** Deploy the new image. Missing indexes are created when it starts. Open jobs continue afterwards.

**Backups.** Everything that must last is in MongoDB, including uploaded files. Redis does not need a backup. Atlas's free
cluster has no backups, so use a tier that does, or run `mongodump` on a schedule.

**Changing `SECRET_KEY`** makes every authenticator app, recovery code and unused one-time code invalid. Everyone with
two-step sign-in then needs it reset, so change the key only if it leaked.

**A locked-out administrator.** If a clinic's only administrator lost both phone and recovery codes, confirm who they are
and run this on the server:

```bash
python -m app.manage reset-two-step someone@clinic.example
```
