Attribute VB_Name = "GaplessAlign"
Option Explicit

Public Sub AlignGaplessVertical(ByVal control As IRibbonControl)
    PackSelection True
End Sub

Public Sub AlignGaplessHorizontal(ByVal control As IRibbonControl)
    PackSelection False
End Sub

Private Sub PackSelection(ByVal vertical As Boolean)
    Dim selected As ShapeRange
    Dim selection As selection
    Dim item As Shape
    Dim count As Long, i As Long, j As Long, key As Long
    Dim order() As Long
    Dim along() As Double, across() As Double, extent() As Double
    Dim originalLeft() As Single, originalTop() As Single
    Dim nextEdge As Double, anchor As Double
    Dim angle As Double, boxWidth As Double, boxHeight As Double
    Dim leftEdge As Double, topEdge As Double
    Dim touched As Long

    On Error GoTo Failed
    If Application.Windows.Count = 0 Then GoTo NeedSelection
    Set selection = Application.ActiveWindow.Selection
    If selection.Type <> ppSelectionShapes Then GoTo NeedSelection
    If selection.HasChildShapeRange Then
        Set selected = selection.ChildShapeRange
    Else
        Set selected = selection.ShapeRange
    End If
    count = selected.Count
    If count < 2 Then GoTo NeedSelection

    ReDim order(1 To count)
    ReDim along(1 To count)
    ReDim across(1 To count)
    ReDim extent(1 To count)
    ReDim originalLeft(1 To count)
    ReDim originalTop(1 To count)

    For i = 1 To count
        Set item = selected(i)
        originalLeft(i) = item.Left
        originalTop(i) = item.Top
        angle = item.Rotation * (4 * Atn(1)) / 180
        boxWidth = Abs(Cos(angle)) * item.Width + Abs(Sin(angle)) * item.Height
        boxHeight = Abs(Sin(angle)) * item.Width + Abs(Cos(angle)) * item.Height
        leftEdge = item.Left + (item.Width - boxWidth) / 2
        topEdge = item.Top + (item.Height - boxHeight) / 2
        If vertical Then
            along(i) = topEdge
            across(i) = leftEdge
            extent(i) = boxHeight
        Else
            along(i) = leftEdge
            across(i) = topEdge
            extent(i) = boxWidth
        End If
        order(i) = i
    Next i

    ' Stable order by the packing edge, then by the perpendicular edge.
    For i = 2 To count
        key = order(i)
        j = i - 1
        Do While j > 0
            If along(order(j)) < along(key) Then Exit Do
            If along(order(j)) = along(key) Then
                If across(order(j)) <= across(key) Then Exit Do
            End If
            order(j + 1) = order(j)
            j = j - 1
        Loop
        order(j + 1) = key
    Next i

    nextEdge = along(order(1)) + extent(order(1))
    anchor = across(order(1))
    Application.StartNewUndoEntry
    For i = 2 To count
        key = order(i)
        Set item = selected(key)
        touched = i
        If vertical Then
            item.Left = originalLeft(key) + anchor - across(key)
            item.Top = originalTop(key) + nextEdge - along(key)
        Else
            item.Top = originalTop(key) + anchor - across(key)
            item.Left = originalLeft(key) + nextEdge - along(key)
        End If
        nextEdge = nextEdge + extent(key)
    Next i
    Exit Sub

NeedSelection:
    MsgBox "Select two or more objects on the slide.", vbInformation, "Gapless Align"
    Exit Sub

Failed:
    Dim details As String
    details = Err.Description
    On Error Resume Next
    For i = touched To 2 Step -1
        key = order(i)
        selected(key).Left = originalLeft(key)
        selected(key).Top = originalTop(key)
    Next i
    MsgBox details, vbExclamation, "Gapless Align"
End Sub
