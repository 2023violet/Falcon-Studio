/** Chinese names for the firmware's parameters, and the groups an engineer looks them up by. */
export const NAMES = {
  'rx-budget': '每轮处理的串口帧数', 'remote-current-cap': '远程电流指令上限', 'remote-position-cap': '远程位置指令上限',
  'pole-pairs': '极对数', 'electrical-offset': '电角度零位', 'velocity-limit-ro': '启动时的转速上限',
  'boot-configuration': '启动配置', 'calibration-input': '启动标定输入', 'calibration-rejection': '启动标定被拒原因',
  'admission-failure': '启动配置未通过原因', 'supply-id': '标定来源编号', 'review-id': '标定复核编号',
  'phase-a-offset': 'A 相电流零点', 'phase-b-offset': 'B 相电流零点', 'phase-c-offset': 'C 相电流零点',
  'encoder-cpr': '编码器每圈计数', 'runtime-direction': '运行时编码器方向', 'source-direction': '编码器来源方向', 'calibration-direction': '标定方向',
  'measurement-qualified': '电流测量是否可信', 'store-state': '存储状态', 'store-loaded-sequence': '开机载入的记录序号',
  'store-stored-sequence': '最新保存的记录序号', 'store-calibration': '是否恢复了保存的标定',
  'tuning-revision': '控制参数版本', 'tuning-result': '上次写入结果', 'tuning-sequence': '上次写入序号',
  'current-kp-d': '电流环 d 轴比例', 'current-kp-q': '电流环 q 轴比例', 'current-ki-d': '电流环 d 轴积分', 'current-ki-q': '电流环 q 轴积分',
  'current-limit': '电流矢量上限', 'velocity-kp': '速度环比例', 'velocity-ki': '速度环积分', 'position-kp': '位置环比例',
  'velocity-limit': '转速上限', 'iq-limit': 'q 轴电流上限', 'command-lease-us': '指令有效时间',
  'model-rs': '相电阻', 'model-ld': 'd 轴电感', 'model-lq': 'q 轴电感', 'model-flux': '磁链', 'model-kt': '转矩常数',
  'model-inertia': '转动惯量', 'model-damping': '阻尼', 'dead-time-comp': '死区补偿电压',
  'commutation-valid': '换相参数是否有效', 'commutation-source': '换相参数来源', 'adc-zero-state': '电流零点状态',
  'coast-status': '滑行检查状态', 'coast-flux': '滑行测得磁链', 'coast-angle-error': '滑行测得角度误差', 'driven-flux': '驱动测得磁链',
  'dead-time-v': '测得的死区电压', 'rated-current': '额定电流', 'peak-current': '峰值电流', 'max-speed': '电机最高转速', 'gear-ratio': '减速比',
  'current-bandwidth': '电流环带宽', accel: '加速度', decel: '减速度', 'velocity-bandwidth': '速度环带宽', 'inertia-travel': '惯量标定行程',
  'trip-overcurrent': '过流关断', 'trip-overvoltage': '过压关断', 'trip-undervoltage': '欠压关断', 'trip-overspeed': '超速关断',
  'trip-sustained-ms': '持续大电流关断时间', 'trip-stall-ms': '堵转关断时间', 'trip-divergence-ms': '跟踪失败关断时间',
  'fet-temperature': '功率管温度', 'can-node-id': 'CAN 节点号', 'can-master-id': 'CAN 主机号', 'can-bitrate': 'CAN 速率',
  'can-heartbeat-ms': 'CAN 心跳周期', 'output-zero': '输出轴零点', 'can-estimates-ms': 'CAN 反馈周期', 'can-status': 'CAN 状态', 'raw-faults': '故障位',
  'can-protocol': 'CAN 协议', 'mit-p-max': 'MIT 位置量程', 'mit-v-max': 'MIT 速度量程', 'mit-t-max': 'MIT 力矩量程', 'mit-kp-max': 'MIT 刚度量程',
  'mit-kd-max': 'MIT 阻尼量程', 'mit-reply-format': 'MIT 回复格式', 'thermal-tau': '发热时间常数', 'i2t-load': '发热负载', 'thermal-current-limit': '发热后的电流上限',
  'fet-ntc-enable': '功率管测温开关', 'fet-derate-temp': '功率管降额温度', 'fet-limit-temp': '功率管极限温度',
  'motor-ntc-enable': '电机测温开关', 'motor-derate-temp': '电机降额温度', 'motor-limit-temp': '电机极限温度',
  'ntc-beta': '热敏电阻 β 值', 'ntc-r25': '热敏电阻 25°C 阻值', 'ntc-pullup': '热敏分压电阻', 'motor-temperature': '电机温度', 'ntc-topology': '热敏接法',
  'cogging-enable': '齿槽补偿开关', 'cogging-speed': '齿槽学习转速', 'cogging-keep-first': '保留每圈一次分量', 'cogging-status': '齿槽学习结果',
  'cogging-peak': '齿槽表峰值', 'cogging-rms': '齿槽表有效值', 'cogging-friction': '学到的摩擦电流', 'cogging-consistency': '齿槽表一致性',
  'encoder-lut-enable': '编码器修正开关', 'encoder-lut-status': '编码器标定结果', 'encoder-lut-peak': '编码器误差峰值', 'encoder-lut-rms': '编码器误差有效值', 'encoder-lut-consistency': '编码器表一致性',
  'fast-step-worst': '快速步最长耗时', 'fast-step-mean': '快速步平均耗时', 'fast-late-writes': '快速步迟写次数', 'fast-missed-periods': '快速步漏拍次数',
  'cpu-load': 'CPU 占用', 'fast-checks': '快速步核对次数', 'fast-check-errors': '快速步核对错误', 'fast-faults': '快速步故障次数', 'uart-baud': '串口波特率',
  'encoder-lut-dropped': '编码器表舍弃的阶次', 'cogging-dropped': '齿槽表舍弃的阶数',
  'adc-switch-a': 'A 相开关零点差', 'adc-switch-b': 'B 相开关零点差', 'adc-switch-c': 'C 相开关零点差',
  'cogging-active': '齿槽补偿是否在起作用', 'model-coulomb': '恒定摩擦转矩', 'inertia-fit': '惯量标定结果的组成', 'uart-rx-errors': '串口接收错误',
  'encoder-fine-status': '编码器低速修正结果', 'encoder-fine-peak': '编码器低速修正峰值', 'encoder-fine-orders': '低速修正的阶次', 'encoder-fine-dropped': '低速修正舍弃的阶次',
};

const span = (from, to) => (p) => p.id >= from && p.id <= to;
const ids = (...list) => (p) => list.includes(p.id);
const any = (...tests) => (p) => tests.some((t) => t(p));

export const GROUPS = [
  { id: 'loops', zh: '控制环', en: 'Control loops', has: any(span(64, 67), span(69, 71), ids(87, 104, 106, 107, 108)) },
  { id: 'limits', zh: '限制与保护', en: 'Limits and trips', has: any(ids(2, 3, 18, 68, 72, 73, 74), span(96, 98), span(112, 118)) },
  { id: 'motor', zh: '电机模型', en: 'Motor model', has: any(span(80, 86), ids(16, 99, 109, 177, 178)) },
  { id: 'tables', zh: '齿槽与编码器表', en: 'Cogging and encoder tables', has: any(span(149, 161), ids(171, 172, 176), span(180, 183)) },
  { id: 'zero', zh: '零点与换相', en: 'Zeros and commutation', has: any(ids(17, 124), span(38, 45), span(88, 95), span(173, 175)) },
  { id: 'heat', zh: '发热', en: 'Heat', has: any(ids(119, 147, 148), span(135, 146)) },
  { id: 'link', zh: '通信', en: 'Communication', has: any(ids(1, 170, 179), span(120, 123), ids(125, 126), span(128, 134)) },
  { id: 'health', zh: '存储与运行状况', en: 'Storage and health', has: () => true },
];

const WORDS = { kp: 'proportional gain', ki: 'integral gain', lut: 'table', adc: 'ADC', us: '(µs)', d: 'd', q: 'q', iq: 'q-current', id: 'd-current', ntc: 'sensor', fet: 'power-stage', velocity: 'speed', i2t: 'I²t', can: 'CAN', uart: 'UART', rx: 'receive', tx: 'send', comp: 'compensation', rs: 'resistance', ld: 'd inductance', lq: 'q inductance', kt: 'torque constant' };
/** The firmware's own name, spelled out. Its full description is long and stays a tooltip. */
export function englishName(name) {
  const text = name.split('-').map((part) => WORDS[part] ?? part).join(' ');
  return text[0].toUpperCase() + text.slice(1);
}

export const groupOf = (p) => GROUPS.find((g) => g.has(p)).id;
