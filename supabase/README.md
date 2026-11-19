Configuration et base de données Supabase.

- `config.toml` : pile **locale** uniquement (ports `544xx`, code à six chiffres valable dix minutes, jeton d'accès d'une heure, rotation des jetons). Ne pas le pousser vers un projet distant. Voir [docs/runbooks/environments.md](../docs/runbooks/environments.md).
- `migrations/` : migrations SQL horodatées. `seed/` : données de départ. `tests/database/` : tests pgTAP (`npm run test:db`). `templates/` : modèles d'e-mail (le code à six chiffres, jamais un lien : voir [docs/runbooks/email.md](../docs/runbooks/email.md)).
