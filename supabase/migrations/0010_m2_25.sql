-- M2-25: 나의 동평면(CAD 에서 불러온 동 외곽선·층당 세대수). {coords: [[x, y], ...] m, 원점 중심·장축 = x, unitsPerFloor, name}
alter table design_settings add column custom_plan jsonb check (custom_plan is null or (jsonb_typeof(custom_plan) = 'object' and pg_column_size(custom_plan) < 20000));
