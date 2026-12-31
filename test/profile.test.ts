import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-profile-'));
process.env.BOB_HOME = home;
const p = await import('../server/profile');

describe('naming him, and you', () => {
  it('pulls a name out of what was typed or said', () => {
    expect(p.cleanName('My name is yash.')).toBe('Yash');
    expect(p.cleanName("I'm Priya Sharma")).toBe('Priya Sharma');
    expect(p.cleanName('call me captain jack!')).toBe('Captain Jack');
    expect(p.cleanName('Hey, it is Mo')).toBe('Mo');
    expect(p.cleanName('McKenzie')).toBe('McKenzie');
    expect(p.cleanName('I would really like you to have a very long name like this')).toBe('');
    expect(p.cleanName('<script>')).toBe('');
  });

  it('hears a rename any time', () => {
    expect(p.renameIn('call yourself pip')).toBe('Pip');
    expect(p.renameIn('Your name is Max now.')).toBe('Max');
    expect(p.renameIn("I'll call you Sparky")).toBe('Sparky');
    expect(p.renameIn('call mom')).toBeUndefined();
  });

  it('asks your name, then his, and remembers both', () => {
    expect(p.profile()).toEqual({ name: 'Bob', user: '', setup: false });
    expect(p.startSetup()).toMatch(/What's your name/);
    expect(p.answerSetup('???')).toMatch(/didn't catch/);
    expect(p.answerSetup('my name is yash')).toMatch(/Nice to meet you, Yash/);
    expect(p.setupStage()).toBe('name');
    expect(p.answerSetup("I'll call you Nova")).toMatch(/^Nova it is/);
    expect(p.setupStage()).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(path.join(home, 'profile.json'), 'utf8'))).toEqual({ name: 'Nova', user: 'Yash', setup: true });
  });
});
