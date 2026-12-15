# PowerPoint PPAM 제작 및 테스트 가이드

이 샘플은 독립 실행 프로그램이 아니라 PowerPoint에 등록하는 `.ppam` 추가 기능입니다. VBA가 정렬을 수행하고 RibbonX가 기본 홈 탭에 사용자 지정 그룹과 버튼을 노출합니다.

## 1. 필요한 파일

- `src/AlignSelectedNotes.bas`: PowerPoint VBA 표준 모듈에 가져올 코드
- `ribbon/customUI14.xml`: PPAM 패키지에 삽입할 RibbonX XML

RibbonX를 PPAM에 삽입하려면 Office Open XML의 사용자 지정 UI를 편집할 수 있는 도구가 필요합니다. 예를 들면 Office용 Custom UI Editor 계열 도구 또는 Open XML 패키지 편집 도구를 사용할 수 있습니다. XML은 `customUI14.xml` 이름과 2009/07 customUI 네임스페이스를 사용합니다.

패키지 편집 도구가 내부 구조를 보여 주는 경우, 사용자 지정 UI 파트는 보통 다음처럼 보입니다. 관계 파일과 Content Type 등록은 편집 도구가 자동으로 생성하도록 맡기는 것이 안전합니다.

```text
PPAM package
├── [Content_Types].xml
├── _rels/.rels                         # custom UI extensibility 관계 포함
└── customUI/
    └── customUI14.xml                  # 이 폴더/파일에 XML 내용 삽입
```

## 2. PPAM 만들기

프로젝트에 들어 있는 PPAM은 이전 버전입니다. 아래 절차에서 수정된 VBA를 가져와 새 PPAM을 만든 뒤 두 버튼을 확인합니다.

1. PowerPoint를 열고 빈 프레젠테이션을 만듭니다.
2. `Alt+F11`로 VBA 편집기를 열고, `삽입 > 모듈`로 표준 모듈을 추가합니다.
3. `src/AlignSelectedNotes.bas`를 가져오거나 내용을 붙여 넣습니다. 코드는 `ThisPresentation`, 슬라이드 모듈, 사용자 폼이 아니라 표준 모듈에 있어야 합니다. UTF-8 `.bas`를 가져왔을 때 한글이 깨지면 모듈 코드 전체를 선택하고 원본 파일 내용을 VBA 편집기에 직접 붙여 넣어 한글 주석과 메시지를 복구합니다.
4. VBA 편집기에서 `디버그 > VBAProject 컴파일`을 실행합니다. 컴파일 오류가 있으면 PPAM으로 저장하기 전에 수정합니다.
5. PowerPoint에서 `파일 > 다른 이름으로 저장`을 선택하고 파일 형식을 `PowerPoint 추가 기능 (*.ppam)`으로 저장합니다.
6. 저장한 `.ppam`을 RibbonX 편집 도구로 엽니다.
7. `customUI14.xml`을 추가하고 `ribbon/customUI14.xml`의 내용을 붙여 넣은 뒤 저장합니다. 또는 다음 명령으로 XML을 별도의 PPAM에 넣을 수 있습니다.

   ```powershell
   & .\verification\add-ribbon-to-ppam.ps1 -InputPpam .\NoteManager.ppam -OutputPpam .\NoteManager-Ribbon.ppam
   ```
8. RibbonX를 삽입한 뒤 VBA 프로젝트에 디지털 서명을 사용할 경우, XML 저장 후 최종 PPAM에 다시 서명합니다. 패키지 수정은 기존 서명을 무효화할 수 있습니다.

## 3. PowerPoint에 등록

1. PowerPoint에서 `파일 > 옵션 > 추가 기능`을 엽니다.
2. 아래쪽 `관리`에서 `PowerPoint 추가 기능`을 선택하고 `이동`을 누릅니다.
3. `새로 추가`를 눌러 `.ppam` 파일을 선택합니다.
4. 목록에서 추가 기능이 체크되어 있는지 확인합니다.
5. 기본 `홈` 탭에 사용자 지정 그룹 `메모 도형 관리`와 `메모 정렬`, `메모 서식 정리` 버튼이 나타나는지 확인합니다.

조직 보안 정책으로 매크로가 차단되면 신뢰할 수 있는 위치에 PPAM을 두거나 조직 정책에 맞는 디지털 서명을 사용해야 합니다. 매크로 보안 설정을 무리하게 낮추는 방식은 권장하지 않습니다.

## 4. 사용 방법

1. 작업할 PPTX를 엽니다.
2. 현재 슬라이드에서 정렬할 도형만 다중 선택합니다. 선택되지 않은 도형은 건드리지 않습니다.
3. `홈 > 메모 도형 관리 > 메모 정렬` 버튼을 누릅니다.
4. 선택 도형은 다음 기준으로 정렬됩니다.

   - 원래 `Top` 오름차순
   - 원래 `Top`이 같으면 원래 `Left` 오름차순
   - `Top`과 `Left`가 모두 같으면 `Selection.ShapeRange.Item(1..n)`의 기존 열거 순서

5. 정렬 순서의 첫 도형은 `Top = 0`에서 시작합니다. 각 다음 도형의 `Top`은 앞 도형의 배치된 `Top`에 원래 `Height`를 더한 값입니다.
6. 각 도형의 `Left`는 `SlideWidth`가 됩니다. 즉 도형의 왼쪽 변이 슬라이드 오른쪽 경계에 놓이고, 도형은 슬라이드 바깥쪽으로 뻗습니다.

선택한 텍스트 도형의 서식을 정리하려면 **홈 → 메모 도형 관리 → 메모 서식 정리**를 누릅니다. 글자 크기는 12pt, 너비는 5cm가 됩니다. 위치, 높이, 글꼴과 색은 유지되며 텍스트 자동 맞춤은 꺼집니다.

## 5. PPTX로 고객 전달하기

정렬이 끝난 작업 프레젠테이션에서 `파일 > 다른 이름으로 저장`을 선택하고 `PowerPoint 프레젠테이션 (*.pptx)`으로 저장합니다. VBA가 포함된 원본/애드인은 PPAM으로 유지되고, 고객에게 전달하는 최종 PPTX에는 VBA가 포함되지 않습니다.

저장 과정에서 매크로를 제거한다는 확인 메시지가 나오면 PPTX 형식으로 저장하는 것이 맞는지 확인하고 계속합니다. 고객이 버튼을 다시 사용해야 하는 경우에만 고객 PC에도 PPAM을 별도로 등록해야 합니다.

## 6. 테스트 체크리스트

다음 테스트는 임의의 도형을 여러 개 만들어 각 도형의 이름, 채우기, 선, 효과, 텍스트, 글꼴, 텍스트 상자 여백을 서로 다르게 한 뒤 실행합니다.

| 테스트 | 확인 내용 |
| --- | --- |
| 도형 0개 또는 텍스트 커서 | 안내 메시지가 표시되고 아무 도형도 변경되지 않음 |
| 도형 1개 | `Left=SlideWidth`, `Top=0`, 크기/서식은 유지 |
| 서로 다른 Top | 원래 Top 오름차순으로 배치 |
| 같은 Top, 다른 Left | 원래 Left 오름차순으로 배치 |
| 같은 Top과 Left | 기존 `ShapeRange` 열거 순서 유지 |
| 높이가 서로 다른 도형 | 각 다음 Top이 앞 도형의 Top+Height와 정확히 일치 |
| 선택하지 않은 도형 | 위치와 서식이 변경되지 않음 |
| 메모 서식 정리 | 선택된 텍스트 도형만 12pt·5cm로 변경되고 위치·높이·비율 잠금과 다른 서식이 유지됨 |
| 정렬 후 저장 | 최종 `.pptx`를 닫았다가 다시 열어 결과 유지, VBA 프로젝트 없음 |

## 7. 중요한 PowerPoint VBA 동작

- `Selection.ShapeRange`는 현재 선택된 슬라이드 객체들의 ShapeRange를 반환합니다. 따라서 코드는 전체 슬라이드의 `Shapes` 컬렉션을 순회하지 않습니다.
- `PageSetup.SlideWidth`는 포인트 단위의 슬라이드 폭입니다. PowerPoint 도형의 `Left`, `Top`, `Height`도 포인트 기반 좌표이므로 별도 단위 변환이 필요하지 않습니다.
- 메모 정렬 명령이 대입하는 도형 속성은 `Left`와 `Top`뿐입니다. `Width`, `Height`, `Rotation`, `LockAspectRatio`, Fill, Line, Effect, TextFrame, 글꼴, 텍스트 상자 여백에는 대입하지 않습니다.
- PowerPoint VBA는 “사용자가 도형을 마우스로 클릭한 실제 시간순”을 별도 속성으로 제공하지 않습니다. 이 구현에서 말하는 기존 선택 순서는 매크로가 받은 `ShapeRange.Item(1..n)` 열거 순서이며, 안정 정렬로 동률 항목을 재배열하지 않습니다. 실제 클릭 시간순을 반드시 별도로 기록해야 한다면 Ribbon 콜백만으로는 부족하고 별도 이벤트/선택 추적 설계가 필요합니다.

## 8. 문제 해결

### 탭이 나타나지 않는 경우

- XML이 PPAM의 루트가 아니라 사용자 지정 UI 파트로 삽입되었는지 확인합니다.
- 파일 이름이 `customUI14.xml`인지 확인합니다.
- XML이 UTF-8이고 네임스페이스가 `http://schemas.microsoft.com/office/2009/07/customui`인지 확인합니다.
- `onAction` 값 `OnAlignSelectedNotes`와 `OnFormatSelectedNotes`가 표준 모듈의 Public 프로시저 이름과 정확히 같은지 확인합니다.
- XML을 저장한 뒤 PowerPoint를 완전히 종료하고 다시 시작합니다.

### 버튼을 눌러도 오류가 나는 경우

- PPTX가 보호 보기이거나 읽기 전용인지 확인합니다.
- 현재 창이 슬라이드/일반 보기인지 확인합니다. 슬라이드 마스터나 슬라이드 정렬 보기에서는 현재 슬라이드가 없을 수 있습니다.
- 도형이 잠겨 있거나 보호된 프레젠테이션인지 확인합니다.
- VBA 편집기에서 `디버그 > VBAProject 컴파일`을 다시 실행합니다.

### 슬라이드 안쪽 오른쪽에 맞추고 싶은 경우

현재 확정 규칙은 도형의 왼쪽 변을 슬라이드 오른쪽 경계에 두는 것입니다. 슬라이드 안쪽에서 오른쪽 변을 맞추려면 `AlignSelectedNotes.bas`의 다음 줄을 바꿉니다.

```vb
' 현재: 슬라이드 오른쪽 바깥
shapes(i).Left = slideWidth

' 대안: 슬라이드 안쪽 오른쪽 맞춤
shapes(i).Left = slideWidth - shapes(i).Width
```
