-- M2-3: 배치제한영역(로컬 좌표 외곽선 목록). 사업영역 직접 그리기는 pnus 가 빈 배열인 대지로 저장한다.
alter table sites add column restricted jsonb not null default '[]';
