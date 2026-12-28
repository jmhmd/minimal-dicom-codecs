//! Whole frames with other decoders written in Rust, behind the C interface that all wrappers here share: see `ojph_frame.cpp`.
//! Each is called the quickest way that it offers for one frame after another on one thread.

use std::alloc::{Layout, alloc};
use std::slice::{from_raw_parts, from_raw_parts_mut};

/// Where a decoder writes interleaved samples: 8 bits each for up to 8 bits of depth, 16 above.
struct Frame<'a> { out: &'a mut [u8], info: &'a mut [u32] }

impl Frame<'_> {
    /// Says what comes. None if it does not fit.
    fn open(&mut self, w: u32, h: u32, comps: u32, depth: u32, signed: bool) -> Option<usize> {
        self.info.copy_from_slice(&[w, h, comps, depth, signed as u32]);
        let size = w as usize * h as usize * comps as usize * if depth > 8 { 2 } else { 1 };
        (size <= self.out.len() && depth <= 16).then_some(size)
    }
}

/// Packs planes of 32-bit samples, clamped to their range, as the image's rows from byte `at` on. Returns where they end.
#[allow(dead_code)]
fn pack(planes: &[&[i32]], depth: u32, signed: bool, out: &mut [u8], at: usize) -> usize {
    let (lo, hi) = if signed { (-(1 << (depth - 1)), (1 << (depth - 1)) - 1) } else { (0, (1i32 << depth) - 1) };
    let (n, len) = (planes.len(), planes[0].len());
    let fit = |v: i32| v.max(lo).min(hi);
    let end = at + len * n * if depth > 8 { 2 } else { 1 };
    let out = &mut out[at..end];
    match (n, depth > 8) {
        (1, true) => for (o, &v) in out.as_chunks_mut::<2>().0.iter_mut().zip(planes[0]) { *o = (fit(v) as u16).to_le_bytes(); },
        (1, false) => for (o, &v) in out.iter_mut().zip(planes[0]) { *o = fit(v) as u8; },
        (3, true) => for (((o, &a), &b), &c) in out.as_chunks_mut::<6>().0.iter_mut().zip(planes[0]).zip(planes[1]).zip(planes[2]) {
            let (a, b, c) = ((fit(a) as u16).to_le_bytes(), (fit(b) as u16).to_le_bytes(), (fit(c) as u16).to_le_bytes());
            *o = [a[0], a[1], b[0], b[1], c[0], c[1]];
        },
        (3, false) => for (((o, &a), &b), &c) in out.as_chunks_mut::<3>().0.iter_mut().zip(planes[0]).zip(planes[1]).zip(planes[2]) {
            *o = [fit(a) as u8, fit(b) as u8, fit(c) as u8];
        },
        (_, wide) => for (c, p) in planes.iter().enumerate() { for (x, &v) in p.iter().enumerate() {
            let i = x * n + c;
            if wide { out[2 * i..2 * i + 2].copy_from_slice(&(fit(v) as u16).to_le_bytes()); } else { out[i] = fit(v) as u8; }
        } },
    }
    end
}

#[cfg(feature = "prime")]
mod decoder {
    use super::{Frame, pack};
    use primejpeg::{Document, Threads, api::View, with_threads};

    /// Its own packed bytes where it offers them, else rows of 32-bit samples.
    pub fn decode(data: &[u8], reduce: u32, frame: &mut Frame) -> Option<()> {
        with_threads(Threads::Serial, || {
            let doc = Document::parse(data).ok()?;
            let view = View { reduce, ..View::default() };
            let (w, h) = doc.view_size(&view, None).ok()?;
            let info = doc.info();
            let first = info.components.first()?;
            let (depth, signed) = (first.precision as u32, first.signed);
            let size = frame.open(w, h, info.components.len() as u32, depth, signed)?;
            let mut at = 0;
            if doc.bytes_layout(data, &view).ok()?.is_some() {
                doc.decode_view_bytes(data, &view, false, &mut |rows| { frame.out[at..at + rows.len()].copy_from_slice(rows); at += rows.len(); Ok(()) }).ok()??;
            } else {
                doc.decode_view_stripes(data, &view, &mut |image| {
                    let planes: Vec<&[i32]> = image.components.iter().map(|c| c.data.as_slice()).collect();
                    at = pack(&planes, depth, signed, frame.out, at);
                    Ok(())
                }).ok()?;
            }
            (at == size).then_some(())
        })
    }
}

#[cfg(feature = "j2k")]
mod decoder {
    use super::Frame;
    use j2k::{CpuDecodeParallelism, DecodeSettings, J2kContext, J2kDecoder, J2kScratchPool, PixelFormat, Rect};
    use j2k::{TileDecodeOutput, decode_tile_into_in_context};
    use std::cell::RefCell;

    thread_local! { static KEPT: RefCell<Option<(J2kContext, J2kScratchPool)>> = const { RefCell::new(None) }; }

    /// Full size with the memory of the frame before, as its batches do; smaller sizes the only way there is. For those the beginning of a frame will do.
    pub fn decode(data: &[u8], reduce: u32, frame: &mut Frame) -> Option<()> {
        // It does not say whether samples are signed. A bare codestream has that behind the 42 bytes of its SIZ marker.
        let (comps, ssiz) = (u16::from_be_bytes([data[40], data[41]]) as u32, data[42]);
        let (depth, signed, at) = ((ssiz & 127) as u32 + 1, ssiz > 127, |i: usize| u32::from_be_bytes(data[i..i + 4].try_into().unwrap()));
        let (full_w, full_h) = (at(8) - at(16), at(12) - at(20));
        let (w, h) = (full_w.div_ceil(1 << reduce), full_h.div_ceil(1 << reduce));
        let size = frame.open(w, h, comps, depth, signed)?;
        // Signed samples come out right in the formats for unsigned ones of 16 bits.
        let fmt = match (comps, depth > 8) {
            (1, false) if !signed => PixelFormat::Gray8, (3, false) if !signed => PixelFormat::Rgb8,
            (1, true) => PixelFormat::Gray16, (3, true) => PixelFormat::Rgb16,
            _ => return None,
        };
        let (out, stride) = (&mut frame.out[..size], size / h as usize);
        KEPT.with_borrow_mut(|kept| {
            let (ctx, pool) = kept.get_or_insert_with(|| {
                let mut ctx = J2kContext::new();
                ctx.set_cpu_decode_parallelism(CpuDecodeParallelism::Serial);
                (ctx, J2kScratchPool::new())
            });
            if reduce == 0 {
                decode_tile_into_in_context(data, ctx, pool, TileDecodeOutput { out, stride, fmt }).ok()?;
            } else {
                let mut d = J2kDecoder::new_with_settings(data, DecodeSettings::strict().with_partial_codestream(true)).ok()?;
                d.set_cpu_decode_parallelism(CpuDecodeParallelism::Serial);
                d.decode_region_scaled_pow2_into(pool, out, stride, fmt, Rect { x: 0, y: 0, w: full_w, h: full_h }, reduce as u8).ok()?;
            }
            Some(())
        })
    }
}

#[cfg(feature = "ndic")]
mod decoder {
    use super::{Frame, pack};
    use ndic_codestream::Codestream;

    /// Lossless frames only. For smaller sizes the beginning of a frame will do.
    pub fn decode(data: &[u8], reduce: u32, frame: &mut Frame) -> Option<()> {
        let cs = if reduce == 0 { Codestream::parse(data) } else { Codestream::parse_prefix(data) }.ok()?;
        let first = cs.siz.comps.first()?;
        let (depth, signed) = (first.depth as u32, first.signed);
        let image = cs.decode_to_resolution(cs.cod.decomps.saturating_sub(reduce as u8)).ok()?;
        frame.open(image.width as u32, image.height as u32, image.comps.len() as u32, depth, signed)?;
        pack(&image.comps.iter().map(Vec::as_slice).collect::<Vec<_>>(), depth, signed, frame.out, 0);
        Some(())
    }
}

// The next two read JPEG XL, for bench/jxl/compare.mjs. Their npm packages only hand out PNG files, which takes longer to write than the decoding.
#[cfg(feature = "jxlrs")]
mod decoder {
    use super::Frame;
    use jxl::api::{Event, JxlDecoder, JxlDecoderOptions, JxlOutputBuffer, JxlPixelFormat};
    use std::cell::RefCell;

    thread_local! { static KEPT: RefCell<JxlDecoder> = RefCell::new(JxlDecoder::new(JxlDecoderOptions::default())); }

    /// With the memory of the picture before. There are no smaller sizes.
    pub fn decode(mut data: &[u8], reduce: u32, frame: &mut Frame) -> Option<()> {
        if reduce > 0 { return None; }
        KEPT.with_borrow_mut(|d| {
            d.reset();
            let Event::BasicInfo = d.process(&mut data, None, None).ok()? else { return None };
            let (w, h) = d.basic_info()?.size;
            d.set_pixel_format(JxlPixelFormat::rgb8(0)).ok()?;
            let size = frame.open(w as u32, h as u32, 3, 8, false)?;
            let mut rows = [JxlOutputBuffer::new(&mut frame.out[..size], h, w * 3)];
            loop {
                match d.process(&mut data, Some(&mut rows), None).ok()? {
                    Event::FrameComplete { .. } => return Some(()),
                    Event::NeedMoreInput { .. } | Event::Complete => return None,
                    _ => {}
                }
            }
        })
    }
}

#[cfg(feature = "oxide")]
mod decoder {
    use super::Frame;
    use jxl_oxide::{JxlImage, JxlThreadPool};

    /// There are no smaller sizes.
    pub fn decode(data: &[u8], reduce: u32, frame: &mut Frame) -> Option<()> {
        if reduce > 0 { return None; }
        let image = JxlImage::builder().pool(JxlThreadPool::none()).read(data).ok()?;
        let picture = image.render_frame(0).ok()?;
        let mut samples = picture.stream_no_alpha();
        let size = frame.open(samples.width(), samples.height(), samples.channels(), 8, false)?;
        (samples.write_to_buffer(&mut frame.out[..size]) == size).then_some(())
    }
}

/// Memory for the caller, never given back.
#[unsafe(no_mangle)]
pub extern "C" fn c_alloc(n: usize) -> *mut u8 { unsafe { alloc(Layout::from_size_align(n.max(1), 64).unwrap()) } }

/// # Safety
/// `data` has `len` bytes, `out` `room`, and `info` five words.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn c_frame(data: *const u8, len: u32, out: *mut u8, room: u32, info: *mut u32, reduce: u32) -> i32 {
    let (data, out, info) = unsafe { (from_raw_parts(data, len as usize), from_raw_parts_mut(out, room as usize), from_raw_parts_mut(info, 5)) };
    match decoder::decode(data, reduce, &mut Frame { out, info }) { Some(()) => 0, None => 1 }
}
