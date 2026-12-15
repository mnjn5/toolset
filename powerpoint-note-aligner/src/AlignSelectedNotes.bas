Attribute VB_Name = "AlignSelectedNotes"
Option Explicit

Private Const NOTE_FONT_SIZE As Single = 12
Private Const NOTE_WIDTH As Single = 5 * 72 / 2.54

' RibbonX onAction 콜백입니다.
' 이 프로시저와 아래 정렬 매크로는 반드시 표준 VBA 모듈에 둡니다.
Public Sub OnAlignSelectedNotes(ByVal control As IRibbonControl)
    AlignSelectedNoteShapes
End Sub

Public Sub OnFormatSelectedNotes(ByVal control As IRibbonControl)
    FormatSelectedNoteShapes
End Sub

Public Sub FormatSelectedNoteShapes()
    Dim selectedShapes As ShapeRange
    Dim note As Shape
    Dim undoStarted As Boolean

    On Error GoTo ErrorHandler
    Set selectedShapes = GetSelectedSlideShapes()
    If selectedShapes Is Nothing Then Exit Sub

    For Each note In selectedShapes
        If note.HasTextFrame = msoTrue Then
            If note.TextFrame2.HasText = msoTrue Then
                If Not undoStarted Then
                    Application.StartNewUndoEntry
                    undoStarted = True
                End If
                FormatNote note
            End If
        End If
    Next note
    Exit Sub

ErrorHandler:
    MsgBox "메모 서식 정리 중 오류가 발생했습니다." & vbCrLf & Err.Description, _
           vbExclamation, "메모 도형 관리"
End Sub

Private Sub FormatNote(ByVal note As Shape)
    Dim originalLeft As Single, originalTop As Single, originalHeight As Single
    Dim originalLock As MsoTriState
    Dim errorNumber As Long, errorDetails As String

    originalLeft = note.Left
    originalTop = note.Top
    originalHeight = note.Height
    originalLock = note.LockAspectRatio

    On Error GoTo RestoreLock
    ' 자동 맞춤이 지정한 너비, 높이 또는 표시 글자 크기를 바꾸지 않도록 합니다.
    If note.TextFrame2.AutoSize <> msoAutoSizeNone Then
        note.TextFrame2.AutoSize = msoAutoSizeNone
    End If
    note.TextFrame2.TextRange.Font.Size = NOTE_FONT_SIZE
    note.LockAspectRatio = msoFalse
    note.Width = NOTE_WIDTH
    If note.Height <> originalHeight Then note.Height = originalHeight
    If note.Left <> originalLeft Then note.Left = originalLeft
    If note.Top <> originalTop Then note.Top = originalTop
    note.LockAspectRatio = originalLock
    Exit Sub

RestoreLock:
    errorNumber = Err.Number
    errorDetails = Err.Description
    On Error Resume Next
    If note.Height <> originalHeight Then note.Height = originalHeight
    If note.Left <> originalLeft Then note.Left = originalLeft
    If note.Top <> originalTop Then note.Top = originalTop
    note.LockAspectRatio = originalLock
    On Error GoTo 0
    Err.Raise errorNumber, "FormatNote", errorDetails
End Sub

' 현재 PowerPoint 창에서 선택된 도형만 정렬합니다.
' 변경하는 Shape 속성은 Left와 Top뿐입니다.
Public Sub AlignSelectedNoteShapes()
    Dim selectedShapes As ShapeRange
    Dim shapeCount As Long
    Dim i As Long
    Dim slideWidth As Single
    Dim nextTop As Single

    Dim shapes() As Shape
    Dim originalTop() As Single
    Dim originalLeft() As Single
    Dim originalHeight() As Single

    On Error GoTo ErrorHandler

    Set selectedShapes = GetSelectedSlideShapes()
    If selectedShapes Is Nothing Then Exit Sub
    shapeCount = selectedShapes.Count
    slideWidth = Application.ActivePresentation.PageSetup.SlideWidth

    ' 이동 전에 모든 원본 값을 스냅샷합니다. 정렬 중 바뀌는 Top/Left가
    ' 다음 도형의 순서나 기준값에 영향을 주지 않게 하기 위한 단계입니다.
    ReDim shapes(1 To shapeCount)
    ReDim originalTop(1 To shapeCount)
    ReDim originalLeft(1 To shapeCount)
    ReDim originalHeight(1 To shapeCount)

    For i = 1 To shapeCount
        Set shapes(i) = selectedShapes.Item(i)
        originalTop(i) = shapes(i).Top
        originalLeft(i) = shapes(i).Left
        originalHeight(i) = shapes(i).Height
    Next i

    ' 안정 정렬: Top과 Left가 모두 같으면 원래 ShapeRange 열거 순서를 유지합니다.
    StableSortByOriginalPosition shapes, originalTop, originalLeft, originalHeight, shapeCount

    nextTop = 0
    Application.StartNewUndoEntry

    For i = 1 To shapeCount
        ' 왼쪽 변이 슬라이드 오른쪽 경계에 오도록 배치합니다.
        ' 도형의 크기/비율/서식/텍스트 속성은 건드리지 않습니다.
        shapes(i).Left = slideWidth
        shapes(i).Top = nextTop
        nextTop = nextTop + originalHeight(i)
    Next i

    Exit Sub

ErrorHandler:
    MsgBox "정렬 중 오류가 발생했습니다." & vbCrLf & _
           "오류 " & Err.Number & ": " & Err.Description, _
           vbCritical, "메모 도형 정렬"
End Sub

Private Function GetSelectedSlideShapes() As ShapeRange
    Dim window As DocumentWindow
    Dim currentSlide As Slide
    Dim selectedShapes As ShapeRange

    If Application.Windows.Count = 0 Then GoTo NeedSelection
    Set window = Application.ActiveWindow
    If window.Selection.Type <> ppSelectionShapes Then GoTo NeedSelection

    On Error Resume Next
    Set currentSlide = window.View.Slide
    On Error GoTo 0
    If currentSlide Is Nothing Then GoTo NeedSelection

    Set selectedShapes = window.Selection.ShapeRange
    If selectedShapes.Count = 0 Then GoTo NeedSelection
    Set GetSelectedSlideShapes = selectedShapes
    Exit Function

NeedSelection:
    MsgBox "현재 슬라이드에서 도형을 하나 이상 선택하세요.", _
           vbInformation, "메모 도형 관리"
End Function

' 삽입 정렬을 사용해 안정성을 보장합니다.
' 같음(Top=Top, Left=Left)에는 앞 요소를 밀지 않으므로 기존 순서가 유지됩니다.
Private Sub StableSortByOriginalPosition( _
    ByRef shapes() As Shape, _
    ByRef originalTop() As Single, _
    ByRef originalLeft() As Single, _
    ByRef originalHeight() As Single, _
    ByVal itemCount As Long)

    Dim i As Long
    Dim j As Long
    Dim candidateTop As Single
    Dim candidateLeft As Single
    Dim candidateHeight As Single
    Dim candidateShape As Shape

    For i = 2 To itemCount
        Set candidateShape = shapes(i)
        candidateTop = originalTop(i)
        candidateLeft = originalLeft(i)
        candidateHeight = originalHeight(i)
        j = i - 1

        Do While j >= 1
            If IsBefore(candidateTop, candidateLeft, originalTop(j), originalLeft(j)) Then
                Set shapes(j + 1) = shapes(j)
                originalTop(j + 1) = originalTop(j)
                originalLeft(j + 1) = originalLeft(j)
                originalHeight(j + 1) = originalHeight(j)
                j = j - 1
            Else
                Exit Do
            End If
        Loop

        Set shapes(j + 1) = candidateShape
        originalTop(j + 1) = candidateTop
        originalLeft(j + 1) = candidateLeft
        originalHeight(j + 1) = candidateHeight
    Next i
End Sub

Private Function IsBefore( _
    ByVal candidateTop As Single, _
    ByVal candidateLeft As Single, _
    ByVal existingTop As Single, _
    ByVal existingLeft As Single) As Boolean

    If candidateTop < existingTop Then
        IsBefore = True
    ElseIf candidateTop > existingTop Then
        IsBefore = False
    Else
        IsBefore = (candidateLeft < existingLeft)
    End If
End Function
