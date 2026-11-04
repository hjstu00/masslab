-- M2-34: 나의 동평면 여러 개. custom_plan 에 [{coords, unitsPerFloor, name}, ...] 배열(최대 6개)을 담는다. 예전 객체 하나도 그대로 읽는다
alter table design_settings drop constraint if exists design_settings_custom_plan_check;
alter table design_settings add constraint design_settings_custom_plan_check check (custom_plan is null or (
  (jsonb_typeof(custom_plan) = 'object' and pg_column_size(custom_plan) < 20000)
  or (jsonb_typeof(custom_plan) = 'array' and jsonb_array_length(custom_plan) between 1 and 6 and pg_column_size(custom_plan) < 120000)));
