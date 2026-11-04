-- M2-34: 일조 이격을 정남방향 기준으로(정비구역 등, 건축법 제61조 제3항). north_sunlight 가 켜져 있을 때만 쓴다
alter table design_settings add column if not exists sunlight_south boolean not null default false;
