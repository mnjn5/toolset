[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$InputPpam,

    [Parameter(Mandatory = $true)]
    [string]$OutputPpam,

    [string]$RibbonXml = (Join-Path $PSScriptRoot '..\ribbon\customUI14.xml')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$inputPath = (Resolve-Path -LiteralPath $InputPpam).Path
$ribbonPath = (Resolve-Path -LiteralPath $RibbonXml).Path
$outputPath = [IO.Path]::GetFullPath($OutputPpam)

if ($inputPath -eq $outputPath) {
    throw 'InputPpam and OutputPpam must be different files.'
}
if (Test-Path -LiteralPath $outputPath) {
    throw "Output already exists: $outputPath"
}
if ([IO.Path]::GetExtension($outputPath) -ne '.ppam') {
    throw 'Output file extension must be .ppam.'
}

[xml]$ribbon = Get-Content -LiteralPath $ribbonPath -Raw
if ($ribbon.DocumentElement.LocalName -ne 'customUI' -or
    $ribbon.DocumentElement.NamespaceURI -ne 'http://schemas.microsoft.com/office/2009/07/customui') {
    throw 'Ribbon XML must use the Office 2010+ customUI namespace.'
}

$source = [IO.Compression.ZipFile]::OpenRead($inputPath)
try {
    if ($null -ne $source.GetEntry('customUI/customUI14.xml')) {
        throw 'Input PPAM already contains customUI/customUI14.xml.'
    }

    $relationshipEntry = $source.GetEntry('_rels/.rels')
    $contentTypesEntry = $source.GetEntry('[Content_Types].xml')
    $vbaEntry = $source.GetEntry('ppt/vbaProject.bin')
    if ($null -eq $relationshipEntry -or $null -eq $contentTypesEntry -or $null -eq $vbaEntry) {
        throw 'Input is missing required PPAM package parts.'
    }

    $reader = [IO.StreamReader]::new($relationshipEntry.Open())
    try { [xml]$relationships = $reader.ReadToEnd() }
    finally { $reader.Dispose() }

    $relationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships'
    $relationshipType = 'http://schemas.microsoft.com/office/2007/relationships/ui/extensibility'
    foreach ($existing in $relationships.DocumentElement.ChildNodes) {
        if ($existing.GetAttribute('Type') -eq $relationshipType) {
            throw 'Input PPAM already contains an Office 2010+ Ribbon relationship.'
        }
    }

    $newRelationship = $relationships.CreateElement('Relationship', $relationshipNamespace)
    $newRelationship.SetAttribute('Id', 'rIdCustomUI14')
    $newRelationship.SetAttribute('Type', $relationshipType)
    $newRelationship.SetAttribute('Target', 'customUI/customUI14.xml')
    [void]$relationships.DocumentElement.AppendChild($newRelationship)

    $destination = [IO.Compression.ZipFile]::Open($outputPath, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($entry in $source.Entries) {
            $newEntry = $destination.CreateEntry($entry.FullName, [IO.Compression.CompressionLevel]::Optimal)
            $newEntry.LastWriteTime = $entry.LastWriteTime
            $outputStream = $newEntry.Open()
            try {
                if ($entry.FullName -eq '_rels/.rels') {
                    $settings = [Xml.XmlWriterSettings]::new()
                    $settings.Encoding = [Text.UTF8Encoding]::new($false)
                    $settings.CloseOutput = $false
                    $writer = [Xml.XmlWriter]::Create($outputStream, $settings)
                    try { $relationships.Save($writer) }
                    finally { $writer.Dispose() }
                } else {
                    $inputStream = $entry.Open()
                    try { $inputStream.CopyTo($outputStream) }
                    finally { $inputStream.Dispose() }
                }
            } finally { $outputStream.Dispose() }
        }

        $ribbonEntry = $destination.CreateEntry('customUI/customUI14.xml', [IO.Compression.CompressionLevel]::Optimal)
        $ribbonStream = $ribbonEntry.Open()
        try {
            $bytes = [IO.File]::ReadAllBytes($ribbonPath)
            $ribbonStream.Write($bytes, 0, $bytes.Length)
        } finally { $ribbonStream.Dispose() }
    } finally { $destination.Dispose() }
} catch {
    if (Test-Path -LiteralPath $outputPath) {
        Remove-Item -LiteralPath $outputPath -Force
    }
    throw
} finally { $source.Dispose() }

Write-Output "Created: $outputPath"
