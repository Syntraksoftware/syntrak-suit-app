// hub-os, the hub firmware that calibrates on the hub (syntrak-hub-os). Words as its screen says them:
// components/domain/ui_view.c and docs/design/2026-11-23-hub-screens.md.

export const POD = {
  1: 'Waist', 2: 'L hip', 3: 'R hip', 4: 'L thigh', 5: 'R thigh', 6: 'L calf', 7: 'R calf',
  8: 'L shoulder', 9: 'R shoulder', 10: 'L upper arm', 11: 'R upper arm', 12: 'L forearm', 13: 'R forearm',
};

/** name, what to do, the step's length in ms (hub-os cal_capture.c WINDOW) */
export const CAL_STEPS = [
  ['Arms out', 'T-pose: arms straight out to the sides, level. Stay still for 8 s.', 8000],
  ['Arms down', 'Stand tall, arms down by your sides. Stay still for 13 s.', 13000],
  ['Squat 3 times', 'Three slow squats within 15 s.', 15000],
];

/** DEV_INFO's sw_ver says "hub-os …"; a CAL_STATUS before it says so too. */
export const isHubOs = (s) => !!(s.cal || s.state?.device?.fw?.startsWith('hub-os'));

/** Leo's firmware calibrates on the watch alone: only then is the Calibrate page of any use. */
export const onWatch = (s) => !!(s.state?.connected && s.state.device && !isHubOs(s));

/** The hub's stage as its screen shows it; null when no suit is connected. */
export function hubStage(s) {
  if (!s.up || !s.state?.connected) return null;
  if (s.cal?.step) return 'Calibrating';
  if (s.cal) return 'Calibrated';
  return s.state.recording ? 'Recording' : 'Ready';
}

/** A step's result in words: 'Good', 'R forearm moved', 'L calf not heard', 'No squat seen'; null if not run. */
export function resultText(r) {
  if (!r?.result) return null;
  const pod = POD[r.pod] ?? 'A pod';
  return { good: 'Good', moved: `${pod} moved`, unheard: `${pod} not heard`, no_squat: 'No squat seen', not_reached: 'T-pose not reached' }[r.result];
}
