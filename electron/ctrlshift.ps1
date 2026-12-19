# Watches for a lone tap of Ctrl+Shift (both down, then both up, with no other key in between) and prints "tap".
# It only reads whether the modifier keys are down and whether ANY other key is down; it never records which keys.
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class PlaneKeys { [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey); }
"@
$skip = @(0x10, 0x11, 0x12, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5)   # shift, ctrl, alt and their left/right forms
$down = $false; $other = $false; $t0 = 0
while ($true) {
  $ctrl = ([PlaneKeys]::GetAsyncKeyState(0x11) -band 0x8000) -ne 0
  $shift = ([PlaneKeys]::GetAsyncKeyState(0x10) -band 0x8000) -ne 0
  if ($ctrl -and $shift) {
    if (-not $down) { $down = $true; $other = $false; $t0 = [Environment]::TickCount }
    if (-not $other) { for ($k = 0x08; $k -le 0xFE; $k++) { if ($skip -contains $k) { continue }; if (([PlaneKeys]::GetAsyncKeyState($k) -band 0x8000) -ne 0) { $other = $true; break } } }
  } elseif ($down) {
    $down = $false
    if (-not $other -and ([Environment]::TickCount - $t0) -lt 700) { [Console]::Out.WriteLine("tap"); [Console]::Out.Flush() }
  }
  Start-Sleep -Milliseconds 20
}
