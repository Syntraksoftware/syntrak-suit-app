import { describe, it, expect } from 'vitest';
import { folderInfo, sortFolders, sortRecs, recLabel, isSaved, fmtBytes, taskText, taskFor } from './sdfiles.js';

const TODAY = new Date(2026, 10, 6);   // 6 Nov 2026

describe('sd card listing', () => {
  it('folders named by date read as dates; a future date means the clock was not synced', () => {
    expect(folderInfo('20261106', TODAY)).toEqual({ label: 'Fri 6 Nov 2026', future: false });
    expect(folderInfo('20410611', TODAY)).toEqual({ label: 'Tue 11 Jun 2041', future: true });
    expect(folderInfo('misc', TODAY)).toEqual({ label: 'misc', future: false });
  });

  it('folders newest first (dated), recordings too, by number', () => {
    const names = (xs) => xs.map((x) => x.name);
    const dirs = ['20261105', '20261106', '20410611', '20260909', 'misc'].map((name) => ({ name, type: 'dir' }));
    // newest first; a future date (clock not synced) isn't really newest, so it goes after the real dates
    expect(names(sortFolders(dirs, TODAY))).toEqual(['20261106', '20261105', '20260909', '20410611', 'misc']);
    expect(names(sortRecs(['1', '10', '11', '2'].map((name) => ({ name }))))).toEqual(['11', '10', '2', '1']);
  });

  it('download text', () => {
    expect(fmtBytes(43993)).toBe('43.0 KB');
    expect(fmtBytes(2_684_354)).toBe('2.6 MB');
    expect(taskText({ status: 'downloading', received: 12595, total: 43993 })).toBe('12.3 KB of 43.0 KB');
    expect(taskText({ status: 'downloading', received: 0, total: 0 })).toBe('Waiting for the suit…');
    expect(taskText({ status: 'completed', received: 43993, total: 43993 })).toBe('Saved · 43.0 KB');
    expect(taskText({ status: 'failed', received: 0, total: 0 })).toBe('Failed · the suit sent nothing');
    expect(taskText({ status: 'failed', received: 100, total: 200, done: 0.25 })).toBe('Failed at 25%');
    expect(taskText({ status: 'downloading', received: 1024, total: 2048, file: 2, files: 5, left_s: 40 })).toBe('1.0 KB of 2.0 KB · file 2 of 5 · 40 s left');
    expect(taskText({ status: 'downloading', received: 1024, total: 2048, left_s: 130 })).toBe('1.0 KB of 2.0 KB · 3 min left');
  });

  it('a recording is named by its time; saved comes from the Mac, or from a save just made', () => {
    expect(recLabel('143329')).toBe('14:33:29');
    expect(recLabel('20261222_143237')).toBe('22 Dec 14:32:37');
    expect(recLabel('B12_3')).toBe('B12_3');
    expect([isSaved({ saved: true }), isSaved({ saved: false }, { status: 'completed' }), isSaved({ saved: false }, { status: 'failed' })]).toEqual([true, true, false]);
  });

  it('finds the latest task for a file', () => {
    const tasks = [{ remote: '/a/1.bvh', status: 'failed' }, { remote: '/a/1.bvh', status: 'downloading' }];
    expect(taskFor(tasks, '/a/1.bvh').status).toBe('downloading');
    expect(taskFor(tasks, '/a/2.bvh')).toBeUndefined();
  });
});
