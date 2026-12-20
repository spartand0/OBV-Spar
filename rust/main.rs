//! Offline finite-domain compiler. No user strings are interpolated into Rust.
//! Read one line per operation: alphabet width (0 for functions), count, last numeric axis length (0 for categorical),
//! output IDs, then destination state IDs if this is a transducer.
use std::{collections::HashMap, fmt::Write as _};
#[cfg(not(target_arch = "wasm32"))]
use std::{
    env,
    io::{self, BufRead},
};

const LIMIT: usize = 262144;
const STATES: usize = 4096;

#[derive(Debug)]
struct Table {
    blocks: Vec<u32>,
    data: Vec<u32>,
    shift: usize,
}
impl Table {
    fn get(&self, i: usize) -> u32 {
        if self.shift == 0 {
            return self.data[i];
        }
        let block = self.blocks[i >> self.shift] as usize;
        self.data[(block << self.shift) | (i & ((1 << self.shift) - 1))]
    }
}

// Intern identical contiguous decision blocks. Select the smallest layout,
// including the index and padding. Non-compressible data stays flat.
fn specialize(values: Vec<u32>, enabled: bool) -> Table {
    let mut best = None;
    let mut cost = values.len();
    if enabled {
        for shift in 1..=10 {
            let n = 1 << shift;
            if n >= cost {
                break;
            }
            let mut ids = HashMap::new();
            let mut data = Vec::new();
            let mut blocks = Vec::new();
            for page in values.chunks(n) {
                let id = ids.entry(page).or_insert_with(|| {
                    let id = (data.len() / n) as u32;
                    data.extend_from_slice(page);
                    data.resize((id as usize + 1) * n, 0);
                    id
                });
                blocks.push(*id);
            }
            if blocks.len() + data.len() < cost {
                cost = blocks.len() + data.len();
                best = Some(Table {
                    blocks,
                    data,
                    shift,
                });
            }
        }
    }
    if let Some(table) = best {
        for (i, v) in values.iter().enumerate() {
            assert_eq!(table.get(i), *v);
        }
        table
    } else {
        Table {
            data: values,
            blocks: vec![],
            shift: 0,
        }
    }
}

// Mealy equivalence: refine the partition by (observed value, successor class)
// for every event. Assign class IDs in first-reachable order, retaining reset 0.
fn machine(width: usize, values: &[u32], next: &[u32], minimize: bool) -> (Vec<u32>, usize) {
    assert!(width > 0 && values.len() % width == 0 && values.len() == next.len());
    let count = values.len() / width;
    assert!((1..=STATES).contains(&count) && next.iter().all(|&v| (v as usize) < count));
    let mut class: Vec<u32> = (0..count as u32).collect();
    if minimize {
        class.fill(0);
        loop {
            let mut ids = HashMap::new();
            let mut refined = Vec::with_capacity(count);
            for s in 0..count {
                let key: Vec<_> = (s * width..(s + 1) * width)
                    .map(|i| (values[i], class[next[i] as usize]))
                    .collect();
                let id = ids.len() as u32;
                refined.push(*ids.entry(key).or_insert(id));
            }
            if class == refined {
                break;
            }
            class = refined;
        }
    }
    let size = 1 + *class.iter().max().unwrap() as usize;
    let mut packed = vec![u32::MAX; size * width];
    for (i, &id) in values.iter().enumerate() {
        let k = class[i / width] as usize * width + i % width;
        let word = id * STATES as u32 + class[next[i] as usize];
        assert!(packed[k] == u32::MAX || packed[k] == word);
        packed[k] = word;
    }
    assert!(!packed.contains(&u32::MAX));
    (packed, size)
}

// All cut coordinates are quarter units. At a change between k-1 and k,
// k-3/4 and k-1/4 implement distinct extensions with identical integer results.
fn cut(k: usize, seed: u32) -> usize {
    4 * k - if (seed ^ (k as u32)) & 1 == 0 { 1 } else { 3 }
}
fn intervals(values: &[u32], span: usize, seed: u32) -> (Vec<usize>, Vec<usize>, Vec<u32>) {
    let mut offsets = vec![];
    let mut ends = vec![];
    let mut labels = vec![];
    for (group, row) in values.chunks_exact(span).enumerate() {
        offsets.push(ends.len());
        for j in 0..span {
            if j + 1 == span || row[j] != row[j + 1] {
                let bound = (group * span) + j + 1;
                ends.push(if j + 1 == span {
                    4 * bound
                } else {
                    cut(bound, seed)
                });
                labels.push(row[j]);
            }
        }
    }
    offsets.push(ends.len());
    for (i, expected) in values.iter().enumerate() {
        let g = i / span;
        let at = offsets[g] + ends[offsets[g]..offsets[g + 1]].partition_point(|&end| end <= 4 * i);
        assert_eq!(labels[at], *expected);
    }
    (offsets, ends, labels)
}

#[derive(Debug)]
struct Tiles {
    shift: usize,
    cuts: Vec<i32>,
    left: Vec<u32>,
    right: Vec<u32>,
    spill: Vec<u32>,
    changes: usize,
}
impl Tiles {
    fn cost(&self) -> usize {
        self.cuts.len() * 3 + self.spill.len()
    }
    fn get(&self, i: usize) -> u32 {
        let t = i >> self.shift;
        if self.cuts[t] < 0 {
            self.spill[self.left[t] as usize + (i & ((1 << self.shift) - 1))]
        } else if 4 * i < self.cuts[t] as usize {
            self.left[t]
        } else {
            self.right[t]
        }
    }
}
fn synthesize(values: &[u32], span: usize, seed: Option<u32>) -> Tiles {
    let mut best: Option<Tiles> = None;
    for shift in 2..=8 {
        let n = 1 << shift;
        let mut model = Tiles {
            shift,
            cuts: vec![],
            left: vec![],
            right: vec![],
            spill: vec![],
            changes: 0,
        };
        for (b, part) in values.chunks(n).enumerate() {
            let start = b * n;
            let mut changes = part.windows(2).enumerate().filter(|(_, v)| v[0] != v[1]);
            let first = changes.next();
            if changes.next().is_some() {
                model.cuts.push(-1);
                model.left.push(model.spill.len() as u32);
                model.right.push(0);
                model.spill.extend_from_slice(part);
            } else {
                let k = first.map_or(start + part.len(), |(j, _)| start + j + 1);
                let threshold = match seed {
                    Some(s) if first.is_some() && k % span != 0 => {
                        model.changes += 1;
                        cut(k, s)
                    }
                    _ => 4 * k,
                };
                model.cuts.push(threshold as i32);
                model.left.push(part[0]);
                model.right.push(*part.last().unwrap());
            }
        }
        if best
            .as_ref()
            .is_none_or(|prior| prior.cost() > model.cost())
        {
            best = Some(model);
        }
    }
    let model = best.unwrap();
    for (i, v) in values.iter().enumerate() {
        assert_eq!(model.get(i), *v);
    }
    model
}

// Construct the quotient over vendor-only output classes. A raw class must
// select exactly one observable class throughout the whole authorized domain.
fn quotient(raw: &[u32], observed: &[u32], span: usize) -> (Vec<u32>, usize, usize, usize, usize) {
    assert_eq!(raw.len(), observed.len());
    let mut image = HashMap::new();
    for (&a, &b) in raw.iter().zip(observed) {
        assert_eq!(*image.entry(a).or_insert(b), b, "non-functional projection");
    }
    let mapped: Vec<_> = raw.iter().map(|v| image[v]).collect();
    let classes = image
        .values()
        .collect::<std::collections::HashSet<_>>()
        .len();
    let changes = |v: &[u32]| {
        if span == 0 {
            0
        } else {
            v.chunks_exact(span)
                .map(|axis| axis.windows(2).filter(|p| p[0] != p[1]).count())
                .sum()
        }
    };
    let before = changes(raw);
    let after = changes(&mapped);
    (mapped, image.len(), classes, before, after)
}
#[cfg(not(target_arch = "wasm32"))]
fn main() {
    let edition = env::args().nth(1).unwrap();
    let seed = env::args().nth(2).unwrap().parse::<u32>().unwrap();
    let mut budget = LIMIT;
    let mut output = String::new();
    for (op, line) in io::stdin().lock().lines().enumerate() {
        compile_line(&line.unwrap(), &edition, seed, op, &mut budget, &mut output);
    }
    print!("{output}");
}
fn compile_line(
    line: &str,
    edition: &str,
    seed: u32,
    op: usize,
    budget: &mut usize,
    output: &mut String,
) {
    assert!(matches!(edition, "A" | "B" | "C" | "D"));
    macro_rules! emit {
        ($($arg:tt)*) => { writeln!(output, $($arg)*).unwrap() };
    }
    let mut input = line
        .split_whitespace()
        .map(|s| s.parse::<u32>().expect("expected unsigned integer"))
        .peekable();
    let width = input.next().unwrap() as usize;
    let n = input.next().unwrap() as usize;
    let span = input.next().unwrap() as usize;
    assert!(n > 0 && n <= *budget && (span == 0 || n % span == 0));
    *budget -= n;
    let vals: Vec<_> = input.by_ref().take(n).collect();
    assert!(vals.len() == n && vals.iter().all(|&v| v < n as u32));
    let (values, states) = if width == 0 && input.peek().is_some() {
        assert!(matches!(edition, "A" | "D"));
        let raw: Vec<_> = input.by_ref().take(n).collect();
        let (mapped, prior, visible, before, after) = quotient(&raw, &vals, span);
        assert_eq!(mapped, vals);
        emit!(
            r#"{{"reduction":{op},"originalClasses":{prior},"emittedClasses":{visible},"originalBoundaries":{before},"emittedBoundaries":{after}}}"#
        );
        (mapped, 0)
    } else if width == 0 {
        (vals, 0)
    } else {
        assert_eq!(span, 0);
        let next: Vec<_> = input.by_ref().take(n).collect();
        machine(width, &vals, &next, matches!(edition, "B" | "D"))
    };
    assert!(input.next().is_none());
    if span > 1 && edition == "C" {
        let (offsets, ends, labels) = intervals(&values, span, seed);
        let (other, alt, outputs) = intervals(&values, span, seed ^ 1);
        assert_eq!(offsets, other);
        assert_eq!(labels, outputs);
        let witnesses = ends.iter().zip(alt.iter()).filter(|(a, b)| a != b).count();
        emit!(
            r#"{{"kind":"intervals","offsets":{offsets:?},"ends":{ends:?},"labels":{labels:?},"witnesses":{witnesses}}}"#
        );
        return;
    }
    if span > 1 && matches!(edition, "A" | "D") {
        let model = synthesize(&values, span, (edition == "D").then_some(seed));
        if edition == "D" {
            let alt = synthesize(&values, span, Some(seed ^ 1));
            assert_eq!(
                model
                    .cuts
                    .iter()
                    .zip(&alt.cuts)
                    .filter(|(a, b)| a != b)
                    .count(),
                model.changes
            );
        }
        if model.cost() < values.len() {
            let Tiles {
                shift,
                cuts,
                left,
                right,
                spill,
                changes,
            } = model;
            emit!(
                r#"{{"kind":"tiles","shift":{shift},"cuts":{cuts:?},"left":{left:?},"right":{right:?},"spill":{spill:?},"witnesses":{changes}}}"#
            );
            return;
        }
    }
    let Table {
        data,
        blocks,
        shift,
    } = specialize(values, width == 0);
    emit!(
        r#"{{"kind":"flat","states":{states},"shift":{shift},"blocks":{blocks:?},"data":{data:?}}}"#
    );
}

// A fresh WASM instance owns both buffers for one browser compilation.
// Only the numeric IDs used by the native CLI protocol cross this boundary.
#[cfg(target_arch = "wasm32")]
mod web {
    use std::cell::RefCell;
    thread_local! {
        static INPUT: RefCell<Vec<u8>> = const {RefCell::new(Vec::new())};
        static OUTPUT: RefCell<String> = const {RefCell::new(String::new())};
    }
    #[no_mangle]
    pub extern "C" fn reserve(len: usize) -> *mut u8 {
        assert!(len <= 8 * 1024 * 1024);
        INPUT.with_borrow_mut(|v| {
            v.resize(len, 0);
            v.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn compile(edition: usize, seed: u32) -> *const u8 {
        let id = ["A", "B", "C", "D"][edition];
        INPUT.with_borrow(|input| {
            OUTPUT.with_borrow_mut(|out| {
                let mut budget = super::LIMIT;
                out.clear();
                for (op, line) in std::str::from_utf8(input).unwrap().lines().enumerate() {
                    super::compile_line(line, id, seed, op, &mut budget, out);
                }
                out.as_ptr()
            })
        })
    }
    #[no_mangle]
    pub extern "C" fn size() -> usize {
        OUTPUT.with_borrow(|v| v.len())
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn merges_only_equivalent_outputs() {
        let (mapped, a, b, c, d) = quotient(&[0, 1, 2, 0, 2, 2], &[0, 0, 1, 0, 1, 1], 3);
        assert_eq!(mapped, [0, 0, 1, 0, 1, 1]);
        assert_eq!((a, b, c, d), (3, 2, 3, 2));
    }
    #[test]
    #[should_panic]
    fn rejects_conflicts() {
        quotient(&[0, 0], &[0, 1], 2);
    }

    use super::*;
    #[test]
    fn distinct_extensions() {
        let v = [0, 0, 1, 0, 0, 1, 1, 1];
        let (off, a, aa) = intervals(&v, 4, 0);
        let (_, b, bb) = intervals(&v, 4, 1);
        assert_eq!(off, [0, 3, 5]);
        assert_eq!(aa, bb);
        assert_ne!(a, b);
        assert_eq!(a[0], 7);
        assert_eq!(b[0], 5);
    }
    #[test]
    fn dense_and_sparse() {
        for n in [1, 3, 33, 128, 2057] {
            for run in [1, 2, 11, 107] {
                let v: Vec<_> = (0..n).map(|i| ((i / run) % 5) as u32).collect();
                for seed in [None, Some(0), Some(1)] {
                    synthesize(&v, n, seed);
                }
                specialize(v.clone(), true);
                intervals(&v, n, 42);
            }
        }
    }
    #[test]
    fn equivalent_states() {
        let (edges, count) = machine(
            2,
            &[0, 0, 0, 0, 1, 1, 1, 1],
            &[1, 0, 2, 3, 2, 3, 3, 2],
            true,
        );
        assert_eq!(count, 3);
        assert_eq!(edges, [1, 0, 2, 2, 4098, 4098]);
    }
    #[test]
    #[should_panic]
    fn invalid_destination() {
        machine(1, &[0], &[1], false);
    }
}
