# Changelog

Versions follow [Semantic Versioning](https://semver.org). Dates are when a version was released.

## 2.0.0 (22 December 2026)

HealthBridge is now a complete system for running a clinic. The October 2026 prototype prepared single visits with sample
data. This version was rebuilt from the ground up, so the prototype's data and settings do not carry over.

### Added

- **Clinic work:** registration, booking, check-in with tokens, a waiting room screen, nurse measurements,
  consultations, prescriptions with an allergy check, laboratory orders and reports, invoices and payments.
- **Administration:** staff roles and invitations, prices, clinic details, reports, and logs of who opened and changed
  what.
- **Accounts:** email codes, two-step sign-in with recovery codes, password reset, signed-in devices, changing the
  sign-in email, data download and account deletion.
- **Phone app** for iPhone and Android, for patients, doctors and nurses, with an app lock.
- **Public pages:** about, help, contact, terms and conditions, privacy policy.
- **Demo clinic** in every role, rebuilt daily.
- **Documentation:** user manual, deployment, security, architecture, API and design system.

### Changed

- New backend on MongoDB with transactions, and Redis for sessions, limits, background work and live updates.
- New design for every screen, in light and dark, where a pattern shows the state of each step.
- Briefs show every line's source, and conflicts have to be confirmed before approval.
- Uploaded files are read in an isolated process.

### Removed

- The SQLite option, the prototype's shared demo passwords, and the Hindi and Kannada versions of the interface. Care
  instructions can still be written in 31 languages.

### Security

- Records need a care team entry, not only a staff account. Every route is tested with people who must be refused.
- Known problems in dependencies were fixed, and are checked on every change and every week.
