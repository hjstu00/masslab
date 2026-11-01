-- M2-9: 대지 주변 지면(공원·하천 등 수면·도로 필지). 3D 에 평면으로 그린다. [{coords: 5179 외곽선, kind: park|water|road}]
alter table sites add column ground jsonb not null default '[]';
