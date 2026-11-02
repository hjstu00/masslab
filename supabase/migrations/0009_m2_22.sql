-- M2-22: 프로젝트 정보(발주처·발주담당자·작성자·작성자연락처·건축설계단계·건축설계사무소·시공사). 키·길이는 앱이 제한한다.
alter table projects add column info jsonb not null default '{}' check (jsonb_typeof(info) = 'object' and pg_column_size(info) < 4000);
