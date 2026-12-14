-- Allow authenticated subscribers and tenant members to SELECT deactivated historical
-- `plan_prices` rows referenced by their own subscriptions (grandfathered pricing),
-- while keeping non-subscribed historical price versions hidden from public queries.

CREATE POLICY "plan_prices_subscriber_history_select_policy"
ON "plan_prices"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.subscriptions s
    WHERE (
      s.plan_price_id = plan_prices.id
      OR s.pending_upgrade_plan_price_id = plan_prices.id
      OR s.pending_downgrade_plan_price_id = plan_prices.id
    )
    AND (
      (
        s.owner_type = 'USER'
        AND s.owner_user_id = public.medisphere_current_actor_id()
      )
      OR (
        s.owner_type = 'ORGANIZATION'
        AND public.medisphere_current_tenant_id() IS NOT NULL
        AND s.tenant_id = public.medisphere_current_tenant_id()
      )
    )
  )
);
