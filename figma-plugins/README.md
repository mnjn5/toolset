# Figma 플러그인 모음

이 폴더 아래에 플러그인을 하나씩 폴더로 둡니다. 각 폴더에 `manifest.json`이 있고, 그 폴더가 Figma에 가져오는 단위입니다.

```text
figma-plugins/
├── Node-Link-Viewer/    # 연결 화면 미리보기 · Node Link Preview
├── flow-importer/       # HTML 업무흐름도 → Figma 컴포넌트 변환
├── drawio-importer/     # draw.io(.drawio) → Figma 컴포넌트 변환
├── dist/                # 배포용 zip (build_dist.py로 생성)
└── build_dist.py        # 플러그인 폴더마다 dist/<폴더명>.zip 생성
```

## 설치 (공통)

1. Figma 데스크톱 앱에서 디자인 파일을 엽니다.
2. **Plugins → Development → Import plugin from manifest…** → 설치할 플러그인 폴더의 `manifest.json`을 선택합니다.
3. **Plugins → Development**에서 플러그인을 실행합니다.

코드를 고친 뒤에는 플러그인을 다시 실행하면 바뀐 코드가 적용됩니다.

## 새 플러그인 추가

1. `figma-plugins/<플러그인-이름>/`에 `manifest.json`, `code.js`, `ui.html`을 둡니다.
2. `python figma-plugins/build_dist.py`를 실행해 `dist/<플러그인-이름>.zip`을 만듭니다.
3. 루트 `index.html`의 `Figma 플러그인` 섹션에 카드를 하나 추가하고, 아래 목록에 한 줄을 추가합니다.

## 목록

| 폴더 | 설명 | 원본 위치 |
|---|---|---|
| `rename-by-label-widget` | FlowAssistor 위젯 · Flow 연결선 편집, Label 이름 관리, XML에서 draw.io 파일 및 붙여넣기 지원 | drawio-importer |

draw.io 가져오기 소스를 변경한 뒤에는 저장소 루트에서 `node figma-plugins/build-flow-assistor.cjs`로 위젯에 반영하고 `node figma-plugins/flow-assistor.test.cjs`로 검증합니다. 기존 단독 플러그인과 위젯의 컴포넌트 매핑은 따로 저장됩니다.
| `rename-by-label` | 선택 영역의 인스턴스 이름에 레이블 적용·갱신·제거 | — |
| `Node-Link-Viewer` | 컴포넌트·인스턴스를 선택하면 다른 페이지의 연결 화면을 미리 보고 이동 | — |
| `flow-importer` | 프로세스 플로우 HTML(SVG 도식 + Description)을 요소 종류별 Figma 컴포넌트 인스턴스로 변환 | `Project_HF-UIUXEnh/60_기획_기타업무/figma-flow-importer` |
| `drawio-importer` | `.drawio` 파일(여러 페이지·압축본 지원)의 도형·연결선을 Figma 컴포넌트 인스턴스·커넥터로 변환 | `Project_HF-UIUXEnh/60_기획_기타업무/figma-drawio-importer` |
