param([int]$ReceiverPid)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
$window=[Windows.Markup.XamlReader]::Parse(@"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Sway" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ResizeMode="NoResize" ShowActivated="False" ShowInTaskbar="False" Width="152" Height="152" FontFamily="Segoe UI">
<Grid>
  <Border Name="Card" Visibility="Collapsed" Background="#F01E192C" BorderBrush="#66538BAD" BorderThickness="1" CornerRadius="18" Padding="15,12,78,12">
    <StackPanel>
      <TextBlock Name="Stage" Foreground="#CEB5FF" FontSize="11" FontWeight="SemiBold"/>
      <TextBlock Name="Filename" Foreground="#F2F6FF" FontSize="16" FontWeight="SemiBold" TextTrimming="CharacterEllipsis" Margin="0,3"/>
      <TextBlock Name="Detail" Foreground="#CFDAEB" FontSize="12" TextWrapping="Wrap"/>
      <Image Name="Preview" Visibility="Collapsed" Height="66" HorizontalAlignment="Left" Margin="0,6,0,0"/>
      <Button Name="Folder" Visibility="Collapsed" Content="Open folder" HorizontalAlignment="Left" Padding="8,2" Margin="0,6,0,0"/>
    </StackPanel>
  </Border>
  <Viewbox Name="Grip" Width="152" Height="152" HorizontalAlignment="Right" VerticalAlignment="Center" Cursor="Hand" ToolTip="Drag to move"><Canvas Name="Orb" Width="76" Height="76" Background="Transparent">
  </Canvas></Viewbox>
</Grid></Window>
"@)
foreach($id in 'Card','Stage','Filename','Detail','Preview','Folder','Orb','Grip'){Set-Variable $id ($window.FindName($id))}
$data=if($env:FLUX_DATA){$env:FLUX_DATA}else{$PSScriptRoot}
$received=Join-Path $data received
$dll=Join-Path $PSScriptRoot SwayGradient.dll
if(Test-Path $dll){Add-Type -Path $dll}else{
  Add-Type -Path (Join-Path $PSScriptRoot EnergyOrb.cs) -ReferencedAssemblies @('WindowsBase','PresentationCore','PresentationFramework','System.Xaml')
}
$energy=New-Object EnergyOrb
[void]$Orb.Children.Add($energy)
$Folder.Add_Click({Invoke-Item -LiteralPath $received})

$area=[Windows.SystemParameters]::WorkArea
$script:orbX=$area.Right-90
$script:orbY=$area.Bottom-90
$script:dragging=$false
function Anchor {
  if($script:dragging){return}
  $left=[Windows.SystemParameters]::VirtualScreenLeft
  $top=[Windows.SystemParameters]::VirtualScreenTop
  $right=$left+[Windows.SystemParameters]::VirtualScreenWidth
  $bottom=$top+[Windows.SystemParameters]::VirtualScreenHeight
  $extendRight=$orbX-$window.Width+76 -lt $left
  if($extendRight){
    $Grip.HorizontalAlignment='Left'
    $Card.Padding='152,12,15,12'
    $x=$orbX-76
  }else{
    $Grip.HorizontalAlignment='Right'
    $Card.Padding='15,12,152,12'
    $x=$orbX-$window.Width+76
  }
  $window.Left=[Math]::Max($left,[Math]::Min($right-$window.Width,$x))
  $window.Top=[Math]::Max($top,[Math]::Min($bottom-$window.Height,$orbY-$window.Height/2))
}
$Grip.Add_MouseLeftButtonDown({
  $script:dragging=$true
  try {
    $window.DragMove()
    $center=$Grip.TranslatePoint([Windows.Point]::new(76,76),$window)
    $script:orbX=$window.Left+$center.X
    $script:orbY=$window.Top+$center.Y
  }finally{$script:dragging=$false}
  Anchor
})
function Show-State($event){
  $script:mode=$event.state
  $Preview.Visibility=$Folder.Visibility='Collapsed'
  $Preview.Source=$null
  $ratio=if($event.size){$event.bytes/$event.size}else{0}
  $energy.SetState($mode,$ratio,[double]$event.speed)
  if($mode -eq 'idle'){
    $Card.Visibility='Collapsed'; $window.Width=152; $window.Height=152
  }else{
    $Card.Visibility='Visible'; $window.Width=410; $window.Height=152
    $Filename.Text=$event.name
    switch($mode){
      detected {$Stage.Text='FLICK DETECTED';$Filename.Text='Preparing transfer';$Detail.Text='Waiting for the file from your phone'}
      receiving {
        $Stage.Text="RECEIVING  /  $($event.sender)"
        $fraction=if($event.size){$event.bytes/$event.size}else{0}
        $eta=if($event.speed){"  /  $([math]::Ceiling(($event.size-$event.bytes)/$event.speed)) s left"}else{''}
        $Detail.Text=('{0:P0}  /  {1:N1} MB/s{2}' -f $fraction,($event.speed/1000000),$eta)
      }
      completed {
        $Stage.Text='TRANSFER COMPLETE';$Detail.Text='SHA-256 verified';$Folder.Visibility='Visible';$window.Height=152
        if($event.saved -match '\.(png|jpe?g)$' -and [IO.Path]::GetFileName($event.saved) -ceq $event.saved){
          try{
            $file=Join-Path $received $event.saved
            $bitmap=New-Object Windows.Media.Imaging.BitmapImage
            $bitmap.BeginInit();$bitmap.CacheOption='OnLoad';$bitmap.DecodePixelWidth=160
            $bitmap.UriSource=[Uri]::new($file);$bitmap.EndInit();$bitmap.Freeze()
            $Preview.Source=$bitmap;$Preview.Visibility='Visible';$window.Height=202
          }catch{}
        }
      }
      error {$Stage.Text='TRANSFER ERROR';$Detail.Text=$event.message}
    }
  }
  Anchor
}
$statePath=Join-Path $data '.local/overlay.json'
$clock=[Diagnostics.Stopwatch]::StartNew()
$script:mode='idle';$script:nextPoll=0;$script:lastJson='';$script:expiry=0
$timer=New-Object Windows.Threading.DispatcherTimer
$timer.Interval=[TimeSpan]::FromMilliseconds(50)
$timer.Add_Tick({
  $ms=$clock.ElapsedMilliseconds
  if($ms -ge $script:nextPoll){
    $script:nextPoll=$ms+120
    if($ms -ge $script:parentCheck -and !(Get-Process -Id $ReceiverPid -ErrorAction SilentlyContinue)){$window.Close();return}
    if($ms -ge $script:parentCheck){$script:parentCheck=$ms+2500}
    try{$json=[IO.File]::ReadAllText($statePath)
      if($json -ne $script:lastJson){
        $eventData=$json | ConvertFrom-Json
        Show-State $eventData
        $script:lastJson=$json
        $script:expiry=switch($mode){completed {$ms+9000} error {$ms+10000} detected {$ms+30000} default {0}}
      }
    }catch{}
    if($script:expiry -and $ms -gt $script:expiry){Show-State @{state='idle'};$script:expiry=0}
  }
  $energy.Frame()
})
Anchor
$timer.Start()
try{[void]$window.ShowDialog()}finally{$timer.Stop()}
