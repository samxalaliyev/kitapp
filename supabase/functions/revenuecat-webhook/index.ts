/**
 * Supabase Edge Function: RevenueCat Subscription Webhook
 *
 * Keeps `public.profiles` in sync with Google Play / App Store subscription lifecycle events
 * using `SUPABASE_SERVICE_ROLE_KEY` (required by RLS trigger in supabase_schema.sql).
 *
 * Deploy with:
 *   supabase functions deploy revenuecat-webhook --no-verify-jwt
 * Set secrets:
 *   supabase secrets set REVENUECAT_WEBHOOK_SECRET="your-random-bearer-secret"
 * Configure in RevenueCat Dashboard -> Integrations -> Webhooks:
 *   URL: https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook
 *   Authorization Header: Bearer <your-random-bearer-secret>
 */

// @ts-ignore - Deno runtime imports for Supabase Edge Functions
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Promise<Response>) => void;
};

type SubscriptionPlan =
  | 'free'
  | 'premium_monthly'
  | 'premium_quarterly'
  | 'premium_yearly'
  | 'max_monthly'
  | 'max_yearly';

function resolvePlanFromProductId(productId?: string): SubscriptionPlan {
  const id = (productId || '').toLowerCase();
  if (id.includes('max') && id.includes('year')) return 'max_yearly';
  if (id.includes('max') && id.includes('month')) return 'max_monthly';
  if (id.includes('quarter') || id.includes('3m') || id.includes('three')) return 'premium_quarterly';
  if (id.includes('month') && !id.includes('3')) return 'premium_monthly';
  return 'premium_yearly';
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  // 1. Verify RevenueCat Authorization header
  const expectedSecret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  const authHeader = req.headers.get('Authorization') || '';
  if (expectedSecret && authHeader !== `Bearer ${expectedSecret}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server misconfigured' }), { status: 500 });
  }

  try {
    const payload = await req.json();
    const event = payload?.event;
    if (!event) {
      return new Response(JSON.stringify({ ok: true, ignored: 'no_event' }), { status: 200 });
    }

    const userId: string | undefined = event.app_user_id;
    const eventType: string = event.type || '';
    const productId: string | undefined = event.product_id;
    const expirationAtMs: number | undefined = event.expiration_at_ms;

    // Ignore anonymous RevenueCat IDs that aren't Supabase UUIDs
    if (!userId || userId.startsWith('$RCAnonymousID:')) {
      return new Response(JSON.stringify({ ok: true, ignored: 'anonymous_user' }), { status: 200 });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Never downgrade system admin accounts
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .maybeSingle();

    if (existingProfile?.role === 'admin') {
      return new Response(JSON.stringify({ ok: true, ignored: 'admin_protected' }), { status: 200 });
    }

    const expiresAtIso = expirationAtMs ? new Date(expirationAtMs).toISOString() : null;

    if (
      eventType === 'INITIAL_PURCHASE' ||
      eventType === 'RENEWAL' ||
      eventType === 'UNCANCELLATION' ||
      eventType === 'PRODUCT_CHANGE' ||
      eventType === 'NON_RENEWING_PURCHASE'
    ) {
      const plan = resolvePlanFromProductId(productId);
      await supabase
        .from('profiles')
        .update({
          role: 'premium',
          subscription_plan: plan,
          subscription_status: 'active',
          subscription_expires_at: expiresAtIso,
        })
        .eq('id', userId);
    } else if (eventType === 'CANCELLATION') {
      // User turned off auto-renew, still keeps access until expiration_at_ms
      await supabase
        .from('profiles')
        .update({
          subscription_status: 'canceled',
          subscription_expires_at: expiresAtIso,
        })
        .eq('id', userId);
    } else if (eventType === 'BILLING_ISSUE') {
      await supabase
        .from('profiles')
        .update({
          subscription_status: 'past_due',
        })
        .eq('id', userId);
    } else if (eventType === 'EXPIRATION') {
      await supabase
        .from('profiles')
        .update({
          role: 'free',
          subscription_plan: 'free',
          subscription_status: 'expired',
          subscription_expires_at: expiresAtIso,
        })
        .eq('id', userId);
    }

    return new Response(JSON.stringify({ ok: true, eventType, userId }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Webhook error' }),
      { status: 400 },
    );
  }
});

