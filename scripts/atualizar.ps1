# Sistema de Pareceres - Educação Infantil
# © 2026 GustavoHBL. Todos os direitos reservados.
# Desenvolvido por GustavoHBL - https://github.com/GustavoHBL/sistema-pareceres
# Uso, cópia, modificação ou distribuição somente com autorização do autor (veja LICENSE.txt).
# Sistema de Pareceres - verificação e instalação de atualizações
# Chamado pelo "Iniciar Sistema". Nunca impede o sistema de abrir:
# qualquer falha (sem internet, download incompleto...) mantém a versão atual.
param(
  [string]$Dir = (Split-Path -Parent $PSScriptRoot),
  [string]$Repo = "GustavoHBL/sistema-pareceres"
)

$ErrorActionPreference = "Stop"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

function Linha([string]$texto, [string]$cor = "Gray") { Write-Host $texto -ForegroundColor $cor }
function Versao([string]$s) {
  try { return [version](($s.Trim() -replace '^[vV]', '' -split '-')[0]) } catch { return [version]"0.0.0" }
}

$arqVersao = Join-Path $Dir "VERSAO.txt"
$local = "0.0.0"
if (Test-Path $arqVersao) { $local = (Get-Content $arqVersao -Raw).Trim() }

Linha "Verificando se tem atualização..." "Cyan"

# Código HTTP de um erro (403, 404...), ou $null se nem chegou a resposta (sem internet)
function Status($erro) {
  $s = $null
  try { $s = [int]$erro.Exception.InnerException.Response.StatusCode } catch {}
  if (-not $s) { try { $s = [int]$erro.Exception.Response.StatusCode } catch {} }
  return $s
}
# Consulta à API do GitHub. Só é usada como reserva: sem login ela aceita
# apenas 60 consultas por hora por rede (dava erro 403 nas escolas).
function ConsultarApi {
  $req = [Net.HttpWebRequest]::Create("https://api.github.com/repos/$Repo/releases/latest")
  $req.UserAgent = "SistemaPareceres"
  $req.Accept = "application/vnd.github+json"
  $req.Timeout = 5000
  $req.ReadWriteTimeout = 5000
  $resp = $req.GetResponse()
  $leitor = New-Object IO.StreamReader($resp.GetResponseStream())
  $json = $leitor.ReadToEnd()
  $resp.Close()
  return ($json | ConvertFrom-Json)
}

# 1) Descobre a última versão publicada (espera no máximo ~5 segundos)
#    Pela página da Release: github.com/.../releases/latest redireciona para
#    .../releases/tag/v1.2.3. Essa página não tem o limite de 60 por hora da API.
$base = "https://github.com/$Repo/releases"
$remota = $null
$urlZip = $null
$tamanho = 0
$status = $null
$semRelease = $false
try {
  $req = [Net.HttpWebRequest]::Create("$base/latest")
  $req.UserAgent = "SistemaPareceres"
  $req.AllowAutoRedirect = $false
  $req.Timeout = 5000
  $req.ReadWriteTimeout = 5000
  $destino = $null
  try {
    $resp = $req.GetResponse()
    $destino = $resp.Headers["Location"]
    $resp.Close()
  } catch {
    # algumas versões do Windows tratam o redirecionamento como erro: lê o destino mesmo assim
    $ex = $_.Exception
    if ($ex.InnerException -and $ex.InnerException.Response) { $ex = $ex.InnerException }
    if ($ex.Response) { $destino = $ex.Response.Headers["Location"] }
    if (-not $destino) { throw }
  }
  if ($destino -match '/releases/tag/([^/?#]+)') {
    $tag = [Uri]::UnescapeDataString($matches[1])
    $remota = ($tag -replace '^[vV]', '').Trim()
    $urlZip = "$base/download/$tag/SistemaPareceres-$tag.zip"
  } else {
    $semRelease = $true
  }
} catch {
  $status = Status $_
  # O GitHub respondeu, mas com erro: tenta a API como reserva
  if ($status) {
    try {
      $rel = ConsultarApi
      $remota = ($rel.tag_name -replace '^[vV]', '').Trim()
      $asset = $rel.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1
      if ($asset) { $urlZip = $asset.browser_download_url; $tamanho = [long]$asset.size }
      $status = $null
    } catch {
      $s2 = Status $_
      if ($s2 -eq 404) { $semRelease = $true; $status = $null } elseif ($s2) { $status = $s2 }
    }
  }
}

if ($semRelease) {
  Linha "Nenhuma versão publicada ainda. Abrindo a versão instalada ($local)." "Yellow"
  exit 0
}
if (-not $remota) {
  if ($status) {
    Linha "Não foi possível verificar agora (código $status). Abrindo a versão instalada ($local)." "Yellow"
  } else {
    Linha "Sem conexão com a internet. Abrindo a versão instalada ($local)." "Yellow"
  }
  exit 0
}

if ((Versao $remota) -le (Versao $local)) {
  Linha "Última versão já instalada ($local)." "Green"
  exit 0
}

if (-not $urlZip) {
  Linha "A versão $remota ainda não tem pacote para instalar. Abrindo a versão instalada ($local)." "Yellow"
  exit 0
}

# 2) Baixa e instala, mostrando o progresso
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("SistemaPareceres_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null
$zip = Join-Path $tmp "pacote.zip"
$script:ultimo = -1
function Progresso([int]$p) {
  if ($p -eq $script:ultimo) { return }
  $script:ultimo = $p
  Write-Host -NoNewline ("`rInstalando nova versão ($remota)... {0,3}%   " -f $p) -ForegroundColor Cyan
}

try {
  Progresso 0
  # 2a) download: 0% a 80%
  $abrir = {
    param($url)
    $r = [Net.HttpWebRequest]::Create($url)
    $r.UserAgent = "SistemaPareceres"
    $r.Timeout = 30000
    $r.ReadWriteTimeout = 60000
    return $r.GetResponse()
  }
  try {
    $res = & $abrir $urlZip
  } catch {
    # o pacote da Release tem outro nome: procura o .zip pela API
    if ((Status $_) -ne 404) { throw }
    $rel = ConsultarApi
    $asset = $rel.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1
    if (-not $asset) { throw "a versão $remota não tem pacote .zip" }
    $tamanho = [long]$asset.size
    $res = & $abrir $asset.browser_download_url
  }
  if ($res.ContentLength -gt 0) { $tamanho = [long]$res.ContentLength }
  $total = [double]$tamanho
  if ($total -le 0) { $total = 13000000 }
  $entrada = $res.GetResponseStream()
  $saida = [IO.File]::Create($zip)
  $buf = New-Object byte[] 65536
  $lido = 0
  try {
    while (($n = $entrada.Read($buf, 0, $buf.Length)) -gt 0) {
      $saida.Write($buf, 0, $n)
      $lido += $n
      Progresso ([math]::Min(80, [math]::Floor($lido * 80 / $total)))
    }
  } finally { $saida.Close(); $entrada.Close(); $res.Close() }
  if ($tamanho -gt 0 -and (Get-Item $zip).Length -ne $tamanho) { throw "download incompleto" }

  # 2b) abre o pacote numa pasta temporária: 80% a 85%
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $ext = Join-Path $tmp "x"
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $ext)
  $raiz = $ext
  if (-not (Test-Path (Join-Path $raiz "pb_public"))) {
    $sub = @(Get-ChildItem $ext -Directory)
    if ($sub.Count -eq 1) { $raiz = $sub[0].FullName }
  }
  if (-not (Test-Path (Join-Path $raiz "pb_public"))) { throw "pacote inválido" }
  Progresso 85

  # 2c) para o sistema, se estiver aberto, e faz backup dos dados: 85% a 90%
  $exeAtual = Join-Path $Dir "pocketbase.exe"
  $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ProcessName -in @("pocketbase", "pocketbase.exe") -or ($_.Path -and $_.Path -eq $exeAtual)
  })
  if ($procs.Count) {
    $procs | Stop-Process -Force -ErrorAction SilentlyContinue
    $procs | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
  }
  $dados = Join-Path $Dir "pb_data"
  if (Test-Path $dados) {
    $bk = Join-Path $Dir ("backups\antes-atualizacao_" + (Get-Date -Format "yyyy-MM-dd_HH-mm") + "_v" + $local)
    New-Item -ItemType Directory -Force -Path $bk | Out-Null
    Copy-Item $dados -Destination $bk -Recurse -Force
  }
  Progresso 90

  # 2d) guarda uma cópia do programa atual para poder desfazer se algo falhar
  $foraDoPrograma = '^(pb_data|backups)([\\/]|$)'
  $relDe = { param($base, $item) $item.FullName.Substring($base.Length).TrimStart('\', '/') }
  $anterior = Join-Path $tmp "anterior"
  $atuais = @(Get-ChildItem $Dir -Recurse -File | Where-Object { (& $relDe $Dir $_) -notmatch $foraDoPrograma })
  foreach ($f in $atuais) {
    $d = Join-Path $anterior (& $relDe $Dir $f)
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $d) | Out-Null
    Copy-Item $f.FullName -Destination $d -Force
  }

  # 2e) copia os arquivos novos (nunca mexe em pb_data nem em backups): 90% a 100%
  $arquivos = @(Get-ChildItem $raiz -Recurse -File | Where-Object { (& $relDe $raiz $_) -notmatch $foraDoPrograma })
  $i = 0
  try {
    foreach ($f in $arquivos) {
      $destino = Join-Path $Dir (& $relDe $raiz $f)
      $pasta = Split-Path -Parent $destino
      if (-not (Test-Path $pasta)) { New-Item -ItemType Directory -Force -Path $pasta | Out-Null }
      Copy-Item $f.FullName -Destination $destino -Force
      $i++
      Progresso (90 + [math]::Floor($i * 10 / [math]::Max(1, $arquivos.Count)))
    }
  } catch {
    $erroCopia = $_.Exception.Message
    # desfaz: devolve os arquivos do programa como estavam antes
    foreach ($f in @(Get-ChildItem $anterior -Recurse -File)) {
      try { Copy-Item $f.FullName -Destination (Join-Path $Dir (& $relDe $anterior $f)) -Force } catch {}
    }
    throw ("um arquivo estava em uso e não pôde ser trocado; nada foi alterado - " + $erroCopia)
  }
  Set-Content -Path $arqVersao -Value $remota -Encoding ASCII
  Progresso 100
  Write-Host ""
  Linha "Instalação concluída! Versão $remota." "Green"
} catch {
  Write-Host ""
  Linha ("Não foi possível atualizar agora (" + $_.Exception.Message + ").") "Yellow"
  Linha "Abrindo a versão instalada ($local)." "Yellow"
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
exit 0
