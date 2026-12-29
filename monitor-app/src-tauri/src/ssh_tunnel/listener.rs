//! Identify the process serving the loopback forward without sending any traffic.
use super::{build_ssh_args, SshTunnelConfig};
use std::ffi::OsString;
use std::path::Path;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, MIB_TCPROW_OWNER_PID, TCP_TABLE_OWNER_PID_LISTENER,
};

pub(super) fn owner(port: u16) -> Result<Option<u32>, ()> {
    // MIB_TCPTABLE_OWNER_PID is a DWORD count followed by DWORD-aligned rows.
    let mut table = vec![0u32; 1024];
    for _ in 0..3 {
        let mut bytes = (table.len() * size_of::<u32>()) as u32;
        // SAFETY: the size matches the writable, DWORD-aligned buffer.
        let status = unsafe {
            GetExtendedTcpTable(
                table.as_mut_ptr().cast(),
                &mut bytes,
                0,
                2, // AF_INET
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            )
        };
        if status == 122 {
            // ERROR_INSUFFICIENT_BUFFER: listeners changed during enumeration
            table.resize((bytes as usize).div_ceil(size_of::<u32>()), 0);
            continue;
        }
        if status != 0 {
            return Err(());
        }
        let n = table[0] as usize;
        if n > (table.len() - 1) * size_of::<u32>() / size_of::<MIB_TCPROW_OWNER_PID>() {
            return Err(());
        }
        // SAFETY: checked row count, all fields are u32 and the allocation lives through iteration.
        let rows = unsafe {
            std::slice::from_raw_parts(table[1..].as_ptr().cast::<MIB_TCPROW_OWNER_PID>(), n)
        };
        let mut pid = None;
        for row in rows {
            if u16::from_be(row.dwLocalPort as u16) == port
                && (row.dwLocalAddr == 0 || row.dwLocalAddr.to_ne_bytes() == [127, 0, 0, 1])
            {
                if pid.is_some() || row.dwOwningPid == 0 {
                    return Err(()); // ambiguous, never claim it as ours
                }
                pid = Some(row.dwOwningPid);
            }
        }
        return Ok(pid);
    }
    Err(())
}

fn matches(exe: &Path, argv: &[OsString], ssh: &str, config: &SshTunnelConfig) -> bool {
    exe.as_os_str().eq_ignore_ascii_case(ssh)
        && argv.get(1..).is_some_and(|args| {
            args.iter()
                .map(|s| s.as_os_str())
                .eq(build_ssh_args(config).iter().map(std::ffi::OsStr::new))
        })
}

// Only inspect the listener. Never log arguments, adopt a handle or terminate a
// process based on its PID. An indistinguishable user-managed tunnel stays external.
pub(super) fn compatible(pid: u32, ssh: &str, config: &SshTunnelConfig) -> bool {
    let mut system = System::new();
    let id = Pid::from_u32(pid);
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[id]),
        ProcessRefreshKind::new()
            .with_exe(UpdateKind::Always)
            .with_cmd(UpdateKind::Always),
    );
    system.process(id).is_some_and(|p| {
        p.exe()
            .is_some_and(|exe| matches(exe, p.cmd(), ssh, config))
            && owner(config.local_port) == Ok(Some(pid))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reuse_requires_the_same_binary_and_the_complete_ssh_configuration() {
        let config = SshTunnelConfig {
            username: "alice".into(),
            host: "example.test".into(),
            identity_file: r"C:\my keys\test".into(),
            ..Default::default()
        };
        let ssh = r"C:\Windows\System32\OpenSSH\ssh.exe";
        let mut args = vec![OsString::from(ssh)];
        args.extend(build_ssh_args(&config).into_iter().map(OsString::from));
        assert!(matches(Path::new(ssh), &args, ssh, &config));
        assert!(!matches(Path::new("other/ssh.exe"), &args, ssh, &config));
        let mut other = config.clone();
        other.remote_port += 1;
        assert!(!matches(Path::new(ssh), &args, ssh, &other));
        other = config.clone();
        other.host = "other.test".into();
        assert!(!matches(Path::new(ssh), &args, ssh, &other));
        args.push("-v".into());
        assert!(!matches(Path::new(ssh), &args, ssh, &config));
        assert!(!matches(Path::new(ssh), &[], ssh, &config));
    }
}
