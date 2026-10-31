-- M2-7: 토지이용계획 키워드(용도구역·지구단위계획구역 이름). 필지를 고를 때 브이월드에서 받아 둔다.
alter table sites add column keywords jsonb not null default '[]';
