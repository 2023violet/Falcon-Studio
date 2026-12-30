//! Drives a motor. One thread owns the connection and does nothing else: it repeats the
//! motor's command before the device lets go of it, reads what the motor does, and carries requests
//! one at a time. STOP goes past all of them.
//!
//! What may be sent again and what not: a question may, and STOP is, until the device answers. A
//! request that moves the motor or changes the device never is, for its answer may be all that was
//! lost. BUSY is the exception: the device then says that it has not carried the request out.
//!
//! A virtual motor can be told anything. A board can be told only what [`crate::board`] permits, and
//! the same thread stops its motor when a reading says that something is wrong, or when time is up.
//! A serial port is always a board; it does not fit where a virtual motor does:
//!
//! ```compile_fail,E0308
//! # fn no(port: falcon::serial::SerialPort) {
//! falcon::drive::Drive::new(port, std::time::Duration::from_secs(1));
//! # }
//! ```

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::SeqCst};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, SyncSender, TryRecvError, channel, sync_channel};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::board::{self, Guard};
use crate::generated::{SETPOINT, START};
use crate::messages::{BAD_SESSION, BUSY, OK, Order, Question, Telemetry, message_name, result_name};
use crate::priority;
use crate::serial::SerialPort;
use crate::virtual_motor::VirtualMotor;
use crate::wire::{Frame, Framer, Role, encode};

/// How often a question is asked when no answer comes, and how often anything is when the device is busy.
const ATTEMPTS: u32 = 4;
const STOP_ATTEMPTS: u32 = 25;
const REPLY_WAIT: Duration = Duration::from_millis(250);
/// Saving writes the device's flash.
const SAVE_WAIT: Duration = Duration::from_millis(1000);
/// While a command is kept alive nothing may hold it up for longer.
const QUICK_WAIT: Duration = Duration::from_millis(40);
const BUSY_WAIT: Duration = Duration::from_millis(3);
/// The rest between two rounds of command and reading.
const REST: Duration = Duration::from_millis(4);
/// A command older than this goes before anything else.
const OVERDUE: Duration = Duration::from_millis(20);
/// The device is gone when it has been silent this long and was asked in vain this often.
const SILENCE: Duration = Duration::from_millis(1500);
const MISSES: u32 = 5;
/// About five seconds of news for whoever listens.
const EVENTS_MAX: usize = 4096;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DriveError {
    /// STOP came first.
    Stopped,
    /// Whether the device carried it out is not known.
    NoReply,
    /// The connection is over.
    Closed,
    /// Not with a board. Nothing was sent.
    Forbidden,
}

/// Permission to move the motor, as it was before some moment. Every STOP ends all that were given.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket(u32);

/// When a command was first sent and when the device first took it.
#[derive(Clone, Copy, Debug)]
pub struct Arrival {
    pub sent: Instant,
    pub reached: Instant,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Way {
    Out,
    In,
    /// No answer came.
    None,
}

#[derive(Debug)]
pub enum Event {
    /// What the motor does, when it was asked for and when the answer came.
    Reading { telemetry: Telemetry, asked: Instant, came: Instant },
    /// A frame, for the message log.
    Seen { way: Way, message: u8, name: &'static str, sequence: u32, payload: Vec<u8> },
    /// The connection is gone, and why.
    Lost(&'static str),
    /// Nobody said for too long that anyone still watches the motor. It has been told to stop.
    Unattended,
    /// A board's motor has been told to stop, and why. Nobody asked for it.
    Halted(&'static str),
}

/// How evenly commands left.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Pace {
    pub commands: u64,
    /// The longest time between two of them while one was kept alive.
    pub longest: Duration,
}

/// The answer's bytes; the first is the result.
pub type Answer = Result<Vec<u8>, DriveError>;

struct Job {
    message: u8,
    payload: Vec<u8>,
    attempts: u32,
    /// How long its answer is worth waiting for.
    wait: Duration,
    tried: u32,
    /// Set for what can move the motor.
    ticket: Option<Ticket>,
    not_before: Instant,
    answer: SyncSender<Answer>,
}

struct Hold {
    ticket: Ticket,
    payload: Vec<u8>,
    sent: Option<Instant>,
    reached: SyncSender<Result<Arrival, String>>,
    known: bool,
}

enum Inbox {
    Bytes(Vec<u8>),
    Gone,
    Job(Job),
    Hold(Hold),
    Stop(SyncSender<Answer>),
    End,
}

#[derive(Default)]
struct Shared {
    /// Counts the STOPs.
    stops: AtomicU32,
    /// Microseconds since the start when somebody last said that the motor is watched.
    watched: AtomicU64,
    commanding: AtomicBool,
    commands: AtomicU64,
    longest: AtomicU64,
    damaged: AtomicU64,
    unanswered: AtomicU64,
    /// For how many milliseconds a board's motor may be switched on.
    on_for: AtomicU64,
}

pub struct Drive {
    board: bool,
    inbox: Sender<Inbox>,
    shared: Arc<Shared>,
    began: Instant,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
}

impl Drive {
    /// Takes the motor over. Unless [`Drive::watched`] is called at least every `patience`, it is stopped.
    pub fn new(motor: VirtualMotor, patience: Duration) -> (Self, Receiver<Event>) {
        Self::over(Line::from(motor), false, patience)
    }

    /// The same with a board, or with a virtual motor that is treated as one.
    pub fn board(board: Board, patience: Duration) -> (Self, Receiver<Event>) {
        Self::over(board.0, true, patience)
    }

    fn over(line: Line, board: bool, patience: Duration) -> (Self, Receiver<Event>) {
        let (inbox, from_all) = channel();
        let (events, news) = sync_channel(EVENTS_MAX);
        let shared = Arc::new(Shared::default());
        let began = Instant::now();
        let Line { output, input } = line;
        let bytes = inbox.clone();
        let reader = thread::spawn(move || {
            priority::raise();
            for part in output {
                if bytes.send(Inbox::Bytes(part)).is_err() {
                    return;
                }
            }
            let _ = bytes.send(Inbox::Gone);
        });
        let mut worker = Worker {
            input,
            inbox: from_all,
            events,
            shared: shared.clone(),
            began,
            patience,
            framer: Framer::default(),
            queue: VecDeque::new(),
            active: None,
            late: Vec::new(),
            urgent: None,
            hold: None,
            commanded: None,
            // The firmware asks for a first number that differs from one connection to the next.
            sequence: SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |t| t.subsec_nanos() ^ t.as_secs() as u32),
            session: 0,
            turn: Turn::Reading,
            rested: began,
            moves: 0,
            heard: began,
            misses: 0,
            polling: false,
            unattended: false,
            forgotten: false,
            stopped: None,
            guard: board.then(Guard::default),
        };
        let worker = thread::spawn(move || {
            priority::raise();
            worker.run();
            // Lets go of the line; a serial port is free again once the reader has ended, too.
            drop(worker);
            let _ = reader.join();
        });
        (Drive { board, inbox, shared, began, worker: Mutex::new(Some(worker)) }, news)
    }

    /// Permission to move the motor from now on until the next STOP.
    pub fn ticket(&self) -> Ticket {
        Ticket(self.shared.stops.load(SeqCst))
    }

    /// Whether no STOP has come since.
    pub fn allows(&self, ticket: Ticket) -> bool {
        ticket.0 == self.shared.stops.load(SeqCst)
    }

    /// Says that somebody still watches the motor.
    pub fn watched(&self) {
        self.shared.watched.store(self.began.elapsed().as_micros() as u64, SeqCst);
    }

    pub fn ask(&self, question: &Question) -> Answer {
        self.carry(question.message(), question.payload(), ATTEMPTS, REPLY_WAIT, None)
    }

    /// For a question that comes round again by itself: asked once, its loss holds nothing up.
    pub fn ask_once(&self, question: &Question) -> Answer {
        self.carry(question.message(), question.payload(), 1, QUICK_WAIT, None)
    }

    /// Changes the device without moving the motor. The answer's first byte is the result.
    pub fn change(&self, order: &Order) -> Answer {
        assert!(!moves(order), "what moves the motor needs a ticket");
        self.permits(order)?;
        let wait = if matches!(order, Order::Save) { SAVE_WAIT } else { REPLY_WAIT };
        self.carry(order.message(), order.payload(), 1, wait, None)
    }

    /// What can set the motor moving. Refused once a STOP has come after `ticket`.
    pub fn order(&self, ticket: Ticket, order: &Order) -> Answer {
        self.permits(order)?;
        self.carry(order.message(), order.payload(), 1, REPLY_WAIT, Some(ticket))
    }

    fn permits(&self, order: &Order) -> Result<(), DriveError> {
        if self.board && !board::permits(order) { Err(DriveError::Forbidden) } else { Ok(()) }
    }

    /// How long a board's motor stays on when it is started next, at most [`board::LONGEST`].
    pub fn stay_on(&self, time: Duration) {
        self.shared.on_for.store(time.as_millis() as u64, SeqCst);
    }

    fn carry(&self, message: u8, payload: Vec<u8>, attempts: u32, longest: Duration, ticket: Option<Ticket>) -> Answer {
        let (answer, wait) = sync_channel(1);
        let job = Job { message, payload, attempts, wait: longest, tried: 0, ticket, not_before: self.began, answer };
        self.inbox.send(Inbox::Job(job)).map_err(|_| DriveError::Closed)?;
        wait.recv().unwrap_or(Err(DriveError::Closed))
    }

    /// Keeps this command alive from now on, in place of the one before. The receiver hears when it
    /// arrived, or the device's word for why it does not take it.
    pub fn hold(&self, ticket: Ticket, order: &Order) -> Receiver<Result<Arrival, String>> {
        let (reached, arrival) = sync_channel(1);
        assert!(matches!(order, Order::Setpoint(..)), "only a target is held");
        if self.permits(order).is_err() {
            let _ = reached.try_send(Err("FORBIDDEN".into()));
            return arrival;
        }
        let _ = self.inbox.send(Inbox::Hold(Hold { ticket, payload: order.payload(), sent: None, reached, known: false }));
        arrival
    }

    /// Ends the command, every ticket and every waiting request that could move the motor, and tells
    /// the device to stop. The answer does not say that the motor stands; the readings after it do.
    pub fn stop(&self) -> Answer {
        self.halt().recv().unwrap_or(Err(DriveError::Closed))
    }

    /// The same without waiting for the answer.
    pub fn halt(&self) -> Receiver<Answer> {
        // Counted here, so that nothing sent by another thread from now on gets through.
        self.shared.stops.fetch_add(1, SeqCst);
        let (answer, wait) = sync_channel(1);
        let _ = self.inbox.send(Inbox::Stop(answer));
        wait
    }

    /// Stops the motor and gives the connection up. Returns once the virtual motor is switched off, or
    /// the serial port free.
    pub fn end(&self) {
        self.shared.stops.fetch_add(1, SeqCst);
        let _ = self.inbox.send(Inbox::End);
        if let Some(worker) = self.worker.lock().ok().and_then(|mut w| w.take()) {
            let _ = worker.join();
        }
    }

    pub fn pace(&self) -> Pace {
        Pace { commands: self.shared.commands.load(SeqCst), longest: Duration::from_micros(self.shared.longest.load(SeqCst)) }
    }

    /// Whether a command is being kept alive.
    pub fn commands(&self) -> bool {
        self.shared.commanding.load(SeqCst)
    }

    /// Frames that arrived damaged, and requests that got no answer in time.
    pub fn losses(&self) -> (u64, u64) {
        (self.shared.damaged.load(SeqCst), self.shared.unanswered.load(SeqCst))
    }
}

impl Drop for Drive {
    fn drop(&mut self) {
        self.end();
    }
}

fn moves(order: &Order) -> bool {
    matches!(order, Order::SetMode(_) | Order::Setpoint(..) | Order::Arm | Order::Start | Order::Calibrate(_) | Order::Record(_))
}

/// Both directions of a connection that may be driven.
struct Line {
    input: Box<dyn FnMut(&[u8]) -> bool + Send>,
    output: Box<dyn Iterator<Item = Vec<u8>> + Send>,
}

impl From<VirtualMotor> for Line {
    fn from(mut motor: VirtualMotor) -> Self {
        let output = motor.take_output().expect("its output is taken once");
        Line { input: Box::new(move |bytes| crate::link::Port::write(&mut motor, bytes).is_ok()), output: Box::new(output.into_iter()) }
    }
}

/// The line to a board. Whatever it is made from, [`Drive::board`] is the only one to take it.
pub struct Board(Line);

impl From<VirtualMotor> for Board {
    fn from(motor: VirtualMotor) -> Self {
        Board(motor.into())
    }
}

impl From<SerialPort> for Board {
    fn from(port: SerialPort) -> Self {
        let port = Arc::new(port);
        let from = port.clone();
        let output = std::iter::from_fn(move || loop {
            // Whoever wrote to it has let go.
            if Arc::strong_count(&from) == 1 { return None; }
            match from.receive() {
                Ok(bytes) if bytes.is_empty() => {}
                Ok(bytes) => return Some(bytes),
                Err(_) => return None,
            }
        });
        Board(Line { input: Box::new(move |bytes| port.send(bytes).is_ok()), output: Box::new(output) })
    }
}

enum What {
    Command,
    Reading,
    Job(Job),
}

struct Sent {
    what: What,
    message: u8,
    sequence: u32,
    at: Instant,
    wait: Duration,
}

struct Urgent {
    sequence: u32,
    at: Instant,
    tried: u32,
    /// How many requests that move the motor had left when it was sent.
    moves: u64,
    answers: Vec<SyncSender<Answer>>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Turn {
    Command,
    Reading,
    Jobs,
}

struct Worker {
    input: Box<dyn FnMut(&[u8]) -> bool + Send>,
    inbox: Receiver<Inbox>,
    events: SyncSender<Event>,
    shared: Arc<Shared>,
    began: Instant,
    patience: Duration,
    framer: Framer,
    queue: VecDeque<Job>,
    active: Option<Sent>,
    /// Requests that are never repeated and whose answer is late. The line goes on meanwhile.
    late: Vec<Sent>,
    urgent: Option<Urgent>,
    hold: Option<Hold>,
    /// When the last command left, while one is kept alive.
    commanded: Option<Instant>,
    sequence: u32,
    session: u32,
    turn: Turn,
    /// When the next round is due.
    rested: Instant,
    moves: u64,
    heard: Instant,
    misses: u32,
    /// Readings begin once the first one has been asked for, after HELLO.
    polling: bool,
    unattended: bool,
    /// The device has been restarted, or somebody else has connected to it.
    forgotten: bool,
    /// When the last STOP was asked for.
    stopped: Option<Instant>,
    /// Only for a board.
    guard: Option<Guard>,
}

impl Worker {
    fn run(&mut self) {
        loop {
            let now = Instant::now();
            self.give_up_waiting(now);
            self.look_after(now);
            if self.misses >= MISSES && self.heard.elapsed() > SILENCE {
                return self.close("no-reply");
            }
            if self.active.is_none() && !self.send_next(Instant::now()) {
                return self.close("gone");
            }
            if self.forgotten { return self.close("forgotten"); }
            match self.wait_for_news() {
                None => {}
                Some(Inbox::Bytes(bytes)) => self.take(&bytes),
                Some(Inbox::Gone) => return self.close("gone"),
                Some(Inbox::Job(job)) => self.queue.push_back(job),
                Some(Inbox::Hold(hold)) => {
                    if self.valid(hold.ticket) {
                        self.hold = Some(hold);
                        self.shared.commanding.store(true, SeqCst);
                        self.turn = Turn::Command;
                    }
                }
                Some(Inbox::Stop(answer)) => self.stop(Some(answer)),
                Some(Inbox::End) => return self.end(),
            }
        }
    }

    fn valid(&self, ticket: Ticket) -> bool {
        !self.unattended && ticket.0 == self.shared.stops.load(SeqCst)
    }

    /// Nothing is due before this.
    fn next_deadline(&self) -> Instant {
        let mut next = Instant::now() + Duration::from_millis(50);
        if let Some(sent) = &self.active {
            next = next.min(sent.at + self.patience_for(sent));
        } else if let Some(job) = self.queue.front() {
            next = next.min(job.not_before);
        }
        if let Some(urgent) = &self.urgent {
            next = next.min(urgent.at + QUICK_WAIT);
        }
        if self.active.is_none() && self.polling {
            next = next.min(self.rested);
        }
        for sent in &self.late {
            next = next.min(sent.at + sent.wait);
        }
        self.guard.as_ref().and_then(Guard::due).map_or(next, |due| next.min(due))
    }

    /// Windows wakes a waiting thread for a time limit up to 16 ms late, a sleeping one within half a millisecond.
    fn wait_for_news(&self) -> Option<Inbox> {
        let until = self.next_deadline();
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left > Duration::from_millis(20) {
                match self.inbox.recv_timeout(left - Duration::from_millis(18)) {
                    Ok(news) => return Some(news),
                    Err(RecvTimeoutError::Disconnected) => return Some(Inbox::End),
                    Err(RecvTimeoutError::Timeout) => {}
                }
            } else {
                match self.inbox.try_recv() {
                    Ok(news) => return Some(news),
                    Err(TryRecvError::Disconnected) => return Some(Inbox::End),
                    Err(TryRecvError::Empty) if left.is_zero() => return None,
                    Err(TryRecvError::Empty) => thread::sleep(left.min(Duration::from_micros(500))),
                }
            }
        }
    }

    fn patience_for(&self, sent: &Sent) -> Duration {
        // After a stop the readings that confirm it must not queue behind a request whose answer was lost.
        let stopping = self.stopped.is_some_and(|at| at.elapsed() < SILENCE);
        if self.hold.is_some() || stopping || !matches!(sent.what, What::Job(_)) { sent.wait.min(QUICK_WAIT) } else { sent.wait }
    }

    fn tell(&self, event: Event) {
        // Whoever listens may be slow; the motor is not made to wait for it.
        let _ = self.events.try_send(event);
    }

    fn let_go(&mut self) {
        self.shared.commanding.store(false, SeqCst);
        self.hold = None;
        self.commanded = None;
        if let Some(guard) = &mut self.guard { guard.over(); }
    }

    /// Something is wrong with a board's motor, or its time is up.
    fn halt(&mut self, why: &'static str) {
        self.shared.stops.fetch_add(1, SeqCst);
        self.stop(None);
        self.tell(Event::Halted(why));
    }

    // ── Sending ──────────────────────────────────────────────────────────────

    /// False when the connection is gone.
    fn send_next(&mut self, now: Instant) -> bool {
        if self.hold.as_ref().is_some_and(|h| !self.valid(h.ticket)) {
            self.let_go();
        }
        if self.hold.as_ref().is_some_and(|h| h.sent.is_none()) || self.commanded.is_some_and(|at| now - at > OVERDUE) {
            self.turn = Turn::Command;
        }
        loop {
            match self.turn {
                Turn::Command => {
                    self.turn = Turn::Reading;
                    if let Some(hold) = &self.hold {
                        let payload = hold.payload.clone();
                        return self.send(What::Command, SETPOINT, &payload, QUICK_WAIT);
                    }
                }
                Turn::Reading => {
                    self.turn = Turn::Jobs;
                    if self.polling {
                        return self.send(What::Reading, Question::Telemetry.message(), &[], QUICK_WAIT);
                    }
                }
                Turn::Jobs => {
                    while let Some(job) = self.queue.front() {
                        if job.ticket.is_some_and(|t| !self.valid(t)) {
                            let job = self.queue.pop_front().expect("it was there");
                            let _ = job.answer.send(Err(DriveError::Stopped));
                            continue;
                        }
                        if job.not_before > now {
                            break;
                        }
                        let mut job = self.queue.pop_front().expect("it was there");
                        job.tried += 1;
                        if job.ticket.is_some() {
                            self.moves += 1;
                        }
                        let (message, payload, wait) = (job.message, job.payload.clone(), job.wait);
                        // One request a round, so that none of them makes the command late.
                        self.turn = Turn::Command;
                        return self.send(What::Job(job), message, &payload, wait);
                    }
                    if self.polling && now >= self.rested {
                        self.turn = Turn::Command;
                        continue;
                    }
                    return true;
                }
            }
        }
    }

    fn send(&mut self, what: What, message: u8, payload: &[u8], wait: Duration) -> bool {
        let hello = message == Question::Hello.message();
        // HELLO is repeated under its own number, so that the session stays the same.
        if !matches!(&what, What::Job(job) if hello && job.tried > 1) {
            self.sequence = self.sequence.wrapping_add(1);
        }
        if hello {
            self.session = 0;
        }
        let at = Instant::now();
        if let (What::Command, Some(hold)) = (&what, &mut self.hold) {
            hold.sent.get_or_insert(at);
            self.moves += 1;
            self.shared.commands.fetch_add(1, SeqCst);
            if let Some(before) = self.commanded.replace(at) {
                self.shared.longest.fetch_max((at - before).as_micros() as u64, SeqCst);
            }
        }
        if message == START && let Some(guard) = &mut self.guard {
            guard.switched_on(at, Duration::from_millis(self.shared.on_for.load(SeqCst)));
        }
        let sent = Sent { what, message, sequence: self.sequence, at, wait };
        let ok = self.write(message, self.sequence, payload);
        self.active = Some(sent);
        ok
    }

    fn write(&mut self, message: u8, sequence: u32, payload: &[u8]) -> bool {
        let frame = Frame { message, role: Role::Request, sequence, session: self.session, payload: payload.to_vec() };
        let ok = (self.input)(&encode(&frame));
        self.tell(Event::Seen { way: Way::Out, message, name: message_name(message), sequence, payload: frame.payload });
        ok
    }

    /// A STOP shares the one under way, unless something that moves the motor has left since: the
    /// answer to come may then be about the time before.
    fn stop(&mut self, answer: Option<SyncSender<Answer>>) {
        self.let_go();
        self.stopped = Some(Instant::now());
        if let Some(urgent) = &mut self.urgent {
            urgent.answers.extend(answer);
            if urgent.moves == self.moves {
                return;
            }
        } else {
            self.urgent = Some(Urgent { sequence: 0, at: Instant::now(), tried: 0, moves: 0, answers: answer.into_iter().collect() });
        }
        self.send_stop();
    }

    fn send_stop(&mut self) {
        self.sequence = self.sequence.wrapping_add(1);
        let (sequence, moves) = (self.sequence, self.moves);
        if let Some(urgent) = &mut self.urgent {
            (urgent.sequence, urgent.at, urgent.moves) = (sequence, Instant::now(), moves);
            urgent.tried += 1;
            self.write(Order::Stop.message(), sequence, &[]);
        }
    }

    // ── Receiving ────────────────────────────────────────────────────────────

    fn take(&mut self, bytes: &[u8]) {
        for frame in self.framer.feed(bytes) {
            if frame.role != Role::Response {
                continue;
            }
            let ours = frame.session == self.session;
            if ours && self.urgent.as_ref().is_some_and(|u| u.sequence == frame.sequence && frame.message == Order::Stop.message()) {
                self.saw(Way::In, frame.message, frame.sequence, &frame.payload);
                self.stop_answered(frame.payload);
                continue;
            }
            let hello = frame.message == Question::Hello.message();
            if self.active.as_ref().is_some_and(|s| s.sequence == frame.sequence && s.message == frame.message) && (ours || hello) {
                if hello {
                    self.session = frame.session;
                }
                self.saw(Way::In, frame.message, frame.sequence, &frame.payload);
                let sent = self.active.take().expect("it was there");
                self.answered(sent, frame.payload);
            } else if let Some(i) = self.late.iter().position(|s| ours && s.sequence == frame.sequence && s.message == frame.message) {
                self.saw(Way::In, frame.message, frame.sequence, &frame.payload);
                let sent = self.late.remove(i);
                self.answered(sent, frame.payload);
            }
        }
        self.shared.damaged.store(self.framer.damaged, SeqCst);
    }

    fn saw(&self, way: Way, message: u8, sequence: u32, payload: &[u8]) {
        self.tell(Event::Seen { way, message, name: message_name(message), sequence, payload: payload.to_vec() });
    }

    fn answered(&mut self, sent: Sent, body: Vec<u8>) {
        let now = Instant::now();
        self.heard = now;
        self.misses = 0;
        let result = body.first().copied();
        if result == Some(BAD_SESSION) && sent.message != Question::Hello.message() { self.forgotten = true; }
        match sent.what {
            What::Command => {
                // It may answer the command before this one.
                if let Some(hold) = &mut self.hold
                    && let Some(first) = hold.sent.filter(|first| !hold.known && sent.at >= *first)
                    && result != Some(BUSY)
                {
                    hold.known = true;
                    let taken = result.is_some_and(|r| r <= 2);
                    let _ = hold.reached.try_send(if taken { Ok(Arrival { sent: first, reached: now }) } else { Err(result_of(&body)) });
                }
            }
            What::Reading => {
                self.rested = now + REST;
                if result == Some(OK)
                    && let Ok(telemetry) = Telemetry::read(&body)
                {
                    // A fault has switched the output off. Clearing it must not bring the old command back.
                    if telemetry.state == "fault" && self.hold.is_some() {
                        self.shared.stops.fetch_add(1, SeqCst);
                        self.let_go();
                    }
                    let wrong = self.guard.as_mut().and_then(|g| g.look(&telemetry, now));
                    if let Some(why) = wrong { self.halt(why); }
                    self.tell(Event::Reading { telemetry, asked: sent.at, came: now });
                }
            }
            What::Job(mut job) => {
                if result == Some(BUSY) && job.tried < ATTEMPTS {
                    job.not_before = now + BUSY_WAIT;
                    self.queue.push_front(job);
                    return;
                }
                // The first question after HELLO starts the round of readings.
                if sent.message != Question::Hello.message() {
                    self.polling = true;
                }
                let _ = job.answer.send(Ok(body));
            }
        }
    }

    fn stop_answered(&mut self, body: Vec<u8>) {
        if body.first() == Some(&BUSY) && self.urgent.as_ref().is_some_and(|u| u.tried < STOP_ATTEMPTS) {
            return;
        }
        if let Some(urgent) = self.urgent.take() {
            for answer in urgent.answers {
                let _ = answer.send(Ok(body.clone()));
            }
        }
    }

    // ── Time ─────────────────────────────────────────────────────────────────

    fn give_up_waiting(&mut self, now: Instant) {
        if self.urgent.as_ref().is_some_and(|u| now >= u.at + QUICK_WAIT) {
            self.lost(Order::Stop.message(), self.urgent.as_ref().map_or(0, |u| u.sequence));
            if self.urgent.as_ref().is_some_and(|u| u.tried < STOP_ATTEMPTS) {
                self.send_stop();
            } else if let Some(urgent) = self.urgent.take() {
                for answer in urgent.answers {
                    let _ = answer.send(Err(DriveError::NoReply));
                }
            }
        }
        while let Some(i) = self.late.iter().position(|s| now >= s.at + s.wait) {
            let sent = self.late.remove(i);
            self.give_up(sent, now);
        }
        if self.active.as_ref().is_some_and(|s| now >= s.at + self.patience_for(s)) {
            let sent = self.active.take().expect("it was there");
            if matches!(&sent.what, What::Job(job) if job.attempts == 1) && now < sent.at + sent.wait {
                self.late.push(sent);
            } else {
                self.give_up(sent, now);
            }
        }
    }

    fn give_up(&mut self, sent: Sent, now: Instant) {
        self.lost(sent.message, sent.sequence);
        self.misses += 1;
        match sent.what {
            What::Command => {}
            What::Reading => self.rested = now,
            What::Job(job) => {
                if job.tried < job.attempts {
                    self.queue.push_front(job);
                } else {
                    let _ = job.answer.send(Err(DriveError::NoReply));
                }
            }
        }
    }

    fn lost(&mut self, message: u8, sequence: u32) {
        self.shared.unanswered.fetch_add(1, SeqCst);
        self.saw(Way::None, message, sequence, &[]);
    }

    /// Whoever set the motor moving must still be there. This thread checks it, because no other is sure to run.
    fn look_after(&mut self, now: Instant) {
        let watched = self.began + Duration::from_micros(self.shared.watched.load(SeqCst));
        if now.saturating_duration_since(watched) < self.patience {
            self.unattended = false;
        } else if !self.unattended {
            self.unattended = true;
            self.shared.stops.fetch_add(1, SeqCst);
            self.stop(None);
            self.tell(Event::Unattended);
        }
        if let Some(why) = self.guard.as_ref().and_then(|g| g.late(now)) { self.halt(why); }
    }

    // ── The end ──────────────────────────────────────────────────────────────

    /// Nobody wants the motor any more. It is told to stop, and the device's own time limit does the rest.
    fn end(&mut self) {
        if self.session != 0 {
            self.stop(None);
            let until = Instant::now() + Duration::from_millis(300);
            while self.urgent.is_some() && Instant::now() < until {
                match self.wait_for_news() {
                    Some(Inbox::Bytes(bytes)) => self.take(&bytes),
                    Some(Inbox::Gone) => break,
                    _ => {}
                }
                if self.urgent.as_ref().is_some_and(|u| Instant::now() >= u.at + QUICK_WAIT) {
                    self.send_stop();
                }
            }
        }
        self.close("ended");
    }

    fn close(&mut self, why: &'static str) {
        self.let_go();
        for sent in self.active.take().into_iter().chain(self.late.drain(..)) {
            if let What::Job(job) = sent.what {
                let _ = job.answer.send(Err(DriveError::Closed));
            }
        }
        for job in self.queue.drain(..) {
            let _ = job.answer.send(Err(DriveError::Closed));
        }
        for answer in self.urgent.take().into_iter().flat_map(|u| u.answers) {
            let _ = answer.send(Err(DriveError::Closed));
        }
        self.tell(Event::Lost(why));
    }
}

/// The word for an answer's result.
pub fn result_of(body: &[u8]) -> String {
    body.first().map_or_else(|| "BAD_RESPONSE".into(), |code| result_name(*code))
}
