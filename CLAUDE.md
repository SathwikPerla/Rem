# Rem

Voice-first prescription app for doctors in India. Read `log.txt` first: it has the full history, the user's rules, current state, open items and backlog.

- Full spec: `docs/SPEC.md`. Task plan: `docs/PLAN.md`. Run/test/go-live: `README.md`.
- **Logging rule (from the user):** after every turn, append a dated entry to the SESSION LOG at the bottom of `log.txt`: what the user said (quote it), what you did, what changed, and any new open items or backlog. Update the backlog/state sections when they change.
- Product rules in `log.txt` section 2 are never to be broken.
- Use Sonnet 5.5 (high) for execution; do not spawn agents unless the user asks.
- Do not create a git repo or commit unless asked. If committing: no AI co-author or "Generated with" lines.
