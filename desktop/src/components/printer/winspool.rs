//! Raw printing through the Windows spooler: OpenPrinterW → StartDocPrinterW (datatype "RAW") →
//! WritePrinter. This is the one place in the app that needs `unsafe` (the spooler is a C API); each
//! call is wrapped, checked, and the handle is always closed.
#![allow(unsafe_code)]

use windows::{
    Win32::Graphics::Printing::{
        ClosePrinter, DOC_INFO_1W, EndDocPrinter, EndPagePrinter, OpenPrinterW, PRINTER_HANDLE,
        StartDocPrinterW, StartPagePrinter, WritePrinter,
    },
    core::{PCWSTR, PWSTR},
};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Sends `bytes` to the named Windows printer untouched, so the ESC/POS commands reach the head.
pub(super) fn send_raw(printer: &str, bytes: &[u8]) -> Result<(), String> {
    let name = wide(printer);
    let mut doc_name = wide("Charles POS receipt");
    let mut datatype = wide("RAW");
    let len = u32::try_from(bytes.len()).map_err(|_| "receipt too large".to_owned())?;
    // SAFETY: every pointer passed below points into a Vec or a stack value that outlives the
    // call; the wide strings are NUL-terminated; the handle is closed on every path after a
    // successful open.
    unsafe {
        let mut handle = PRINTER_HANDLE::default();
        OpenPrinterW(PCWSTR(name.as_ptr()), &mut handle, None)
            .map_err(|e| format!("cannot open printer {printer}: {e}"))?;
        let info = DOC_INFO_1W {
            pDocName: PWSTR(doc_name.as_mut_ptr()),
            pOutputFile: PWSTR::null(),
            pDatatype: PWSTR(datatype.as_mut_ptr()),
        };
        let result = (|| {
            if StartDocPrinterW(handle, 1, &info) == 0 {
                return Err("the spooler refused the document".to_owned());
            }
            let written = (|| {
                if !StartPagePrinter(handle).as_bool() {
                    return Err("the spooler refused the page".to_owned());
                }
                let mut done = 0u32;
                let ok = WritePrinter(handle, bytes.as_ptr().cast(), len, &mut done).as_bool();
                let _ = EndPagePrinter(handle);
                if ok && done == len {
                    Ok(())
                } else {
                    Err(format!("wrote {done} of {len} bytes"))
                }
            })();
            let _ = EndDocPrinter(handle);
            written
        })();
        let _ = ClosePrinter(handle);
        result
    }
}
