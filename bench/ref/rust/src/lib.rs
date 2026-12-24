//! C ABI over the `htj2k` crate's block decoder: the same job in another memory-safe language.
use htj2k::coding::decode_codeblock32;

/// # Safety
/// `coded` holds `len1 + len2` bytes and `out` holds `stride * rows` samples.
#[no_mangle]
pub unsafe extern "C" fn rs_decode(
    coded: *const u8, out: *mut u32, mm: u32, passes: u32, len1: u32, len2: u32, w: u32, h: u32, stride: u32,
    causal: u32,
) -> u32 {
    let src = core::slice::from_raw_parts(coded, (len1 + len2) as usize);
    let dst = core::slice::from_raw_parts_mut(out, (stride * ((h + 1) & !1)) as usize);
    decode_codeblock32(src, dst, mm, passes, len1, len2, w, h, stride, causal != 0) as u32
}

/// Allocates `n` bytes aligned to 16 for the WebAssembly host. Never freed.
#[no_mangle]
pub extern "C" fn rs_alloc(n: usize) -> *mut u8 {
    unsafe { std::alloc::alloc_zeroed(std::alloc::Layout::from_size_align(n, 16).unwrap()) }
}
