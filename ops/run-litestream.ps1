# Runs Litestream with the bucket keys from a key file (U16, KTD13). Litestream can't read a key
# file itself, and keys put in the service settings could be read by any Windows user, so this
# script reads the file and hands its lines to Litestream as environment variables.
#
#   run-litestream.ps1 -EnvFile C:\JeyosData\backup.env replicate -config <folder>\litestream.yml
#
# Everything after -EnvFile goes to Litestream as it is. See ops/BACKUP-RESTORE.md.
param(
  [Parameter(Mandatory = $true)][string]$EnvFile,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$LitestreamArgs
)
$ErrorActionPreference = "Stop"

# Each line is NAME=value. Blank lines and lines starting with # are skipped
foreach ($line in Get-Content -LiteralPath $EnvFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
    [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process")
  }
}

& "$PSScriptRoot\litestream.exe" @LitestreamArgs
exit $LASTEXITCODE
