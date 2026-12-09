$ErrorActionPreference = 'Stop'
$taskSecret = Read-Host 'Stripe-Testschlüssel einfügen (Eingabe bleibt unsichtbar)' -AsSecureString
$taskPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskSecret)
try { $env:STRIPE_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPointer) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPointer) }
try { & node $env:RELUVO_BILLING_SCRIPT; exit $LASTEXITCODE }
finally { Remove-Item Env:STRIPE_API_KEY -ErrorAction SilentlyContinue; $taskSecret.Dispose() }
