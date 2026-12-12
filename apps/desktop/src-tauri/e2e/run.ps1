# Проверка клиента в настоящем WebView2: собранный exe открывает тестовую
# страницу (app/) как веб-клиент своего инстанса, страница проходит шаги
# (app/test.js) и присылает итог серверу (server.py).
#
#   pwsh run.ps1 -Exe <путь к arachnid-client.exe>
#
# Нужны Python 3 и localforage в e2e/node_modules:
#   npm install --no-save --prefix apps/desktop/src-tauri/e2e localforage@1.10.0
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$TimeoutSeconds = 300
)

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$work = Join-Path ([System.IO.Path]::GetTempPath()) "arachnid-e2e"
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
$logs = Join-Path $here "logs"
if (Test-Path $logs) { Remove-Item -Recurse -Force $logs }
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$data = Join-Path $work "data"
$out = Join-Path $work "out"
New-Item -ItemType Directory -Force -Path $data, $out | Out-Null

# свой каталог данных: чистый профиль WebView2 и адрес тестового инстанса
Set-Content -Encoding utf8 -Path (Join-Path $data "config.toml") -Value @"
[instance]
app_url = "http://127.0.0.1:8765/app/"
"@

# плагин-папка для проверки API плагинов: выключен, пока его не включит test.js
Copy-Item -Recurse -Path (Join-Path $here "plugins") -Destination (Join-Path $data "plugins")

# Windows-артефакт содержит portable EXE и именно ту папку темы, с которой
# собран тестовый билд. Не подменяем её копией из исходников репозитория.
$exePath = (Resolve-Path -LiteralPath $Exe).Path
$artifactTheme = Join-Path (Split-Path -Parent $exePath) "themes\arachnid"
$artifactCss = Join-Path $artifactTheme "theme.css"
if (-not (Test-Path -LiteralPath (Join-Path $artifactTheme "theme.toml")) -or
    -not (Test-Path -LiteralPath $artifactCss)) {
  throw "В артефакте рядом с ArachnidClient.exe отсутствует themes/arachnid/theme.toml или theme.css"
}

$themes = Join-Path $data "themes"
$installedTheme = Join-Path $themes "arachnid"
New-Item -ItemType Directory -Force -Path $themes | Out-Null
Copy-Item -Recurse -Force -LiteralPath $artifactTheme -Destination $themes
$installedCss = Join-Path $installedTheme "theme.css"

function Get-ThemeTreeHash([string]$Path) {
  $root = (Resolve-Path -LiteralPath $Path).Path.TrimEnd([System.IO.Path]::DirectorySeparatorChar)
  $entries = @(
    Get-ChildItem -LiteralPath $root -File -Recurse |
      Sort-Object FullName |
      ForEach-Object {
        $relative = [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/')
        $fileHash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        "$relative`n$fileHash"
      }
  )
  $bytes = [System.Text.Encoding]::UTF8.GetBytes(($entries -join "`n"))
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { [Convert]::ToHexString($sha.ComputeHash($bytes)).ToLowerInvariant() }
  finally { $sha.Dispose() }
}

$artifactCssHash = (Get-FileHash -LiteralPath $artifactCss -Algorithm SHA256).Hash.ToLowerInvariant()
$installedCssHash = (Get-FileHash -LiteralPath $installedCss -Algorithm SHA256).Hash.ToLowerInvariant()
$artifactThemeHash = Get-ThemeTreeHash $artifactTheme
$installedThemeHash = Get-ThemeTreeHash $installedTheme

$provenance = [ordered]@{
  executable = $exePath
  artifactTheme = $artifactTheme
  installedTheme = $installedTheme
  dataDirectory = $data
  logDirectory = $out
  artifactLogDirectory = $logs
  artifactCssSha256 = $artifactCssHash
  installedCssSha256 = $installedCssHash
  artifactThemeTreeSha256 = $artifactThemeHash
  installedThemeTreeSha256 = $installedThemeHash
}
$provenancePath = Join-Path $out "theme-provenance.json"
$provenance | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 -Path $provenancePath
Copy-Item -Force -LiteralPath $provenancePath -Destination $logs
Write-Host "E2E data directory: $data"
Write-Host "E2E logs directory: $out"
Write-Host "Theme artifact directory: $artifactTheme"
Write-Host "Theme installed directory: $installedTheme"
Write-Host "arachnid theme.css SHA-256 (artifact):  $artifactCssHash"
Write-Host "arachnid theme.css SHA-256 (installed): $installedCssHash"
Write-Host "arachnid theme tree SHA-256 (artifact):  $artifactThemeHash"
Write-Host "arachnid theme tree SHA-256 (installed): $installedThemeHash"
if ($artifactCssHash -ne $installedCssHash -or $artifactThemeHash -ne $installedThemeHash) {
  throw "Хеши темы не совпадают: CSS artifact=$artifactCssHash installed=$installedCssHash; tree artifact=$artifactThemeHash installed=$installedThemeHash; data=$data; logs=$out; uploaded logs=$logs"
}

$serverScript = Join-Path $here "server.py"
$serverArguments = @($serverScript, $out, $installedCss) | ForEach-Object { '"' + $_ + '"' }
$server = Start-Process -PassThru -NoNewWindow -FilePath python `
  -ArgumentList $serverArguments `
  -RedirectStandardOutput (Join-Path $work "server.out.txt") `
  -RedirectStandardError (Join-Path $work "server.err.txt")
Start-Sleep -Seconds 2

$env:ARACHNID_CLIENT_DIR = $data
$env:RUST_LOG = "info"
$client = Start-Process -PassThru -FilePath $exePath

$result = Join-Path $out "result.json"
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
while (-not (Test-Path $result) -and (Get-Date) -lt $deadline -and -not $client.HasExited) {
  Start-Sleep -Seconds 1
}
$exited = $client.HasExited

Stop-Process -Id $client.Id -Force -ErrorAction SilentlyContinue
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

# Итог и журналы ещё и аннотациями GitHub: их видно в сводке запуска и через
# API, без скачивания журнала задания.
function Annotate([string]$Level, [string]$Title, [string[]]$Lines) {
  if (-not $env:GITHUB_ACTIONS) { return }
  $text = ($Lines -join "`n")
  if ($text.Length -gt 30000) { $text = $text.Substring($text.Length - 30000) }
  $text = $text.Replace("%", "%25").Replace("`r", "%0D").Replace("`n", "%0A")
  $Title = $Title.Replace("%", "%25").Replace(":", "%3A").Replace(",", "%2C")
  Write-Host "::$Level title=$Title::$text"
}
$serverLog = @()
if (Test-Path (Join-Path $out "server.log")) { $serverLog += Get-Content (Join-Path $out "server.log") }
if (Test-Path (Join-Path $work "server.err.txt")) { $serverLog += Get-Content (Join-Path $work "server.err.txt") }
if ($serverLog.Count -eq 0) { $serverLog = @("(сервер ничего не записал)") }
$clientLog = @(Get-ChildItem -Path (Join-Path $data "logs") -File -ErrorAction SilentlyContinue |
  ForEach-Object { Get-Content $_.FullName })
Annotate "notice" "e2e: страница" $serverLog
Annotate "notice" "e2e: журнал клиента" ($clientLog | Select-Object -Last 80)

Write-Host "──────── server.log ────────"
if (Test-Path (Join-Path $out "server.log")) { Get-Content (Join-Path $out "server.log") }
Write-Host "──────── журнал клиента ────────"
Get-ChildItem -Path (Join-Path $data "logs") -File -ErrorAction SilentlyContinue |
  ForEach-Object { Get-Content $_.FullName }

# журналы — для артефакта проверки
$logs = Join-Path $here "logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
Copy-Item -Recurse -Force -Path (Join-Path $out "*") -Destination $logs -ErrorAction SilentlyContinue
Copy-Item -Recurse -Force -Path (Join-Path $data "logs") -Destination $logs -ErrorAction SilentlyContinue

if (-not (Test-Path $result)) {
  $reason = if ($exited) { "клиент завершился (код $($client.ExitCode)), не дождавшись итога" } else { "итога нет за $TimeoutSeconds с" }
  Annotate "error" "e2e: $reason" @("см. аннотации со страницей и журналом клиента")
  Write-Error $reason
}

$checks = (Get-Content -Raw $result | ConvertFrom-Json).results
$mediaProfile = $checks | Where-Object {
  $_.name -eq "профиль WebView2 при воспроизведении и показе медиаплашки: кадры, замены текста и placeBar"
} | Select-Object -Last 1
if ($null -ne $mediaProfile) {
  $profileJson = $mediaProfile.details | ConvertTo-Json -Compress -Depth 5
  Annotate "notice" "e2e: профиль медиаплашки" @($profileJson)
}
$failed = @($checks | Where-Object { -not $_.ok })
Write-Host "──────── итог ────────"
foreach ($check in $checks) {
  $mark = if ($check.ok) { "OK  " } else { "FAIL" }
  Write-Host "$mark [шаг $($check.step)] $($check.name)"
}
# аннотация обрезается: сначала проваленные проверки и замеры
$ordered = @($failed) + @($checks | Where-Object { $_.ok -and $_.measured }) + @($checks | Where-Object { $_.ok -and -not $_.measured })
$summary = foreach ($check in $ordered) {
  $mark = if ($check.ok) { "OK  " } else { "FAIL" }
  # подробности — у проваленных проверок и у замеров
  $details = if (($check.ok -and -not $check.measured) -or $null -eq $check.details) { "" } else { " — " + ($check.details | ConvertTo-Json -Compress -Depth 9) }
  "$mark [шаг $($check.step)] $($check.name)$details"
}
if ($failed.Count -gt 0) {
  foreach ($check in $failed) {
    $detail = $check.details
    if ($null -ne $detail -and $null -ne $detail.target) {
      $states = @($detail.before, $detail.targetOpen, $detail.siblingOpen, $detail.afterSiblingClose)
      $compact = [ordered]@{
        target = $detail.target
        sibling = $detail.sibling
        opened = @($detail.targetOpenedFirst, $detail.siblingOpened, $detail.siblingClosed)
        stable = @($detail.stableAfterOpen, $detail.stableAfterSiblingOpen, $detail.stableAfterSiblingClose)
        visible = @($detail.visibleBefore, $detail.visibleWhileTargetOpen, $detail.visibleWhileSiblingOpen, $detail.visibleAfterSiblingClose)
        trigger = @($states | ForEach-Object { if ($_) { @{ top = $_.trigger.top; height = $_.trigger.height; radius = $_.trigger.borderRadius } } else { $null } })
        clipping = @($states | ForEach-Object { if ($_) { @{ fullyInside = $_.clipping.fullyInsideClips; unobscured = $_.clipping.unobscured; clippedPixels = $_.clipping.clippedPixels; blockers = $_.clipping.blockingSamples } } else { $null } })
        groupZIndex = @($states | ForEach-Object { if ($_) { $_.group.zIndex } else { $null } })
        scroll = @($detail.scrollBefore, $detail.scrollWhileSiblingOpen, $detail.scrollAfter)
      }
      $failureDetails = $compact | ConvertTo-Json -Compress -Depth 8
    } elseif ($null -ne $detail) {
      $failureDetails = $detail | ConvertTo-Json -Compress -Depth 8
      if ($failureDetails.Length -gt 3000) { $failureDetails = $failureDetails.Substring(0, 3000) }
    } else {
      $failureDetails = "подробностей нет"
    }
    Annotate "error" "e2e: $($check.name)" @($failureDetails)
  }
  Annotate "error" "e2e: не прошло $($failed.Count) из $($checks.Count)" @("См. отдельные аннотации с метриками; полный результат и theme-provenance.json лежат в e2e-logs.")
  Write-Error "не прошло проверок: $($failed.Count) из $($checks.Count)"
}
Annotate "notice" "e2e: все проверки прошли ($($checks.Count))" $summary
Write-Host "все проверки прошли: $($checks.Count)"
