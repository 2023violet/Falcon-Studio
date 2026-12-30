//! Another firmware for a virtual motor: the firmware's own simulator, which starts with the firmware's own
//! boot loader when it is given `--program`, a file in place of the flash. The simulator runs its own
//! program whatever is put in, and takes over version and build only.

mod common;

use common::*;
use falcon::session::{Install, Refusal, Source, To};
use serde_json::{Map, Value as Json, json};

fn crc(bytes: &[u8]) -> u32 {
    bytes.as_chunks::<4>().0.iter().fold(u32::MAX, |crc, w| (0..32).fold(crc ^ u32::from_le_bytes(*w), |c, _| if c >> 31 == 1 { (c << 1) ^ 0x04c1_1db7 } else { c << 1 }))
}

/// A file that says it is a firmware, and is none.
fn made_up(version: [u8; 3], kind: u8) -> Vec<u8> {
    let mut b = vec![0u8; 4096];
    b[..8].copy_from_slice(&[0, 0x80, 0, 0x20, 1, 0x10, 0, 8]);
    b[0x170..0x180].copy_from_slice(&[0x46, 0x46, 0x55, 0x31, 1, 0, 1, kind, version[2], version[1], version[0], 0, 0, 0x10, 0, 0]);
    let sum = crc(&b);
    b.extend(sum.to_le_bytes());
    b
}

fn install(bench: &Bench, image: Vec<u8>, older: bool) -> Result<Map<String, Json>, Refusal> {
    bench.session.update(Install { image, older, kept: bench.flash.with_file_name("kept"), source: None })
}

#[test]
#[ignore = "needs the simulator"]
fn a_firmware_is_not_put_in_before_everything_is_in_order() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let why = |answer: Result<Map<String, Json>, Refusal>| answer.unwrap_err().reason;
    assert_eq!(why(install(&bench, vec![1; 9000], false)), "not-firmware");
    assert_eq!(why(install(&bench, made_up([2, 1, 0], 2), false)), "drive-firmware");
    assert_eq!(why(install(&bench, made_up([1, 9, 9], 1), false)), "older-firmware");
    let facts = bench.session.inspect(made_up([1, 9, 9], 1)).unwrap();
    assert_eq!((&facts["firmware"], &facts["older"], &facts["same"], &facts["locked"]), (&json!("1.9.9"), &json!(true), &json!(false), &json!(true)));

    let change = |v: f64| bench.session.write(json!({ "velocity-limit": v }).as_object().unwrap()).unwrap();
    change(150.0);
    assert_eq!(why(install(&bench, made_up([2, 1, 0], 1), false)), "unsaved");
    change(200.0);
    bench.start(falcon::messages::Mode::Velocity, &[5.0]);
    assert_eq!(why(install(&bench, made_up([2, 1, 0], 1), false)), "moving");
    bench.session.stop("stopped").unwrap();
    assert_eq!(bench.view()["phase"], "open");
    assert!(!bench.flash.with_file_name("kept").exists(), "nothing was begun");
}

#[test]
#[ignore = "needs the simulator"]
fn a_device_without_a_boot_loader_keeps_its_firmware_and_its_settings() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let before = bench.view();
    let why = install(&bench, made_up([2, 1, 0], 1), false).unwrap_err();
    assert_eq!((why.reason.as_str(), &why.more["erased"]), ("no-boot-loader", &json!(false)), "{:?}", why.more);
    let view = bench.view();
    assert_eq!((&view["phase"], &view["update"]["failure"], &view["update"]["running"]), (&json!("closed"), &json!("no-boot-loader"), &json!(false)));
    let kept = std::fs::read_dir(bench.flash.with_file_name("kept")).unwrap().next().unwrap().unwrap().path();
    let kept: Json = serde_json::from_str(&std::fs::read_to_string(kept).unwrap()).unwrap();
    assert_eq!(kept["values"]["velocity-kp"], before["values"]["velocity-kp"]);
    for (name, was) in before["tables"].as_object().unwrap() {
        let list = |v: &Json| v.as_array().unwrap().iter().map(|n| n.as_f64().unwrap()).collect::<Vec<_>>();
        let (kept, was) = (list(&kept["tables"][name]), list(was));
        // Reading a number from JSON may change its last digit.
        assert!(!was.is_empty() && kept.len() == was.len() && kept.iter().zip(&was).all(|(a, b)| (a - b).abs() < 1e-12), "{name} is kept");
    }
    bench.session.connect(bench.source(&[])).unwrap();
    let after = bench.view();
    assert_eq!(after["values"]["velocity-kp"], before["values"]["velocity-kp"]);
    assert!(after["tables"] == before["tables"], "the corrections are the same");
    assert_eq!(after["update"], Json::Null, "a new connection is not about the last update");
    // Without somebody having seen what is there, a firmware that runs is not replaced.
    bench.session.disconnect().unwrap();
    // Refused before its port is even looked for.
    let board = Source { to: To::Board { port: "no such port".into(), kept: bench.flash.with_file_name("board") }, about: Map::new() };
    let board = Install { image: made_up([2, 1, 0], 1), older: false, kept: bench.flash.with_file_name("kept"), source: Some(board) };
    assert_eq!(bench.session.update(board).unwrap_err().reason, "not-on-a-board");
    let blind = Install { image: made_up([2, 1, 0], 1), older: false, kept: bench.flash.with_file_name("kept"), source: Some(bench.source(&[])) };
    assert_eq!(bench.session.update(blind).unwrap_err().reason, "has-firmware");
}

/// With the firmware 2.1.0 in it, and a boot loader. Its file is beside its storage.
fn with_boot_loader() -> (Bench, String) {
    let flash = calibrated_flash();
    let program = flash.with_file_name("firmware").to_str().unwrap().to_string();
    std::fs::write(&program, made_up([2, 1, 0], 1)).unwrap();
    let bench = Bench::connected(flash, &["--program", &program]);
    assert!(bench.view()["device"]["build"].is_string(), "this simulator has no boot loader: build it from a firmware that has one (apps/workbench/README.md)");
    (bench, program)
}

#[test]
#[ignore = "needs the simulator"]
fn a_firmware_goes_in_through_the_boot_loader_and_leaves_the_settings_alone() {
    let (bench, program) = with_boot_loader();
    // A run widens the time limit for commands in memory, which is no setting.
    bench.start(falcon::messages::Mode::Velocity, &[5.0]);
    bench.session.stop("stopped").unwrap();
    until("the output is off", 5, || bench.state() == "disabled" && bench.view()["run"].is_null());
    let new = made_up([2, 1, 1], 1);
    install(&bench, new.clone(), false).unwrap();
    let view = bench.view();
    assert_eq!((&view["phase"], &view["device"]["firmware"], &view["update"]["differs"]), (&json!("open"), &json!("2.1.1"), &json!([])));
    assert_eq!(view["device"]["build"], json!(format!("{:08x}", u32::from_le_bytes(*new.last_chunk().unwrap()))));
    assert_eq!(bench.state(), "disabled");
    assert_eq!(std::fs::read(&program).unwrap()[..new.len()], new[..]);
    assert_eq!(install(&bench, new, false).unwrap_err().reason, "same-firmware");
    install(&bench, made_up([2, 0, 9], 1), true).unwrap();
    assert_eq!((&bench.view()["device"]["firmware"], &bench.view()["update"]["differs"]), (&json!("2.0.9"), &json!([])));
}

#[test]
#[ignore = "needs the simulator"]
fn a_power_cut_or_a_bad_flash_at_any_moment_is_mended_by_putting_it_in_again() {
    let new = made_up([2, 1, 1], 1);
    // The first sector goes first and is written last: 4 erased besides it, 1025 words in all.
    for (option, at) in [("--update-cut", 1), ("--update-cut", 2), ("--update-cut", 500), ("--update-cut", 1000), ("--update-fail", 1), ("--update-fail", 600), ("--update-fail", 1030)] {
        let (bench, program) = with_boot_loader();
        let tables = bench.view()["tables"].clone();
        bench.session.disconnect().unwrap();
        bench.session.connect(bench.source(&["--program", &program, option, &at.to_string()])).unwrap();
        let why = install(&bench, new.clone(), false).unwrap_err();
        assert_eq!((why.reason.as_str(), &why.more["erased"]), (if option == "--update-cut" { "interrupted" } else { "flash" }, &json!(true)), "{option} {at}: {:?}", why.more);
        // The power comes back.
        let source = bench.source(&["--program", &program]);
        assert_eq!(bench.session.connect(source.clone()).unwrap_err().reason, "no-firmware", "{option} {at}");
        bench.session.update(Install { image: new.clone(), older: false, kept: bench.flash.with_file_name("kept"), source: Some(source) }).unwrap_or_else(|why| panic!("{option} {at}: {} {:?}", why.reason, why.more));
        let view = bench.view();
        assert_eq!((&view["phase"], &view["device"]["firmware"]), (&json!("open"), &json!("2.1.1")), "{option} {at}");
        assert!(view["tables"] == tables, "{option} {at}: the corrections are the same");
    }
}
