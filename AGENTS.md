# Family Spending

- Publish only the Supabase project URL and publishable key in the static site.
- Route shared expense reads and writes through the token-checked Supabase functions and keep direct table access closed to `anon`.
- Apply Supabase migrations before publishing frontend changes that depend on them.
- Keep expense actions in a dedicated column with a fixed-size button and an accessible name.
