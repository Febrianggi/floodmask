//! Pixel loops behind the Python package. Missing pixels are NaN and stay NaN.
use numpy::{IntoPyArray, PyArray2, PyReadonlyArray2};
use pyo3::{exceptions::PyValueError, prelude::*};
use rayon::prelude::*;

const BLOCK: usize = 256;

/// Mirror an index at the image border, edge pixel included twice (SciPy "reflect").
fn mirror(i: isize, n: usize) -> usize {
    let n = n as isize;
    let j = i.rem_euclid(2 * n);
    (if j < n { j } else { 2 * n - 1 - j }) as usize
}

/// Per image column, over the rows of the window: valid pixels, their sum, their sum of squares.
struct Columns {
    n: Vec<f64>,
    s: Vec<f64>,
    q: Vec<f64>,
}

impl Columns {
    fn new(w: usize) -> Self {
        let zero = || vec![0f64; w];
        Self { n: zero(), s: zero(), q: zero() }
    }

    /// Add a row (sign 1) or take it away (sign -1). No branches, so the compiler can vectorise.
    fn add(&mut self, line: &[f32], sign: f64) {
        for (((n, s), q), &v) in self.n.iter_mut().zip(&mut self.s).zip(&mut self.q).zip(line) {
            let ok = v.is_finite();
            let v = if ok { v as f64 } else { 0.0 };
            *n += if ok { sign } else { 0.0 };
            *s += sign * v;
            *q += sign * v * v;
        }
    }
}

/// Lee filter on linear power. `looks` is the equivalent number of looks.
pub fn lee(a: &[f32], h: usize, w: usize, size: usize, looks: f64) -> Vec<f32> {
    let r = (size / 2) as isize;
    let cu2 = 1.0 / looks;
    let mut out = vec![f32::NAN; h * w];
    let row = |y: isize| &a[mirror(y, h) * w..][..w];
    out.par_chunks_mut(BLOCK * w).enumerate().for_each(|(b, rows)| {
        let y0 = (b * BLOCK) as isize;
        let mut col = Columns::new(w);
        for d in -r..=r {
            col.add(row(y0 + d), 1.0);
        }
        for (j, line) in rows.chunks_mut(w).enumerate() {
            let y = y0 + j as isize;
            if j > 0 {
                col.add(row(y + r), 1.0);
                col.add(row(y - r - 1), -1.0);
            }
            let (mut n, mut s, mut q) = (0f64, 0f64, 0f64);
            for d in -r..=r {
                let i = mirror(d, w);
                (n, s, q) = (n + col.n[i], s + col.s[i], q + col.q[i]);
            }
            let here = row(y);
            for x in 0..w {
                if x > 0 {
                    // only the first and last few columns need the mirror
                    let (e, l) = (x as isize + r, x as isize - r - 1);
                    let e = if (e as usize) < w { e as usize } else { mirror(e, w) };
                    let l = if l >= 0 { l as usize } else { mirror(l, w) };
                    n += col.n[e] - col.n[l];
                    s += col.s[e] - col.s[l];
                    q += col.q[e] - col.q[l];
                }
                let v = here[x] as f64;
                let mean = s / n;
                let var = (q / n - mean * mean).max(0.0);
                let signal = (var - mean * mean * cu2).max(0.0) / (1.0 + cu2);
                line[x] = if v.is_finite() { (mean + signal / var.max(1e-20) * (v - mean)) as f32 } else { f32::NAN };
            }
        }
    });
    out
}

/// Otsu threshold from a 256-bin histogram between the 0.5 and 99.5 percentile.
/// None when there are too few values or no spread.
pub fn otsu(values: &mut Vec<f32>) -> Option<f32> {
    values.retain(|v| v.is_finite());
    if values.len() < 2 {
        return None;
    }
    let at = |v: &mut Vec<f32>, q: f64| {
        let k = ((v.len() - 1) as f64 * q).round() as usize;
        *v.select_nth_unstable_by(k, f32::total_cmp).1
    };
    let (lo, hi) = (at(values, 0.005) as f64, at(values, 0.995) as f64);
    if hi <= lo {
        return None;
    }
    const N: usize = 256;
    let step = (hi - lo) / N as f64;
    let mut hist = [0f64; N];
    for &v in values.iter() {
        hist[(((v as f64 - lo) / step).max(0.0) as usize).min(N - 1)] += 1.0;
    }
    let mid = |i: usize| lo + (i as f64 + 0.5) * step;
    let (total, sum) = hist.iter().enumerate().fold((0.0, 0.0), |(n, s), (i, c)| (n + c, s + c * mid(i)));
    let (mut n0, mut s0, mut best, mut cut) = (0.0, 0.0, -1.0, 0);
    for (i, c) in hist.iter().take(N - 1).enumerate() {
        n0 += c;
        s0 += c * mid(i);
        let n1 = total - n0;
        if n0 > 0.0 && n1 > 0.0 {
            let d = s0 / n0 - (sum - s0) / n1;
            let between = n0 * n1 * d * d;
            if between > best {
                (best, cut) = (between, i);
            }
        }
    }
    Some((lo + (cut + 1) as f64 * step) as f32)
}

/// Remove 4-connected patches of water with fewer than `min` pixels.
pub fn sieve(m: &[bool], h: usize, w: usize, min: usize) -> Vec<bool> {
    let mut out = m.to_vec();
    let mut seen = vec![false; m.len()];
    let mut patch = Vec::new();
    for start in 0..m.len() {
        if !m[start] || seen[start] {
            continue;
        }
        patch.clear();
        patch.push(start);
        seen[start] = true;
        let mut i = 0;
        while i < patch.len() {
            let p = patch[i];
            i += 1;
            let (y, x) = (p / w, p % w);
            let near = [(y > 0, p.wrapping_sub(w)), (y + 1 < h, p + w), (x > 0, p.wrapping_sub(1)), (x + 1 < w, p + 1)];
            for (inside, q) in near {
                if inside && m[q] && !seen[q] {
                    seen[q] = true;
                    patch.push(q);
                }
            }
        }
        if patch.len() < min {
            patch.iter().for_each(|&p| out[p] = false);
        }
    }
    out
}

fn to_array<'py, T: numpy::Element>(
    py: Python<'py>,
    v: Vec<T>,
    h: usize,
    w: usize,
) -> PyResult<Bound<'py, PyArray2<T>>> {
    let a = ndarray::Array2::from_shape_vec((h, w), v).map_err(|e| PyValueError::new_err(e.to_string()))?;
    Ok(a.into_pyarray(py))
}

#[pyfunction]
fn lee_filter<'py>(
    py: Python<'py>,
    a: PyReadonlyArray2<'py, f32>,
    size: usize,
    looks: f64,
) -> PyResult<Bound<'py, PyArray2<f32>>> {
    if size.is_multiple_of(2) || size < 3 {
        return Err(PyValueError::new_err("size must be an odd number of at least 3"));
    }
    if looks.is_nan() || looks <= 0.0 {
        return Err(PyValueError::new_err("looks must be above 0"));
    }
    let v = a.as_array();
    let (h, w) = v.dim();
    let s = a.as_slice().map_err(|_| PyValueError::new_err("array must be C-contiguous"))?;
    let out = if h * w == 0 { vec![] } else { py.detach(|| lee(s, h, w, size, looks)) };
    to_array(py, out, h, w)
}

#[pyfunction]
fn otsu_threshold(py: Python<'_>, a: PyReadonlyArray2<'_, f32>) -> Option<f32> {
    let mut v: Vec<f32> = a.as_array().iter().copied().collect();
    py.detach(|| otsu(&mut v))
}

#[pyfunction]
fn remove_small<'py>(
    py: Python<'py>,
    mask: PyReadonlyArray2<'py, bool>,
    min_pixels: usize,
) -> PyResult<Bound<'py, PyArray2<bool>>> {
    let (h, w) = mask.as_array().dim();
    let s = mask.as_slice().map_err(|_| PyValueError::new_err("array must be C-contiguous"))?;
    let out = py.detach(|| sieve(s, h, w, min_pixels));
    to_array(py, out, h, w)
}

#[pymodule]
fn _core(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(lee_filter, m)?)?;
    m.add_function(wrap_pyfunction!(otsu_threshold, m)?)?;
    m.add_function(wrap_pyfunction!(remove_small, m)?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mirror_repeats_the_edge() {
        assert_eq!([-3, -1, 0, 3, 4, 6].map(|i| mirror(i, 4)), [2, 0, 0, 3, 3, 1]);
        assert_eq!(mirror(-5, 1), 0); // window larger than the image
    }

    #[test]
    fn flat_image_stays_flat_and_nan_stays_nan() {
        let mut a = vec![2.0f32; 300 * 5];
        a[7] = f32::NAN;
        let o = lee(&a, 300, 5, 7, 4.4);
        assert!(o[7].is_nan());
        assert!(o.iter().enumerate().all(|(i, v)| i == 7 || (v - 2.0).abs() < 1e-6));
    }

    #[test]
    fn otsu_splits_two_groups() {
        let mut v: Vec<f32> = (0..1000).map(|i| if i % 4 == 0 { -20.0 } else { -8.0 } + (i % 7) as f32 * 0.1).collect();
        let t = otsu(&mut v).unwrap();
        assert!(t > -19.4 && t < -7.9, "{t}");
        assert_eq!(otsu(&mut vec![1.0; 50]), None);
        assert_eq!(otsu(&mut vec![f32::NAN; 9]), None);
    }

    #[test]
    fn sieve_keeps_only_large_patches() {
        #[rustfmt::skip]
        let m = [1,1,0,0,
                 1,0,0,1,
                 0,0,1,0].map(|v| v == 1);
        let o = sieve(&m, 3, 4, 3);
        assert_eq!(o.iter().filter(|v| **v).count(), 3); // diagonal neighbours do not count
        assert!(o[0] && o[1] && o[4]);
    }
}
