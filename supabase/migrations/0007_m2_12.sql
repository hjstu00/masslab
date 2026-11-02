-- M2-12: 공사비 단가(만원/㎡)를 사용자가 정한다. 기존 프로젝트는 그동안 쓰던 260 으로 채운다.
alter table design_settings add column cost_per_m2_manwon numeric(6,1) not null default 260
  check (cost_per_m2_manwon between 50 and 2000);
