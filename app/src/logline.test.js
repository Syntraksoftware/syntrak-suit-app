import { describe, it, expect } from 'vitest';
import { explain } from './logline.js';

describe('error lines in plain words', () => {
  it('says what happened and what to do', () => {
    expect(explain("Couldn't connect: Device with address A57B448C was not found").title).toBe("Couldn't find the suit");
    expect(explain("Couldn't connect: ").title).toBe("Couldn't connect to the suit");
    expect(explain('Command error, ignored: {"cmd":"log_list"} (ValueError)').next).toMatch('older version');
    expect(explain('The hub refused Cancel calibration: not now').title).toBe('Nothing to cancel');
    expect(explain('The hub refused Start: SD card problem')).toEqual({ title: 'The watch refused: Start', next: 'Check that the SD card is in the watch.' });
    expect(explain('The hub refused Start: status 9')).toEqual({ title: 'The watch refused: Start', next: undefined });
    expect(explain('pose failed: KeyError: 3')).toBeNull();
  });
});
