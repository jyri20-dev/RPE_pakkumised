Imports System.Diagnostics
Imports System.IO

Module Program
    Sub Main()
        Dim root As DirectoryInfo = New DirectoryInfo(AppContext.BaseDirectory)
        While root IsNot Nothing AndAlso Not File.Exists(Path.Combine(root.FullName, "server.js"))
            root = root.Parent
        End While
        If root Is Nothing Then Throw New DirectoryNotFoundException("Paki kogu RPE projekt lahti.")
        Dim info As New ProcessStartInfo(If(OperatingSystem.IsWindows(), "node.exe", "node"), "server.js") With {
            .WorkingDirectory = root.FullName, .UseShellExecute = False,
            .RedirectStandardInput = True, .RedirectStandardOutput = True
        }
        For Each k In info.Environment.Keys.ToArray()
            If k.StartsWith("RPE_") OrElse {"PORT_FILE", "UI_CONFIG", "LOG_FILE"}.Contains(k) Then info.Environment.Remove(k)
        Next
        info.Environment("RPE_LOCAL") = "1"
        info.Environment("DATA_DIR") = Path.Combine(root.FullName, ".rpe-local")
        info.Environment("PORT") = "18573"
        info.Environment("RPE_AJASTAJA_MS") = "0"
        Using child As New Process With {.StartInfo = info}
            Try
                child.Start()
                AddHandler child.OutputDataReceived, Sub(sender, e)
                    If e.Data Is Nothing Then Return
                    Console.WriteLine(e.Data)
                    If e.Data.StartsWith("RPE Haldus töötab:") Then
                        Try
                            Process.Start(New ProcessStartInfo("http://127.0.0.1:18573/") With {.UseShellExecute = True})
                        Catch ex As Exception
                            Console.WriteLine(ex.Message)
                        End Try
                    End If
                End Sub
                child.BeginOutputReadLine()
                child.WaitForExit()
                Environment.ExitCode = child.ExitCode
            Catch ex As Exception
                Console.Error.WriteLine("Kontrolli Node.js paigaldust ja pordi 18573 saadavust. " & ex.Message)
                Environment.ExitCode = 1
            End Try
        End Using
    End Sub
End Module
