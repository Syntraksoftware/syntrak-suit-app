import { describe, it, expect } from 'vitest';
import { railStatus } from './railStatus.js';
import { initial } from '../store.js';

const sens = (n, hz = 20) => ({ link: { angle_hz: hz }, sensors: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, { online: i < n }])) });
const base = (o = {}) => ({ ...initial(), up: true, state: { connected: true, scanning: false, recording: false, lost: null }, sensors: sens(13), ...o });
const rs = (s, now) => railStatus(s, now);

describe('railStatus', () => {
  it('Connect: backend off, reconnecting, lost, scanning, connected, not connected', () => {
    expect(rs({ ...base(), up: false }).connect).toMatchObject({ tone: 'bad', badge: 'Backend off' });
    const lost = (gave_up) => base({ state: { connected: false, lost: { gave_up } } });
    expect(rs(lost(false)).connect).toMatchObject({ tone: 'warn', pulse: true, badge: 'Reconnecting' });
    expect(rs(lost(true)).connect).toMatchObject({ tone: 'warn', pulse: false, badge: 'Lost' });
    expect(rs(base({ state: { connected: false, scanning: true } })).connect).toMatchObject({ tone: 'warn', pulse: true, badge: 'Scanning' });
    expect(rs(base()).connect).toMatchObject({ tone: 'ok', glyph: '●', badge: null });
    expect(rs(base({ state: { connected: false } })).connect).toMatchObject({ tone: 'off', glyph: '○' });
  });

  it('Live: off, recording clock, rate, no data', () => {
    expect(rs(base({ state: { connected: false } })).live.tone).toBe('off');
    const rec = base({ state: { connected: true, recording: true }, recSince: 1_000_000 });
    expect(rs(rec, 1_000_000 + 83_000).live).toMatchObject({ tone: 'bad', pulse: true, glyph: '●', badge: 'REC 1:23' });
    // recording already on when the page first saw it: no start time, so no number
    expect(rs(base({ state: { connected: true, recording: true }, recSince: null })).live).toMatchObject({ tone: 'bad', badge: 'REC' });
    expect(rs(base({ sensors: sens(13, 19.6) })).live).toMatchObject({ tone: 'ok', pulse: true, glyph: '●', badge: '20 Hz' });
    expect(rs(base({ sensors: sens(13, 0) })).live).toMatchObject({ tone: 'warn', badge: 'No data' });
    expect(rs(base({ sensors: null })).live).toMatchObject({ tone: 'warn', badge: 'No data' });
  });

  it('Calibrate is never ok: quiet with all 13 on, warn with some off, off when disconnected', () => {
    expect(rs(base()).calibrate).toMatchObject({ tone: null, badge: null });
    expect(rs(base({ sensors: sens(10) })).calibrate).toMatchObject({ tone: 'warn', badge: '3 off' });
    expect(rs(base({ state: { connected: false } })).calibrate.tone).toBe('off');
    for (const s of [base(), base({ sensors: sens(0) }), base({ sensors: null }), { ...base(), up: false }]) expect(rs(s).calibrate.tone).not.toBe('ok');
  });

  it('Sensors: off, count when some are off, 13/13 when all on', () => {
    expect(rs(base({ state: { connected: false } })).sensors.tone).toBe('off');
    expect(rs(base({ sensors: sens(11) })).sensors).toMatchObject({ tone: 'warn', badge: '11/13' });
    expect(rs(base()).sensors).toMatchObject({ tone: null, badge: '13/13' });
  });

  it('before the first sensors message the counts are unknown, not 13 off or 0/13', () => {
    const s = base({ sensors: null });
    expect(rs(s).calibrate).toMatchObject({ tone: null, badge: null });
    expect(rs(s).sensors).toMatchObject({ tone: null, badge: '·' });
  });

  it('Graphs and Settings stay quiet whatever happens', () => {
    for (const s of [base(), { ...base(), up: false }, base({ sensors: sens(3) }), base({ errors: 5 })]) {
      for (const k of ['graphs', 'settings']) expect(rs(s)[k]).toMatchObject({ tone: null, pulse: false, badge: null });
    }
  });

  it('SD card: percent while downloading, Failed if the latest try failed, else quiet', () => {
    const t = (remote, status, received = 0, total = 0) => ({ remote, status, received, total });
    expect(rs(base({ downloads: { tasks: [t('a', 'completed'), t('b', 'downloading', 25, 100), t('c', 'downloading', 90, 100)] } })).sd).toMatchObject({ tone: 'est', badge: '25%' });
    expect(rs(base({ downloads: { tasks: [t('a', 'downloading', 5, 0)] } })).sd.badge).toBe('…');
    expect(rs(base({ downloads: { tasks: [t('a', 'failed'), t('b', 'completed')] } })).sd).toMatchObject({ tone: 'warn', badge: 'Failed' });
    expect(rs(base({ downloads: { tasks: [t('a', 'failed'), t('a', 'completed')] } })).sd).toMatchObject({ tone: null, badge: null });   // retried OK
    expect(rs(base()).sd).toMatchObject({ tone: null, badge: null });
  });

  it('Log: counts only unseen errors, singular and plural', () => {
    expect(rs(base({ errors: 0 })).log.badge).toBeNull();
    expect(rs(base({ errors: 1 })).log).toMatchObject({ tone: 'bad', badge: '1 error' });
    expect(rs(base({ errors: 5, errorsSeen: 3 })).log.badge).toBe('2 errors');
    expect(rs(base({ errors: 3, errorsSeen: 3 })).log).toMatchObject({ tone: null, badge: null });
  });

  it('every item keeps its own glyph unless the rules change it', () => {
    expect(rs(base()).graphs.glyph).toBe('∿');
    expect(rs(base()).sd.glyph).toBe('▤');
  });

  it('Live shows the hub-os step while the hub calibrates, still red in a recording', () => {
    expect(rs(base({ cal: { step: 2 } })).live).toMatchObject({ tone: 'ok', pulse: true, badge: 'Step 2/3' });
    expect(rs(base({ cal: { step: 2 }, state: { connected: true, recording: true } })).live).toMatchObject({ tone: 'bad', badge: 'Step 2/3' });
    expect(rs(base({ cal: { step: 0 } })).live).toMatchObject({ badge: '20 Hz' });
  });
});
