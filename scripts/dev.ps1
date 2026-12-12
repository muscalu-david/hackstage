# Pornește backend-ul (:8000) într-o fereastră nouă și frontend-ul (:5173) în fereastra asta.
# Rulează din rădăcina repo-ului: .\scripts\dev.ps1
$root = Split-Path -Parent $PSScriptRoot

Start-Process pwsh -WorkingDirectory "$root\backend" -ArgumentList @(
    '-NoExit', '-Command',
    'py -3.13 -m uvicorn droploop.api.main:app --reload --port 8000'
)

npm --prefix "$root\frontend" run dev
