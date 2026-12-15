# Family Spending

Track expenses and remaining balances for SD ($50), RM ($130), and RQ ($50).
Each expense has an item, a cost in Singapore dollars, and optional remarks.
The same family code unlocks one shared ledger across browsers and devices.
Supabase validates the code and issues a browser token that the app remembers locally.
Use **Lock this browser** to require the code again on that browser.

## Supabase setup

1. In the Supabase dashboard, open the SQL Editor and run the [table migration](supabase/migrations/20261215000000_create_family_expenses.sql) and [family-code migration](supabase/migrations/20261215000001_add_family_code.sql), in that order.
2. Open the project's **Connect** dialog and paste the Project URL and publishable key into [supabase-config.js](supabase-config.js).
3. Generate a random family code with at least 128 bits of entropy and compute its SHA-256 digest locally.
   In SQL Editor, replace `SHA256_HEX` below with the hexadecimal digest.

```sql
insert into family_spending_private.access_code (code_hash)
values (decode('SHA256_HEX', 'hex'))
on conflict (singleton) do update
set code_hash = excluded.code_hash, generation = excluded.generation;
```

Running the same statement with a new code digest invalidates all remembered browser tokens.
The family-code ledger contains shared expenses, while prior account-owned expenses stay under their original accounts.
Keep the family code out of the repository and share it privately with the people who should have access.

## Run the app

From this folder, run `npx serve .` and open the localhost address it prints.
For access from other devices, serve the same static files over HTTPS.
Select a child's tab and choose **Add expense** to enter an item, cost, and optional remarks.
