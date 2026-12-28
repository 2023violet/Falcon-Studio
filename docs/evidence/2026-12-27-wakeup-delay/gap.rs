// How late does a thread that wants to act every 5 ms get the processor, with every core busy? Args: seconds, busy threads
use std::{sync::{Arc,atomic::{AtomicBool,Ordering::Relaxed}},thread,time::{Duration,Instant}};
#[link(name="kernel32")] unsafe extern "system" { fn GetCurrentThread()->isize; fn SetThreadPriority(t:isize,p:i32)->i32; }
fn beat(p:i32,secs:u64)->thread::JoinHandle<Vec<f64>>{ thread::spawn(move||{ unsafe{SetThreadPriority(GetCurrentThread(),p);} let(mut v,mut last)=(vec![],Instant::now()); let end=last+Duration::from_secs(secs); while Instant::now()<end { thread::sleep(Duration::from_millis(4)); let n=Instant::now(); v.push((n-last).as_secs_f64()*1e3); last=n;} v.sort_by(f64::total_cmp); v }) }
fn main(){ let a:Vec<u64>=std::env::args().skip(1).map(|x|x.parse().unwrap()).collect(); let stop=Arc::new(AtomicBool::new(false));
 let w:Vec<_>=(0..a[1]).map(|i|{let s=stop.clone();thread::spawn(move||{let mut x=i;while !s.load(Relaxed){for _ in 0..10000{x=x.wrapping_mul(6364136223846793005).wrapping_add(1);}std::hint::black_box(x);}})}).collect();
 thread::sleep(Duration::from_millis(300)); let h:Vec<_>=[("normal",0),("highest",2),("time-critical",15)].map(|(n,p)|(n,beat(p,a[0]))).into_iter().collect();
 for(n,j) in h{let v=j.join().unwrap(); let q=|f:f64|v[((v.len()-1)as f64*f)as usize]; println!("{n:14} beats {:5} median {:.1} ms, 99% {:.1}, 99.9% {:.1}, longest {:.1}",v.len(),q(0.5),q(0.99),q(0.999),q(1.0));} stop.store(true,Relaxed); for t in w{t.join().unwrap();} }
