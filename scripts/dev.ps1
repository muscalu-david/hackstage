# Pornește backend-ul (:8000) într-o fereastră nouă și frontend-ul (:5173) în fereastra asta.
# Rulează din rădăcina repo-ului: .\scripts\dev.ps1
$root = Split-Path -Parent $PSScriptRoot
$shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) { 'pwsh' } else { 'powershell' }
$backendCmd = if (Get-Command uv -ErrorAction SilentlyContinue) {
    'uv run uvicorn droploop.api.main:app --reload --port 8000'
} else {
    'py -3.13 -m uvicorn droploop.api.main:app --reload --port 8000'
}

Start-Process $shell -WorkingDirectory "$root\backend" -ArgumentList @('-NoExit', '-Command', $backendCmd)

npm --prefix "$root\frontend" run dev
