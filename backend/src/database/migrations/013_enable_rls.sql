-- 013_enable_rls.sql
-- Enable Row Level Security on every application table in the public schema.
--
-- The Express backend connects as the PostgreSQL table owner (Supabase pooler
-- user "postgres") and is therefore not restricted by RLS. No policies are
-- created, so the Supabase REST API (anon / authenticated keys) cannot read or
-- write these tables directly. All customer and admin access goes through the
-- Express API, which enforces its own JWT authorization.
--
-- The Supabase Storage buckets (public product-images, private
-- payment-receipts) are separate and are accessed only by the backend with the
-- server-side secret key.
--
-- Safe to run more than once.

DO $$
DECLARE
  table_name TEXT;
  protected_tables TEXT[] := ARRAY[
    'admin_audit_logs',
    'admins',
    'bank_accounts',
    'cart_items',
    'carts',
    'categories',
    'customer_addresses',
    'customers',
    'email_verification_tokens',
    'inventory_adjustments',
    'order_items',
    'order_status_history',
    'orders',
    'payment_reconciliation_issues',
    'payment_webhook_events',
    'payments',
    'product_images',
    'products',
    'simulated_payment_events'
  ];
BEGIN
  FOREACH table_name IN ARRAY protected_tables LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = table_name
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    END IF;
  END LOOP;
END
$$;
