use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicUsize, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

static NEXT_ID: AtomicUsize = AtomicUsize::new(0);

pub struct TestVault(pub PathBuf);
impl TestVault {
    pub fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "threadmark-cli-vault-{}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        threadmark_core::Vault::init(&path).unwrap();
        Self(path)
    }
}
impl Drop for TestVault {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
