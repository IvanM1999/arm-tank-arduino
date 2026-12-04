param(
  [ValidateRange(1024, 65535)]
  [int]$Port = 8000,
  [switch]$OpenBrowser
)

$ErrorActionPreference = "Stop"
$root = [System.IO.Path]::GetFullPath($PSScriptRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar) +
  [System.IO.Path]::DirectorySeparatorChar
$prefix = "http://127.0.0.1:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)

$mimeTypes = @{
  ".css" = "text/css; charset=utf-8"
  ".html" = "text/html; charset=utf-8"
  ".htm" = "text/html; charset=utf-8"
  ".ico" = "image/x-icon"
  ".jpeg" = "image/jpeg"
  ".jpg" = "image/jpeg"
  ".js" = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".png" = "image/png"
  ".svg" = "image/svg+xml"
  ".txt" = "text/plain; charset=utf-8"
  ".webp" = "image/webp"
  ".woff2" = "font/woff2"
}

function Send-TextResponse {
  param(
    [System.Net.HttpListenerResponse]$Response,
    [int]$StatusCode,
    [string]$Message,
    [string]$ContentType,
    [string]$Method
  )

  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Message)
  $Response.StatusCode = $StatusCode
  $Response.ContentType = $ContentType
  $Response.ContentLength64 = $bytes.Length
  $Response.Headers["X-Content-Type-Options"] = "nosniff"
  if ($Method -ne "HEAD") {
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
  }
}

try {
  $listener.Start()
} catch {
  Write-Error "Não foi possível iniciar o servidor em $prefix. Verifique se a porta está livre. Detalhe: $($_.Exception.Message)"
  exit 1
}

Write-Host "Blog disponível em $prefix"
Write-Host "Pasta servida: $($root.TrimEnd([System.IO.Path]::DirectorySeparatorChar))"
Write-Host "Pressione Ctrl+C nesta janela para encerrar."

if ($OpenBrowser) {
  Start-Process "$($prefix)index.html"
}

try {
  while ($listener.IsListening) {
    $context = $null
    try {
      $context = $listener.GetContext()
      $request = $context.Request
      $response = $context.Response
      $response.Headers["X-Content-Type-Options"] = "nosniff"
      $response.KeepAlive = $false
      $canServe = $true

      if ($request.HttpMethod -ne "GET" -and $request.HttpMethod -ne "HEAD") {
        $response.Headers["Allow"] = "GET, HEAD"
        Send-TextResponse $response 405 "Method not allowed" "text/plain; charset=utf-8" $request.HttpMethod
        Write-Host "$($request.HttpMethod) $($request.Url.AbsolutePath) -> 405"
        $canServe = $false
      }

      if ($canServe) {
        try {
          $relativePath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath).TrimStart("/")
          if ([string]::IsNullOrWhiteSpace($relativePath)) {
            $relativePath = "index.html"
          }
          $candidate = [System.IO.Path]::GetFullPath(
            [System.IO.Path]::Combine($root, $relativePath.Replace("/", [string][System.IO.Path]::DirectorySeparatorChar))
          )
        } catch {
          $candidate = ""
        }

        if ([string]::IsNullOrEmpty($candidate) -or -not $candidate.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
          Send-TextResponse $response 403 "Forbidden" "text/plain; charset=utf-8" $request.HttpMethod
          Write-Host "$($request.HttpMethod) $($request.Url.AbsolutePath) -> 403"
          $canServe = $false
        } elseif ([System.IO.Directory]::Exists($candidate)) {
          $candidate = [System.IO.Path]::Combine($candidate, "index.html")
        }

        if ($canServe -and [System.IO.File]::Exists($candidate)) {
          $extension = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
          if ($mimeTypes.ContainsKey($extension)) {
            $response.ContentType = $mimeTypes[$extension]
          } else {
            $response.ContentType = "application/octet-stream"
          }
          $response.ContentLength64 = ([System.IO.FileInfo]::new($candidate)).Length
          $fileStream = [System.IO.File]::OpenRead($candidate)
          try {
            if ($request.HttpMethod -ne "HEAD") {
              $fileStream.CopyTo($response.OutputStream)
            }
          } finally {
            $fileStream.Dispose()
          }
          Write-Host "$($request.HttpMethod) $($request.Url.AbsolutePath) -> 200"
        } elseif ($canServe) {
          Send-TextResponse $response 404 "Not found" "text/plain; charset=utf-8" $request.HttpMethod
          Write-Host "$($request.HttpMethod) $($request.Url.AbsolutePath) -> 404"
        }
      }
    } catch {
      if ($context) {
        try {
          if (-not $context.Response.OutputStream.CanWrite) {
            continue
          }
          Send-TextResponse $context.Response 500 "Internal server error" "text/plain; charset=utf-8" $context.Request.HttpMethod
        } catch {
          Write-Warning "Falha ao responder à solicitação: $($_.Exception.Message)"
        }
      } else {
        Write-Warning "Falha ao aceitar solicitação: $($_.Exception.Message)"
      }
    } finally {
      if ($context) {
        $context.Response.Close()
      }
    }
  }
} finally {
  if ($listener.IsListening) {
    $listener.Stop()
  }
  $listener.Close()
  Write-Host "Servidor encerrado."
}
