# Family Spending

Track expenses and remaining balances for SD ($50), RM ($130), and RQ ($50).
Each expense has an item, a cost in Singapore dollars, and optional remarks.
The browser uses Supabase Auth and stores expenses in Supabase Postgres.
One parent account manages all three tabs and can sign in from multiple devices.

## Supabase setup

1. In the Supabase dashboard, open the SQL Editor and run the [table migration](supabase/migrations/20261215000000_create_family_expenses.sql) once.
2. Open the project's **Connect** dialog and paste the Project URL and publishable key into [supabase-config.js](supabase-config.js).
3. Under **Authentication → Users**, create a confirmed email/password user for the parent and use that account to sign in to the tracker.

The migration enables Row Level Security, so signed-in users can access only the expenses created under their own account.
Use the browser-safe publishable key in the configuration file and keep the project's secret and service-role keys private. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)

## Run the app

From this folder, run `npx serve .` and open the localhost address it prints.
For access from other devices, serve the same static files over HTTPS.
Select a child's tab and choose **Add expense** to enter an item, cost, and optional remarks.
