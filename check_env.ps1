$ErrorActionPreference = 'Stop'
$candidates = @(
  (Join-Path $PSScriptRoot '.env'),
  (Join-Path (Split-Path $PSScriptRoot -Parent) '.env')
)
foreach ($p in $candidates) {
  if (Test-Path $p) {
    Write-Output ("FOUND: " + $p)
    $lines = Get-Content -Path $p -Encoding UTF8
    foreach ($line in $lines) {
      $t = $line.Trim()
      if ($t -eq '' -or $t.StartsWith('#')) { continue }
      $i = $t.IndexOf('=')
      if ($i -lt 0) { continue }
      $k = $t.Substring(0, $i).Trim()
      $v = $t.Substring($i + 1).Trim().Trim('"').Trim("'")
      Write-Output ("  " + $k + " -> length=" + $v.Length + ", empty=" + ($v.Length -eq 0))
    }
  } else {
    Write-Output ("NOT FOUND: " + $p)
  }
}
