//! Against the firmware's own simulator. Run with FALCON_SIMULATOR set to it:
//! cargo test --test virtual_motor -- --ignored

use std::path::PathBuf;
use std::time::{Duration, Instant};

use falcon::device::Device;
use falcon::link::Counts;
use falcon::parameters::Value;
use falcon::virtual_motor::VirtualMotor;

fn motor(arguments: &[&str]) -> VirtualMotor {
    let simulator = PathBuf::from(std::env::var_os("FALCON_SIMULATOR").expect("FALCON_SIMULATOR names the simulator"));
    VirtualMotor::start(&simulator, arguments).unwrap()
}

#[test]
#[ignore = "needs the simulator"]
fn everything_is_read_and_nothing_moves() {
    let mut device = Device::open(motor(&[])).unwrap();
    let all = device.parameters().unwrap();
    assert_eq!(all.len(), device.table().parameters.len());
    assert!(all.iter().all(|(_, value)| value.is_some()), "a parameter was refused");
    let value = |name: &str| all.iter().find(|(p, _)| p.name == name).unwrap().1.unwrap();
    assert!(matches!(value("velocity-limit"), Value::F32(v) if v > 0.0));

    let mut last = 0;
    for _ in 0..100 {
        let now = device.telemetry().unwrap();
        assert_eq!((now.state.as_str(), now.output_off), ("disabled", true));
        assert!(now.uptime_us > last, "device time stands still");
        last = now.uptime_us;
    }
    assert_eq!(device.fault_snapshot().unwrap(), None);
    assert_eq!(Counts { asked: 0, ..device.counts() }, Counts::default());
}

#[test]
#[ignore = "needs the simulator"]
fn a_fault_is_passed_on_by_name_and_stays_after_its_cause_is_gone() {
    let mut device = Device::open(motor(&["--driver-fault-us", "300000,600000"])).unwrap();
    let until = Instant::now() + Duration::from_secs(5);
    while device.telemetry().unwrap().state != "fault" {
        assert!(Instant::now() < until, "the fault never showed");
    }
    std::thread::sleep(Duration::from_millis(500));
    let now = device.telemetry().unwrap();
    assert_eq!((now.state.as_str(), now.faults), ("fault", vec!["DRIVER_FAULT".to_string()]));
}
