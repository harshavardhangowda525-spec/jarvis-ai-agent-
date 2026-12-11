# Interactive setup. Never pass client credentials as command-line arguments.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
git check-ignore -q -- .env.local
if ($LASTEXITCODE -ne 0) { throw '.env.local must be untracked and ignored.' }
$path = Join-Path (Get-Location) '.env.local'
if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Use the existing Jarvis checkout with .env.local.' }
if ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Expected a regular environment file.' }
function Read-JarvisSetting([string]$prompt) {
    $secure = Read-Host -Prompt $prompt -AsSecureString
    try {
        $value = [System.Net.NetworkCredential]::new('', $secure).Password.Trim()
        if ($value -notmatch '^[a-zA-Z0-9_-]{16,128}$') { throw 'Unexpected credential format.' }
        return $value
    } finally { $secure.Dispose() }
}
$contents = [IO.File]::ReadAllText($path)
$entries = [ordered]@{
    SPOTIFY_CLIENT_ID = Read-JarvisSetting 'Spotify client ID'
    SPOTIFY_CLIENT_SECRET = Read-JarvisSetting 'Spotify client secret'
    SPOTIFY_REDIRECT_URI = 'http://127.0.0.1:3000/api/auth/spotify/callback'
}
foreach ($name in $entries.Keys) {
    $pattern = '(?m)^[ \t]*(?:export[ \t]+)?' + $name + '[ \t]*=[^\r\n]*'
    $line = $name + '=' + $entries[$name]
    if ($contents -match $pattern) { $contents = [regex]::Replace($contents,$pattern,$line) }
    else { $contents += [Environment]::NewLine + $line }
}
[IO.File]::WriteAllText($path,$contents,[Text.UTF8Encoding]::new($false))
Remove-Variable entries,contents,line
Write-Host 'Spotify settings saved in the ignored local environment. Restart Jarvis.'
