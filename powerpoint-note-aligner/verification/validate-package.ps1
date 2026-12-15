[CmdletBinding()]
param(
    [string]$PackageRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
)

$ErrorActionPreference = 'Stop'

$vbaPath = Join-Path $PackageRoot 'src\AlignSelectedNotes.bas'
$xmlPath = Join-Path $PackageRoot 'ribbon\customUI14.xml'

if (-not (Test-Path -LiteralPath $vbaPath)) {
    throw "VBA source not found: $vbaPath"
}

if (-not (Test-Path -LiteralPath $xmlPath)) {
    throw "Ribbon XML not found: $xmlPath"
}

$vba = Get-Content -LiteralPath $vbaPath -Encoding UTF8 -Raw
[xml]$xml = Get-Content -LiteralPath $xmlPath -Encoding UTF8 -Raw

$ns = New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
$ns.AddNamespace('customUI', 'http://schemas.microsoft.com/office/2009/07/customui')

$group = $xml.SelectSingleNode('//customUI:tab[@idMso="TabHome"]/customUI:group[@id="grpNoteAlignerHome"]', $ns)
if ($null -eq $group) {
    throw 'The note management group must be on the Home tab.'
}

$callbacks = @{
    btnAlignSelectedNotes = 'OnAlignSelectedNotes'
    btnFormatSelectedNotes = 'OnFormatSelectedNotes'
}
foreach ($id in $callbacks.Keys) {
    $button = $group.SelectSingleNode("customUI:button[@id='$id']", $ns)
    $callback = $callbacks[$id]
    if ($null -eq $button -or $button.GetAttribute('onAction') -ne $callback) {
        throw "Ribbon button $id must call $callback."
    }
    if ($vba -notmatch "(?m)^Public Sub ${callback}\(ByVal control As IRibbonControl\)") {
        throw "Missing VBA callback: $callback"
    }
}

foreach ($requiredText in @(
    'Public Sub AlignSelectedNoteShapes',
    'Public Sub FormatSelectedNoteShapes',
    'Selection.ShapeRange',
    'PageSetup.SlideWidth',
    'StableSortByOriginalPosition',
    'shapes(i).Left = slideWidth',
    'nextTop = 0',
    'shapes(i).Top = nextTop',
    'nextTop = nextTop + originalHeight(i)',
    'NOTE_WIDTH As Single = 5 * 72 / 2.54',
    'NOTE_FONT_SIZE As Single = 12',
    'note.TextFrame2.HasText = msoTrue',
    'note.TextFrame2.TextRange.Font.Size = NOTE_FONT_SIZE',
    'note.Width = NOTE_WIDTH'
)) {
    if ($vba.IndexOf($requiredText, [System.StringComparison]::Ordinal) -lt 0) {
        throw "VBA source is missing required text: $requiredText"
    }
}

Write-Output 'PASS: VBA and RibbonX package structure is valid.'
Write-Output "VBA: $vbaPath"
Write-Output "XML: $xmlPath"
