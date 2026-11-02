-- M2-19: 인접공지영역(대지에 붙은 공원·광장 등). 시행령 제86조 제6항에 따라 인접대지경계선을 그 너머로 옮긴다. [[[x, y], ...], ...] EPSG:5179
alter table sites add column open_spaces jsonb not null default '[]';
