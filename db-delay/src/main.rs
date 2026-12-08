//! A TCP proxy that stands in for the network between an app server and its database server.
//! Requests go to MySQL at once. Everything MySQL sends back is held for `DB_DELAY`, so each
//! round trip takes that much longer.

use std::collections::{BTreeMap, HashMap};
use std::io::{self, ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpListener, ToSocketAddrs};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};
use std::{env, fs, thread};

use mio::net::TcpStream;
use mio::{Events, Interest, Poll, Token, Waker};

const NEW_CONNECTION: Token = Token(usize::MAX);
const READY_FILE: &str = "/tmp/ready";

struct Connection {
    app: TcpStream,
    mysql: TcpStream,
    greeted: bool,
    /// When the newest bytes held for the app are due, so that nothing sent later overtakes them.
    last_due: Instant,
}

/// Bytes the app may not have yet. `None` means MySQL closed the connection.
struct Held {
    connection: usize,
    bytes: Option<Vec<u8>>,
}

/// Reads a delay such as "1ms", "0.5ms" or "250us".
fn parse_delay(text: &str) -> Duration {
    let (number, seconds_per_unit) = if let Some(number) = text.strip_suffix("ms") {
        (number, 1e-3)
    } else if let Some(number) = text.strip_suffix("us") {
        (number, 1e-6)
    } else {
        panic!("DB_DELAY must end in ms or us, for example 1ms. It is {text:?}.");
    };
    let number: f64 = number
        .parse()
        .unwrap_or_else(|_| panic!("DB_DELAY must be a number followed by ms or us. It is {text:?}."));

    Duration::from_secs_f64(number * seconds_per_unit)
}

fn resolve(upstream: &str) -> SocketAddr {
    loop {
        if let Some(address) = upstream.to_socket_addrs().ok().and_then(|mut found| found.next()) {
            return address;
        }
        thread::sleep(Duration::from_millis(200));
    }
}

/// Writes all of `bytes` to a non-blocking socket.
fn write_all(stream: &mut TcpStream, mut bytes: &[u8]) -> io::Result<()> {
    while !bytes.is_empty() {
        match stream.write(bytes) {
            Ok(0) => return Err(ErrorKind::WriteZero.into()),
            Ok(written) => bytes = &bytes[written..],
            // The other side's buffer is full, or MySQL is still connecting. Either clears in
            // microseconds, so retrying is simpler than tracking a partial write.
            Err(error) if error.kind() == ErrorKind::WouldBlock => std::hint::spin_loop(),
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

/// Passes everything the app has sent on to MySQL. Returns false once either side has gone away.
fn forward_requests(connection: &mut Connection, buffer: &mut [u8]) -> bool {
    loop {
        match connection.app.read(buffer) {
            Ok(0) => return false,
            Ok(length) => {
                if write_all(&mut connection.mysql, &buffer[..length]).is_err() {
                    return false;
                }
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => return true,
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(_) => return false,
        }
    }
}

fn open_connection(poll: &Poll, id: usize, app: std::net::TcpStream, mysql: SocketAddr) -> io::Result<Connection> {
    let mut app = TcpStream::from_std(app);
    // MySQL speaks first on a new connection, so nothing needs forwarding until this has connected.
    let mut mysql = TcpStream::connect(mysql)?;
    mysql.set_nodelay(true)?;
    poll.registry().register(&mut app, Token(id * 2), Interest::READABLE)?;
    poll.registry().register(&mut mysql, Token(id * 2 + 1), Interest::READABLE)?;

    Ok(Connection {
        app,
        mysql,
        greeted: false,
        last_due: Instant::now(),
    })
}

fn run_worker(mut poll: Poll, new_apps: Receiver<std::net::TcpStream>, mysql: SocketAddr, delay: Duration) -> io::Result<()> {
    let mut events = Events::with_capacity(1024);
    let mut connections: HashMap<usize, Connection> = HashMap::new();
    // In the order the app should receive them: by due time, then by arrival.
    let mut held: BTreeMap<(Instant, u64), Held> = BTreeMap::new();
    let mut next_id = 0;
    let mut arrivals = 0;
    let mut buffer = vec![0; 64 * 1024];

    loop {
        // Timers inside a Docker VM can fire milliseconds late. So while anything is held, poll
        // without waiting and watch the clock, instead of sleeping until the next reply is due.
        let timeout = if held.is_empty() { None } else { Some(Duration::ZERO) };
        if let Err(error) = poll.poll(&mut events, timeout) {
            if error.kind() != ErrorKind::Interrupted {
                return Err(error);
            }
        }

        for event in events.iter() {
            if event.token() == NEW_CONNECTION {
                for app in new_apps.try_iter() {
                    if let Ok(connection) = open_connection(&poll, next_id, app, mysql) {
                        connections.insert(next_id, connection);
                    }
                    next_id += 1;
                }
                continue;
            }

            let id = event.token().0 / 2;
            let Some(connection) = connections.get_mut(&id) else { continue };

            if event.token().0 % 2 == 0 {
                if !forward_requests(connection, &mut buffer) {
                    connections.remove(&id);
                }
                continue;
            }

            loop {
                let bytes = match connection.mysql.read(&mut buffer) {
                    Ok(0) => None,
                    Ok(length) => Some(buffer[..length].to_vec()),
                    Err(error) if error.kind() == ErrorKind::WouldBlock => break,
                    Err(error) if error.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => None,
                };
                let closed = bytes.is_none();

                // The greeting waits twice: once for itself, and once for the TCP handshake. The app
                // completed that handshake with this proxy, so it never waited for MySQL's half of it.
                let wait = if connection.greeted { delay } else { delay * 2 };
                connection.greeted = true;
                connection.last_due = connection.last_due.max(Instant::now() + wait);
                held.insert((connection.last_due, arrivals), Held { connection: id, bytes });
                arrivals += 1;

                if closed {
                    break;
                }
            }
        }

        let now = Instant::now();
        while let Some(next) = held.first_entry() {
            if next.key().0 > now {
                break;
            }
            let Held { connection: id, bytes } = next.remove();
            let delivered = match (connections.get_mut(&id), &bytes) {
                (Some(connection), Some(bytes)) => write_all(&mut connection.app, bytes).is_ok(),
                _ => false,
            };
            if !delivered {
                connections.remove(&id);
            }
        }
    }
}

fn main() -> io::Result<()> {
    let _ = fs::remove_file(READY_FILE);

    let delay = parse_delay(&env::var("DB_DELAY").expect("DB_DELAY must be set"));
    let upstream = env::var("UPSTREAM").expect("UPSTREAM must be set");
    let listener = TcpListener::bind("0.0.0.0:3306")?;
    let mysql = resolve(&upstream);

    // A worker that is holding replies never gives up its core, so one core stays free for
    // accepting connections.
    let worker_count = thread::available_parallelism().map_or(1, |cores| cores.get().saturating_sub(1).max(1));
    let mut workers = Vec::new();
    for _ in 0..worker_count {
        let poll = Poll::new()?;
        let waker = Waker::new(poll.registry(), NEW_CONNECTION)?;
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run_worker(poll, receiver, mysql, delay).expect("worker failed"));
        workers.push((sender, waker));
    }

    println!("Holding replies from {upstream} for {delay:?}, on {worker_count} threads.");
    fs::write(READY_FILE, "")?;

    for (count, app) in listener.incoming().enumerate() {
        let Ok(app) = app else { continue };
        if app.set_nodelay(true).is_err() || app.set_nonblocking(true).is_err() {
            continue;
        }
        let (sender, waker) = &workers[count % worker_count];
        sender.send(app).expect("worker is running");
        waker.wake()?;
    }

    Ok(())
}
