use tokio::process::{Child, Command};

#[cfg(windows)]
fn attach(child: &Child) -> Result<(), String> {
    use std::{
        os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
        sync::OnceLock,
    };
    use windows::{
        core::PCWSTR,
        Win32::{Foundation::HANDLE, System::JobObjects::*},
    };
    static JOB: OnceLock<Result<OwnedHandle, String>> = OnceLock::new();
    let job = JOB
        .get_or_init(|| {
            // SAFETY: a new unnamed, non-inheritable handle is immediately owned and closed on failure.
            unsafe {
                let raw = CreateJobObjectW(None, PCWSTR::null())
                    .map_err(|_| "Não foi possível criar a supervisão de processos.")?;
                let owned = OwnedHandle::from_raw_handle(raw.0);
                let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                    // Programas que o chat abre continuam vivos quando o IAMaster fecha.
                    | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
                SetInformationJobObject(
                    raw,
                    JobObjectExtendedLimitInformation,
                    (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                    std::mem::size_of_val(&info) as u32,
                )
                .map_err(|_| "Não foi possível configurar a supervisão de processos.")?;
                Ok(owned)
            }
        })
        .as_ref()
        .map_err(Clone::clone)?;
    let process = child
        .raw_handle()
        .ok_or("Processo do cliente já encerrado.")?;
    // SAFETY: both borrowed process and job handles remain valid for this call.
    unsafe { AssignProcessToJobObject(HANDLE(job.as_raw_handle()), HANDLE(process)) }
        .map_err(|_| "Não foi possível supervisionar o cliente oficial; início bloqueado.".into())
}

/// Cancelamento: encerra o processo e tudo que ele ainda mantém em execução.
pub fn kill_tree(pid: u32) {
    let mut command = std::process::Command::new("taskkill");
    command.args(["/T", "/F", "/PID", &pid.to_string()]).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x08000000);
    let _ = command.status();
}

pub fn spawn(mut command: Command) -> Result<Child, String> {
    let mut child = command
        .spawn()
        .map_err(|_| "Não foi possível iniciar o cliente oficial.")?;
    #[cfg(windows)]
    if let Err(error) = attach(&child) {
        let _ = child.start_kill();
        return Err(error);
    }
    Ok(child)
}
