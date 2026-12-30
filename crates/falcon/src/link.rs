//! One question at a time over one connection. All questions only read, so a lost one is asked again.

use std::io;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::messages::{BUSY, OK, Question, Short, result_name};
use crate::wire::{Frame, Framer, Role, encode};

/// A byte connection to one device.
pub trait Port {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()>;
    /// What has come in, waiting about `wait` or less for the first byte. Empty means nothing came
    /// yet; an error means the connection is gone.
    fn read(&mut self, wait: Duration) -> io::Result<Vec<u8>>;
}

#[derive(Debug)]
pub enum AskError {
    /// The connection is gone.
    Closed(io::Error),
    /// No answer, although asked several times.
    Silent,
    /// The device answered no, in its own word.
    Refused(String),
    /// The answer is shorter than its layout.
    Short,
}

impl std::fmt::Display for AskError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AskError::Closed(e) => write!(f, "the connection is gone ({e})"),
            AskError::Silent => write!(f, "the device does not answer"),
            AskError::Refused(why) => write!(f, "the device refused: {why}"),
            AskError::Short => write!(f, "the device's answer is shorter than expected"),
        }
    }
}

impl std::error::Error for AskError {}

impl From<Short> for AskError {
    fn from(_: Short) -> Self {
        AskError::Short
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Counts {
    pub asked: u64,
    /// Asked, and no answer came in time.
    pub unanswered: u64,
    /// Whole frames that answer nothing now waited for, such as one that came too late.
    pub stray: u64,
    /// Frames that arrived damaged.
    pub damaged: u64,
}

const ATTEMPTS: u32 = 4;
/// The longest answer takes about 15 ms at 115200 baud.
const REPLY_WAIT: Duration = Duration::from_millis(250);
/// BUSY means the question met the control step's own update.
const BUSY_WAIT: Duration = Duration::from_millis(3);

pub struct Link<P> {
    port: P,
    framer: Framer,
    sequence: u32,
    session: u32,
    counts: Counts,
    reply_wait: Duration,
}

impl<P: Port> Link<P> {
    pub fn new(port: P) -> Self {
        // The firmware asks for a first number that differs from one connection to the next.
        let sequence = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |t| t.subsec_nanos() ^ t.as_secs() as u32);
        Link { port, framer: Framer::default(), sequence, session: 0, counts: Counts::default(), reply_wait: REPLY_WAIT }
    }

    pub fn counts(&self) -> Counts {
        Counts { damaged: self.framer.damaged, ..self.counts }
    }

    /// The body of the answer, result byte first.
    pub fn ask(&mut self, question: &Question) -> Result<Vec<u8>, AskError> {
        let hello = *question == Question::Hello;
        let mut busy = false;
        for attempt in 0..ATTEMPTS {
            if attempt == 0 || !hello {
                // HELLO is repeated under its own number, so that the session stays the same.
                self.sequence = self.sequence.wrapping_add(1);
            }
            let frame = Frame {
                message: question.message(),
                role: Role::Request,
                sequence: self.sequence,
                session: if hello { 0 } else { self.session },
                payload: question.payload(),
            };
            self.counts.asked += 1;
            self.port.write(&encode(&frame)).map_err(AskError::Closed)?;
            let Some(answer) = self.answer_to(&frame)? else {
                self.counts.unanswered += 1;
                busy = false;
                continue;
            };
            if hello {
                self.session = answer.session;
            }
            match answer.payload.first() {
                None => return Err(AskError::Short),
                Some(&OK) => return Ok(answer.payload),
                Some(&BUSY) => {
                    busy = true;
                    std::thread::sleep(BUSY_WAIT);
                }
                Some(&code) => return Err(AskError::Refused(result_name(code))),
            }
        }
        Err(if busy { AskError::Refused(result_name(BUSY)) } else { AskError::Silent })
    }

    /// The body of the answer to a request that may be sent several times, whatever it says. Only for
    /// [`crate::update`]: everything else here has no way to change the device.
    pub(crate) fn request(&mut self, message: u8, payload: &[u8], in_session: bool, attempts: u32) -> Result<Vec<u8>, AskError> {
        let session = if in_session { self.session } else { 0 };
        for _ in 0..attempts {
            self.sequence = self.sequence.wrapping_add(1);
            let frame = Frame { message, role: Role::Request, sequence: self.sequence, session, payload: payload.to_vec() };
            self.counts.asked += 1;
            self.port.write(&encode(&frame)).map_err(AskError::Closed)?;
            match self.answer_to(&frame)? {
                Some(answer) if answer.payload.is_empty() => return Err(AskError::Short),
                Some(answer) => {
                    if message == Question::Hello.message() { self.session = answer.session; }
                    return Ok(answer.payload);
                }
                None => self.counts.unanswered += 1,
            }
        }
        Err(AskError::Silent)
    }

    pub(crate) fn wait_for_answers(&mut self, longest: Duration) {
        self.reply_wait = longest;
    }

    fn answer_to(&mut self, asked: &Frame) -> Result<Option<Frame>, AskError> {
        let until = Instant::now() + self.reply_wait;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let bytes = self.port.read(left).map_err(AskError::Closed)?;
            let mut answer = None;
            for frame in self.framer.feed(&bytes) {
                let fits = frame.role == Role::Response
                    && frame.message == asked.message
                    && frame.sequence == asked.sequence
                    && (asked.session == 0 || frame.session == asked.session);
                if fits && answer.is_none() { answer = Some(frame) } else { self.counts.stray += 1 }
            }
            if answer.is_some() {
                return Ok(answer);
            }
            if left.is_zero() {
                return Ok(None);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wire::decode;
    use std::collections::VecDeque;

    /// Answers each request with what the script says.
    struct Scripted<F> {
        script: F,
        asked: Vec<Frame>,
        waiting: VecDeque<Vec<u8>>,
    }

    impl<F: FnMut(usize, &Frame) -> Vec<Vec<u8>>> Port for &mut Scripted<F> {
        fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
            let frame = decode(&bytes[..bytes.len() - 1]).unwrap();
            self.waiting.extend((self.script)(self.asked.len(), &frame));
            self.asked.push(frame);
            Ok(())
        }
        fn read(&mut self, wait: Duration) -> io::Result<Vec<u8>> {
            Ok(self.waiting.pop_front().unwrap_or_else(|| { std::thread::sleep(wait); Vec::new() }))
        }
    }

    fn scripted<F: FnMut(usize, &Frame) -> Vec<Vec<u8>>>(script: F) -> Scripted<F> {
        Scripted { script, asked: Vec::new(), waiting: VecDeque::new() }
    }

    fn quick<P: Port>(port: P) -> Link<P> {
        Link { reply_wait: Duration::from_millis(15), ..Link::new(port) }
    }

    fn answer(to: &Frame, payload: &[u8]) -> Frame {
        Frame { role: Role::Response, session: 9, payload: payload.to_vec(), ..to.clone() }
    }

    #[test]
    fn a_lost_question_is_asked_again_and_a_late_answer_is_not_taken_for_the_new_one() {
        let mut first = None;
        let mut port = scripted(|n, asked| match n {
            0 => { first = Some(asked.clone()); vec![] }
            _ => vec![encode(&answer(first.as_ref().unwrap(), &[0, 1])), encode(&answer(asked, &[0, 2]))],
        });
        let mut link = quick(&mut port);
        link.session = 9;
        assert_eq!(link.ask(&Question::Telemetry).unwrap(), [0, 2]);
        assert_eq!(link.counts(), Counts { asked: 2, unanswered: 1, stray: 1, damaged: 0 });
        assert_ne!(port.asked[0].sequence, port.asked[1].sequence);
    }

    #[test]
    fn hello_is_repeated_under_the_same_number_and_its_session_is_used_from_then_on() {
        let mut port = scripted(|n, asked| if n == 0 { vec![] } else { vec![encode(&answer(asked, &[0]))] });
        let mut link = quick(&mut port);
        link.ask(&Question::Hello).unwrap();
        link.ask(&Question::Telemetry).unwrap();
        assert_eq!(port.asked[0], port.asked[1]);
        assert_eq!((port.asked[1].session, port.asked[2].session), (0, 9));
    }

    #[test]
    fn answers_of_another_session_or_damaged_ones_are_never_used() {
        let mut port = scripted(|_, asked| {
            let mut hurt = encode(&answer(asked, &[0, 7]));
            hurt[8] ^= 1;
            vec![hurt, encode(&Frame { session: 8, ..answer(asked, &[0, 7]) })]
        });
        let mut link = quick(&mut port);
        link.session = 9;
        assert!(matches!(link.ask(&Question::Telemetry), Err(AskError::Silent)));
        assert_eq!(link.counts(), Counts { asked: 4, unanswered: 4, stray: 4, damaged: 4 });
    }

    #[test]
    fn busy_is_asked_again_and_any_other_refusal_is_passed_on() {
        let mut port = scripted(|n, asked| vec![encode(&answer(asked, if n < 2 { &[BUSY] } else { &[7] }))]);
        let mut link = quick(&mut port);
        link.session = 9;
        assert!(matches!(link.ask(&Question::Parameter(1)), Err(AskError::Refused(why)) if why == "INVALID_ARGUMENT"));
        assert_eq!(port.asked.len(), 3);
    }
}
