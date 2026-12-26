-- The beta is free. "none" still means that no paid plan is active, but it now
-- comes with limits a person can use instead of nothing at all.
UPDATE billing_plans
SET display_name = 'Free beta', generation_allowance = 60, stream_allowance = 3,
    updated_at = now()
WHERE id = 'none';

UPDATE account_billing
SET entitlement_status = 'active', updated_at = now()
WHERE plan_id = 'none' AND entitlement_status = 'generation_paused';
