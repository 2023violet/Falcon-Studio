/** What the device's answers mean to the person in front of it. */
import { plain, tx } from './text.js';

export const DEG = 180 / Math.PI;

export const MODES = {
  current: { name: () => tx('电流', 'Current'), unit: 'A', scale: 1, digits: 2 },
  velocity: { name: () => tx('速度', 'Speed'), about: () => tx('负载轻重变了，也尽量保持这个转速。', 'It tries to keep this speed whatever the load.'), unit: 'rad/s', scale: 1, digits: 2 },
  position: { name: () => tx('位置', 'Position'), about: () => tx('转到就停住，推它会顶回来。', 'It goes there and stays, and pushes back when pushed.'), unit: '°', scale: DEG, digits: 1 },
  impedance: { name: () => tx('阻抗', 'Impedance'), about: () => tx('推得越远，顶得越用力。刚度大就硬，阻尼大就不晃。', 'The farther it is pushed, the harder it pushes back. Stiffness makes it hard, damping keeps it from swinging.'), unit: '°', scale: DEG, digits: 1 },
};

const differing = ({ differs = [] }) => differs.slice(0, 4).map((d) => (d.now === null || d.kept === null ? d.name : `${d.name} ${plain(Number(d.now.toPrecision(6)))}${tx('，记的是 ', ', noted ')}${plain(Number(d.kept.toPrecision(6)))}`)).join(tx('；', '; ')) + (differs.length > 4 ? tx(`；共 ${differs.length} 处`, `; ${differs.length} in all`) : '');

const REFUSALS = {
  closed: () => tx('还没有接上电机', 'No motor is connected'),
  'already-open': () => tx('已经接上一台，先断开', 'One is already connected. Disconnect it first'),
  locked: () => tx('这台设备的功率输出锁着，只有固件能解开', 'This device’s power output is locked, and only its firmware can unlock it'),
  fault: () => tx('有故障没清除', 'A fault has not been cleared'),
  calibrating: () => tx('正在标定', 'A calibration is running'),
  'no-commutation': () => tx('还不知道这台电机的极对数和零位，先做标定第 1 步', 'Pole pairs and zero of this motor are unknown. Do calibration step 1 first'),
  'zero-pending': () => tx('设备正在测电流零点，稍等', 'The device is measuring its current zero. One moment'),
  'no-speed-gains': () => tx('速度环还没有参数，先做标定第 3 步“转动惯量”', 'The speed loop has no gains yet. Do calibration step 3, inertia, first'),
  'no-flux': () => tx('还不知道磁链，先做标定第 2 步', 'Flux is unknown. Do calibration step 2 first'),
  'no-model': () => tx('先做标定第 2 步', 'Do calibration step 2 first'),
  'encoder-table-off': () => tx('先在参数里打开“编码器修正开关”', 'Switch the encoder table on in the parameters first'),
  'speed-limit-low': () => tx('转速上限至少要 7.5 rad/s 才能做这一步', 'This step needs a speed limit of at least 7.5 rad/s'),
  'one-pole-pair': () => tx('只有一对极，做不了这一步', 'Not possible with a single pole pair'),
  'not-still': () => tx('转子一直没停稳，没有开始', 'The rotor never came to rest, so nothing started'),
  moving: () => tx('电机还在动，先停止', 'The motor is moving. Stop it first'),
  writing: () => tx('正在写参数', 'Parameters are being written'),
  busy: () => tx('设备正忙，稍后再试', 'The device is busy. Try again shortly'),
  'small-step': () => tx('这一跳太小，淹没在编码器的噪声里，至少要差 0.5 rad/s', 'That step is too small to stand out from the encoder’s noise; use at least 0.5 rad/s'),
  'bad-value': () => tx('这个数值不能用', 'That value cannot be used'),
  'over-current-limit': () => tx('超过电流上限', 'Above the current limit'),
  'over-speed-limit': () => tx('超过转速上限', 'Above the speed limit'),
  'over-position-limit': () => tx('离上电时的位置太远，固件不接受。重启设备会从这里重新计，也可以改大“远程位置指令上限”', 'Too far from where it powered up for the firmware to accept. A restart counts from here again, or raise “remote position cap”'),
  'not-running': () => tx('电机没有在运行', 'The motor is not running'),
  stopped: () => tx('启动途中被停止', 'Stopped while starting'),
  'trial-stopped': () => tx('没做完就停了', 'Stopped before it was finished'),
  'stop-unconfirmed': () => tx('停止命令没有得到确认，请直接断电', 'The stop was not confirmed. Cut the power'),
  'still-faulty': () => tx('故障原因还在，清除不掉', 'The cause is still there, so the fault stays'),
  'no-fault': () => tx('没有故障', 'There is no fault'),
  'no-simulator': () => tx('这台电脑上还没有虚拟电机，先运行 tools/build-virtual.mjs', 'The virtual motor is not built on this computer. Run tools/build-virtual.mjs'),
  'unknown-parameter-table': () => tx('固件的参数表和工作台的不一样，为免写错参数，没有接上', 'The firmware’s parameter table differs from this workbench’s. Not connected, so nothing is written to the wrong place'),
  'no-reply': () => tx('设备没有回答', 'The device did not answer'),
  'host-gone': () => tx('工作台的主机程序没有回应', 'The workbench host is not answering'),
  'no-key': () => tx('工作台重新启动过，请用新的链接打开', 'The workbench was restarted. Open it with the new link'),
  'page-not-listening': () => tx('页面正在重新连接，稍后再试', 'The page is reconnecting. Try again shortly'),
  'not-on-a-board': () => tx('真板上不做这个，只能低速转', 'Not done with a real board, which only turns slowly here'),
  'over-board-speed': () => tx('真板最快只能给 5 rad/s', 'A real board is given 5 rad/s at most'),
  'not-locked': () => tx('演练只在固件锁着时做', 'A rehearsal is for locked firmware only'),
  'no-board': () => tx('启动工作台时没有允许真板', 'The workbench was not started with a real board'),
  'no-device': (a) => tx(`打不开：${a.detail ?? ''}`, `Cannot be opened: ${a.detail ?? ''}`),
  'board-differs': (a) => tx(`板子和记下的不一样，没有接上。不同的是：${differing(a)}`, `The board is not what was noted, so it was not connected. It differs in ${differing(a)}`),
  'board-unsaved': () => tx('板子里有没保存的改动，说不清是谁改的。给板子重新上电再接', 'The board holds changes nobody saved. Restart it, then connect'),
  'board-unknown': () => tx('这块板还没有在锁定固件下接过，先那样接一次', 'This board has not been seen with locked firmware yet. Connect it that way first'),
  'board-record': (a) => tx(`记着这块板的文件读写不了：${a.detail ?? ''}`, `The file about this board cannot be read or written: ${a.detail ?? ''}`),
  'limits-not-taken': (a) => tx(`限值没有写进去（${a.name}），没有启动`, `A limit was not taken (${a.name}), so nothing started`),
  unsaved: () => tx('有改动还没保存到设备，先保存或重启设备', 'Changes are not saved to the device. Save them or restart it first'),
  updating: () => tx('正在换固件，等它装完', 'The firmware is being changed. Wait until it is in'),
  'not-firmware': () => tx('这不是给工作台装的固件文件', 'This is not a firmware file for the workbench'),
  'other-board': () => tx('这是别的板子的固件', 'This firmware is for another board'),
  'drive-firmware': () => tx('这是能让电机通电的驱动版，只能用调试器装', 'This firmware can drive a motor and goes in with a debugger only'),
  'damaged-firmware': () => tx('文件不完整或损坏了，重新拿一份', 'The file is incomplete or damaged. Get another copy'),
  'too-big': () => tx('固件太大，设备里放不下', 'The firmware is too big for the device'),
  'other-address': () => tx('这份固件是按别的存放位置做的，在这台设备上跑不起来', 'This firmware was built for another place in memory and would not run here'),
  'other-boot-loader': () => tx('设备里的升级程序和工作台不配套', 'The device’s boot loader does not go with this workbench'),
  'no-boot-loader': () => tx('设备里现在的固件还没有升级功能，第一次要用调试器装', 'The firmware in the device cannot be changed this way yet. The first time takes a debugger'),
  'same-firmware': () => tx('这就是设备里现在的这份，不用装', 'This is the one already in the device'),
  'older-firmware': () => tx('这是更旧的版本，要先确认', 'This one is older and has to be confirmed first'),
  'not-kept': (a) => tx(`备份没有存成，所以没有开始：${a.detail ?? ''}`, `The copy could not be kept, so nothing was begun: ${a.detail ?? ''}`),
  'has-firmware': () => tx('这台电机里有能用的固件，先接上它', 'This motor has a working firmware. Connect it first'),
  'no-firmware': () => tx('这台电机里没有能运行的固件', 'This motor has no firmware that can run'),
  'firmware-refused': () => tx('设备核对后没有接受这份固件', 'The device checked the firmware and did not take it'),
  flash: () => tx('设备写不进自己的存储', 'The device could not write its own storage'),
  'does-not-start': () => tx('固件写进去了，但没有启动', 'The firmware is in but did not start'),
  'other-firmware': () => tx('启动的不是刚装的那份', 'What started is not what was put in'),
  interrupted: () => tx('装到一半断开了', 'It broke off halfway'),
  'proposal-open': () => tx('已有一份提案在等人看', 'Another proposal is waiting for a person'),
};
const RESULTS = {
  INVALID_ARGUMENT: () => tx('数值超出范围，或和别的限值冲突', 'Out of range, or in conflict with another limit'),
  BAD_STATE: () => tx('设备现在的状态不允许', 'Not allowed in the device’s present state'),
  NOT_SUPPORTED: () => tx('这个固件不支持', 'Not supported by this firmware'),
  NOT_CALIBRATED: () => tx('还没有标定', 'Not calibrated yet'),
  OUTPUT_LOCKED: () => tx('功率输出锁着', 'The power output is locked'),
  BUSY: () => tx('设备正忙', 'The device is busy'),
  REJECTED: () => tx('控制程序拒绝了', 'The control step rejected it'),
  CANCELLED: () => tx('被停止或故障取消', 'Cancelled by a stop or a fault'),
  UNKNOWN: () => tx('没有收到结果，以读回值为准', 'No result arrived. Trust the value read back'),
};
export const resultText = (result) => RESULTS[result]?.() ?? result;
export const refusalText = ({ reason, result, ...more }) => (reason === 'device' && result ? tx(`设备拒绝了：${resultText(result)}`, `The device refused: ${resultText(result)}`) : REFUSALS[reason]?.(more) ?? tx(`没有成功（${reason}）`, `It did not work (${reason})`));

const FAULTS = {
  COMMAND_TIMEOUT: [() => tx('指令中断', 'Command stream stopped'), () => tx('在指令有效时间内没有收到新指令。检查线缆，或电脑是否卡顿。', 'No new command arrived within the lease. Check the cable, or whether this computer stalled.')],
  SAMPLE_TIMEOUT: [() => tx('采样中断', 'Samples stopped'), () => tx('电流或角度没有按时到达控制程序。检查编码器接线。', 'Current or angle did not reach the control step in time. Check the encoder wiring.')],
  SAMPLE_INVALID: [() => tx('采样无效', 'Invalid sample'), () => tx('读到的电流或角度不合理。检查编码器磁铁和接线。', 'A current or angle reading made no sense. Check the encoder magnet and wiring.')],
  FAST_HEARTBEAT: [() => tx('控制程序停了', 'Control step stopped'), () => tx('电流环没有按时执行，常跟在采样故障后面。', 'The current loop missed its time. Often follows a sampling fault.')],
  FOREGROUND_HEARTBEAT: [() => tx('主程序停了', 'Main program stopped'), () => tx('主程序没有按时执行，保存参数时可能出现。', 'The main program missed its time. It can happen while saving parameters.')],
  OVER_CURRENT: [() => tx('过流', 'Over-current'), () => tx('某一相的电流超过关断值。检查绕组是否短路，或电流环是否太猛。', 'A phase exceeded the trip current. Check for a shorted winding or an aggressive current loop.')],
  OVER_VOLTAGE: [() => tx('过压', 'Over-voltage'), () => tx('母线电压太高，常见于快速刹车时的回馈。', 'The bus voltage is too high, often from regeneration during hard braking.')],
  UNDER_VOLTAGE: [() => tx('欠压', 'Under-voltage'), () => tx('母线电压太低。检查电源和线径。', 'The bus voltage is too low. Check the supply and the wiring.')],
  OVER_SPEED: [() => tx('超速', 'Over-speed'), () => tx('转速超过关断值。电流模式没有负载时最容易发生。', 'The speed passed the trip value. Most likely in current mode without a load.')],
  SUSTAINED_CURRENT: [() => tx('大电流太久', 'High current for too long'), () => tx('电流一直贴着上限。负载可能太重，或换相参数不对。', 'The current stayed at its limit. The load may be too heavy, or the commutation wrong.')],
  STALL: [() => tx('堵转', 'Stall'), () => tx('电流到了上限，转子却没有动。检查是否卡住，或编码器是否停更。', 'The current is at its limit but the rotor does not move. Check for a jam or a frozen encoder.')],
  TRACKING_DIVERGENCE: [() => tx('跟不上指令', 'Could not follow'), () => tx('用尽电流，速度误差仍没有缩小。检查负载、换相参数和编码器。', 'The speed error did not shrink at full current. Check load, commutation and encoder.')],
  DRIVER_FAULT: [() => tx('驱动芯片报故障', 'Driver chip fault'), () => tx('驱动芯片自己关断了：过流、电源太低或过热。', 'The driver chip switched itself off: over-current, low supply or heat.')],
  OVER_TEMPERATURE_FET: [() => tx('功率管过热', 'Power stage too hot'), () => tx('先让它凉下来。测温传感器断线也会报这个。', 'Let it cool down. A broken temperature sensor reports this too.')],
  OVER_TEMPERATURE_MOTOR: [() => tx('电机过热', 'Motor too hot'), () => tx('先让它凉下来。测温传感器断线也会报这个。', 'Let it cool down. A broken temperature sensor reports this too.')],
  OVERLOAD: [() => tx('长时间过载', 'Overload'), () => tx('发热估算超过允许值，等它降下来再清除。', 'The estimated heating passed its limit. Wait for it to fall before clearing.')],
};
// The firmware clears these on request once the cause is gone; every other one needs a restart.
const CLEARABLE = new Set(['COMMAND_TIMEOUT', 'OVER_CURRENT', 'OVER_VOLTAGE', 'UNDER_VOLTAGE', 'OVER_SPEED', 'SUSTAINED_CURRENT', 'STALL', 'TRACKING_DIVERGENCE', 'DRIVER_FAULT', 'OVER_TEMPERATURE_FET', 'OVER_TEMPERATURE_MOTOR', 'OVERLOAD']);
export const canClear = (codes) => codes.every((code) => CLEARABLE.has(code));
export const faultName = (code) => FAULTS[code]?.[0]() ?? code;
export const faultHelp = (code) => FAULTS[code]?.[1]() ?? tx('固件内部的保护，记下代码后重启设备。', 'An internal firmware guard. Note the code and restart the device.');

const short = (value, digits) => plain(Number(value.toFixed(digits)));
export const targetText = (mode, values) => ({
  current: () => tx(`输出 ${short(values.at(-1), 2)} A`, `Put out ${short(values.at(-1), 2)} A`),
  velocity: () => tx(`以 ${short(values[0], 2)} rad/s 匀速转`, `Turn at ${short(values[0], 2)} rad/s`),
  position: () => tx(`停在 ${short(values[0] * DEG, 1)}°`, `Hold ${short(values[0] * DEG, 1)}°`),
  impedance: () => tx(`像弹簧一样停在 ${short(values[0] * DEG, 1)}°`, `Hold ${short(values[0] * DEG, 1)}° like a spring`),
}[mode]?.() ?? '');

/** Why the workbench tells a motor to stop without being asked. That it has stopped is known only later. */
export const HALTS = {
  'time-up': () => tx('时间到', 'Time is up'), 'over-speed': () => tx('转得太快', 'Too fast'), 'over-current': () => tx('电流太大', 'Too much current'),
  stuck: () => tx('有电流却不转', 'Current but no motion'), 'no-readings': () => tx('读数断了', 'No readings'),
};
export const ENDINGS = {
  stopped: () => tx('手动停止', 'Stopped by hand'), finished: () => tx('做完', 'Finished'), fault: () => tx('故障停机', 'Fault'), failed: () => tx('没有成功', 'Failed'),
  'link-lost': () => tx('连接断开', 'Connection lost'), disconnect: () => tx('断开前停止', 'Stopped to disconnect'), 'page-gone': () => tx('页面关闭，自动停止', 'Page closed, so it stopped'), 'time-up': () => tx('到时自动停', 'Time was up'), ...Object.fromEntries(['over-speed', 'over-current', 'stuck', 'no-readings'].map((why) => [why, () => tx(`${HALTS[why]()}，工作台停了它`, `${HALTS[why]()}, stopped by the workbench`)])),
  'trial-failed': () => tx('试动没做完', 'Trial not finished'),
};

export const unitText = (unit) => unit.replaceAll('*', '·').replaceAll('^2', '²').replace(/^C$/, '°C').replace(/^us$/, 'µs').replace(/^ohm$/, 'Ω');

export function clockText(at) {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString(tx('zh-CN', 'en-GB'), { hour12: false });
  return today ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}
