-- M2-31: 경사대지. {"levels": [꼭짓점별 지반고(m) 또는 null, ...], "adj": 인접대지 평균 지반고 또는 null}. 없으면 평지
alter table sites add column terrain jsonb;
