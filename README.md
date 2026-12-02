# Unity_Gacha
Unity_Gacha - 위너에서 가챠(유니티 엔진 기반)

gacha3.silverruler.xyz 가챠 서비스의 프론트엔드 소스입니다.

| 폴더 | 내용 |
|---|---|
| `unity/` | Unity 6 (6000.6.11f1) 프로젝트 — 크레인 3D·물리 엔진. WebGL 로 빌드 |
| `web/` | React + Vite 페이지 — UI, 미니게임, Unity 브릿지(`src/unity/unityCraneEngine.ts`) |

- 서버 API(`/api/gacha/*`)는 별도 레포 `AIAL_Winner` 에 있습니다.
- 배포 흐름: Unity WebGL 빌드 → `web/public/unity` 에 복사 → `npm run build` → `dist` 업로드.
- `unity/Library`, 빌드 결과물, `web/node_modules`, `web/public/unity` 는 커밋하지 않습니다(재생성 가능).
