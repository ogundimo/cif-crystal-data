!include nsDialogs.nsh

!ifndef BUILD_UNINSTALLER
Var DesktopShortcutBox
Var DesktopShortcutChoice

!macro customPageAfterChangeDir
  Page custom DesktopShortcutPage DesktopShortcutLeave

  Function DesktopShortcutPage
    !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose an optional desktop shortcut."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 10u 100% 12u "Create a desktop shortcut for X-ray Suite"
    Pop $DesktopShortcutBox
    ${If} $DesktopShortcutChoice != ${BST_UNCHECKED}
    ${OrIf} $DesktopShortcutChoice == ""
      ${NSD_Check} $DesktopShortcutBox
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function DesktopShortcutLeave
    ${NSD_GetState} $DesktopShortcutBox $DesktopShortcutChoice
  FunctionEnd
!macroend

!macro customInstall
  ${If} $DesktopShortcutChoice != ""
  ${AndIf} $DesktopShortcutChoice == ${BST_UNCHECKED}
    WinShell::UninstShortcut "$newDesktopLink"
    Delete "$newDesktopLink"
  ${EndIf}
!macroend
!endif
