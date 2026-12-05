-- Business Pro: three starter plans, hidden, so the admin can review the prices and turn them on. Only added when there are no plans yet.
-- Prices are in the currency set under Pro prices and payments. Yearly is ten months, so two months free.
insert into public.leave_business_plans (name, businesses, seats, monthly_price, yearly_price, active, sort)
select v.name, v.businesses, v.seats, v.monthly, v.yearly, false, v.sort
from (values
  ('Starter', 2, 10, 25.00, 250.00, 1),
  ('Team', 3, 30, 55.00, 550.00, 2),
  ('Company', 5, 100, 120.00, 1200.00, 3)
) as v(name, businesses, seats, monthly, yearly, sort)
where not exists (select 1 from public.leave_business_plans);
