# DSH screenshot helper: grab a screen region (or the whole virtual desktop)
# and save it as a PNG. The last stdout line is a compact JSON result:
#   {"ok":true,"path":"...","width":1280,"height":720}
#   {"ok":false,"cancelled":true}
param(
  [ValidateSet('region', 'full', 'window')][string]$Mode = 'region',
  [string]$Out
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace DshShot -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'

# A Form subclass: DoubleBuffered is protected on Control, so the overlay has to
# ask for double buffering from inside the type instead of from the script.
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System.Windows.Forms;

public class DshOverlayForm : Form
{
    public DshOverlayForm()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint, true);
    }
}
'@
[DshShot.Native]::SetProcessDPIAware() | Out-Null
[System.Windows.Forms.Application]::EnableVisualStyles()

function Emit([bool]$ok, [bool]$cancelled, [int]$width, [int]$height) {
  $payload = [ordered]@{ ok = $ok; cancelled = $cancelled; width = $width; height = $height }
  if ($ok) { $payload.path = $Out }
  [Console]::Out.WriteLine(([pscustomobject]$payload | ConvertTo-Json -Compress))
}

if ([string]::IsNullOrWhiteSpace($Out)) {
  [Console]::Out.WriteLine('{"ok":false,"cancelled":false,"error":"missing -Out"}')
  exit 1
}

try {
  $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  if ($bounds.Width -le 0 -or $bounds.Height -le 0) { throw 'no screen bounds reported' }

  $full = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($full)
  $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $full.Size)
  $graphics.Dispose()

  if ($Mode -ne 'region') {
    $full.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
    $full.Dispose()
    Emit $true $false $bounds.Width $bounds.Height
    exit 0
  }

  $script:origin = $null
  $script:current = $null
  $script:accepted = $false
  $script:cancelled = $false

  $form = New-Object DshOverlayForm
  $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
  $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
  $form.Bounds = New-Object System.Drawing.Rectangle($bounds.Left, $bounds.Top, $bounds.Width, $bounds.Height)
  $form.TopMost = $true
  $form.ShowInTaskbar = $false
  $form.BackColor = [System.Drawing.Color]::Black
  $form.Opacity = 0.3
  $form.Cursor = [System.Windows.Forms.Cursors]::Cross
  $form.KeyPreview = $true

  $form.add_MouseDown({
      param($sender, $event)
      if ($event.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        $script:origin = $event.Location
        $script:current = $event.Location
        $sender.Invalidate()
      }
    })

  $form.add_MouseMove({
      param($sender, $event)
      if ($null -ne $script:origin) {
        $script:current = $event.Location
        $sender.Invalidate()
      }
    })

  $form.add_MouseUp({
      param($sender, $event)
      if ($event.Button -eq [System.Windows.Forms.MouseButtons]::Left -and $null -ne $script:origin) {
        $script:current = $event.Location
        $script:accepted = $true
        $sender.Close()
      }
    })

  $form.add_KeyDown({
      param($sender, $event)
      if ($event.KeyCode -eq [System.Windows.Forms.Keys]::Escape) {
        $script:cancelled = $true
        $sender.Close()
      }
    })

  $form.add_Paint({
      param($sender, $event)
      if ($null -eq $script:origin -or $null -eq $script:current) { return }
      $rect = New-Object System.Drawing.Rectangle(
        [Math]::Min($script:origin.X, $script:current.X),
        [Math]::Min($script:origin.Y, $script:current.Y),
        [Math]::Abs($script:origin.X - $script:current.X),
        [Math]::Abs($script:origin.Y - $script:current.Y))
      if ($rect.Width -le 0 -or $rect.Height -le 0) { return }
      $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 90, 150, 255)), 2
      $event.Graphics.DrawRectangle($pen, $rect)
      $pen.Dispose()
      $font = New-Object System.Drawing.Font 'Segoe UI', 10
      $label = '{0} x {1}' -f $rect.Width, $rect.Height
      $labelY = if ($rect.Y -ge 26) { $rect.Y - 24 } else { $rect.Y + 6 }
      $event.Graphics.DrawString($label, $font, [System.Drawing.Brushes]::White, ($rect.X + 4), $labelY)
      $font.Dispose()
    })

  [void]$form.ShowDialog()
  $form.Dispose()

  if (-not $script:accepted) {
    $full.Dispose()
    Emit $false $true 0 0
    exit 3
  }

  $x = [Math]::Min($script:origin.X, $script:current.X)
  $y = [Math]::Min($script:origin.Y, $script:current.Y)
  $w = [Math]::Abs($script:origin.X - $script:current.X)
  $h = [Math]::Abs($script:origin.Y - $script:current.Y)

  if ($w -lt 2 -or $h -lt 2) {
    $full.Dispose()
    Emit $false $true 0 0
    exit 3
  }

  $crop = $full.Clone((New-Object System.Drawing.Rectangle($x, $y, $w, $h)), $full.PixelFormat)
  $crop.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
  $crop.Dispose()
  $full.Dispose()

  Emit $true $false $w $h
  exit 0
}
catch {
  [Console]::Out.WriteLine(([pscustomobject]@{ ok = $false; cancelled = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress))
  exit 1
}
