# PowerPoint 메모 도형 관리

홈 탭의 메모 도형 관리 그룹에 메모 정렬과 메모 서식 정리 명령을 제공합니다.

구성:

```text
powerpoint-note-aligner/
├── src/
│   └── AlignSelectedNotes.bas          # 표준 VBA 모듈
├── ribbon/
│   └── customUI14.xml                  # RibbonX 홈 탭 사용자 지정 그룹/버튼
├── docs/
│   └── PPAM_제작_및_테스트_가이드.md
└── verification/
    └── validate-package.ps1            # PowerPoint 없이 가능한 정적 검증
```

자세한 제작·등록·테스트 절차는 [PPAM 제작 및 테스트 가이드](docs/PPAM_제작_및_테스트_가이드.md)를 참고하세요.

## 기존 PPAM 파일

- `NoteAligner.ppam`: PowerPoint에서 저장한 VBA 포함 원본
- `NoteAligner-Ribbon.ppam`: 원본 VBA를 보존하고 `customUI14.xml`을 넣은 등록용 추가 기능

위 파일에는 이전 버전의 VBA가 들어 있습니다. 새 명령을 사용하려면 수정된 VBA를 가져와 PowerPoint에서 새 원본 PPAM을 저장한 다음 `verification/add-ribbon-to-ppam.ps1`을 사용합니다. 스크립트는 입력 파일을 수정하지 않고 별도의 출력 파일을 만듭니다.

## 현재 구현의 위치 규칙

- 수평 위치: 도형의 왼쪽 변을 `SlideWidth`에 둡니다. 따라서 도형은 슬라이드 오른쪽 경계에서 시작해 오른쪽 바깥으로 뻗습니다.
- 수직 위치: 정렬 순서의 첫 도형은 `Top = 0`에서 시작하고, 이후 도형은 바로 앞 도형의 원래 `Height`를 더한 위치에 배치합니다.
- 순서: 원래 `Top` 오름차순 → 원래 `Left` 오름차순 → 두 값이 모두 같으면 `ShapeRange` 열거 순서 유지입니다.

슬라이드 안쪽 오른쪽에 도형의 오른쪽 변을 맞추려는 요구라면 VBA의 `shapes(i).Left = slideWidth` 한 줄을 `shapes(i).Left = slideWidth - shapes(i).Width`로 바꿔야 합니다. 현재 코드는 사용자가 확정한 “오른쪽 바깥” 규칙에 맞춰져 있습니다.

## 메모 서식 정리

선택한 도형 중 텍스트가 있는 도형의 글자를 12pt로, 너비를 5cm로 바꿉니다. 위치와 높이, 글꼴과 색 등 다른 서식은 유지합니다. 지정한 크기를 유지하기 위해 대상 도형의 텍스트 자동 맞춤을 끕니다.
